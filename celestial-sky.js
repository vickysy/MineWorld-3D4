// Three r128 classic script. The caller owns the clock and environment branches.
// initCelestialSky({scene, camera, dirLight}); updateCelestialSky({dayTime,
// currentDimension, selectedTerrain, inWater, inLava}); clearCelestialSky();
// Call update AFTER the game's background/fog/light assignments, even when hidden.
let celestialSky = null;
const DEFAULT_SKY_PREFERENCES={sunsetSeconds:120,auroraEnabled:false,auroraSeconds:300};
let skyPreferences={...DEFAULT_SKY_PREFERENCES};

function validSkyPreference(key,value){
    if(key==='auroraEnabled')return typeof value==='boolean';
    return ['sunsetSeconds','auroraSeconds'].includes(key)&&Number.isFinite(value)&&value>=10&&value<=(key==='auroraSeconds'?600:1800);
}
function setSkyPreference(key,value){
    if(!validSkyPreference(key,value))return false;
    skyPreferences[key]=value;
    if(key==='auroraSeconds')skyPreferences.auroraEnabled=true;
    return true;
}
function restoreSkyPreferences(data={}){
    skyPreferences={...DEFAULT_SKY_PREFERENCES};
    if(data&&typeof data==='object')for(const key of Object.keys(DEFAULT_SKY_PREFERENCES))if(validSkyPreference(key,data[key]))skyPreferences[key]=data[key];
}
function skyPhaseSeconds(phase){
    const speed=Math.PI/600,start=Math.PI*.9,end=Math.PI*1.1;
    if(phase<start)return phase/speed;
    if(phase<end)return 540+(phase-start)/(end-start)*skyPreferences.sunsetSeconds;
    return 540+skyPreferences.sunsetSeconds+(phase-end)/speed;
}
function advanceSkyTime(time,seconds){
    if(!Number.isFinite(time)||!Number.isFinite(seconds)||seconds<=0)return time;
    const turn=Math.PI*2,cycle=1080+skyPreferences.sunsetSeconds;
    const phase=((time%turn)+turn)%turn;
    const elapsed=skyPhaseSeconds(phase)+seconds,cycles=Math.floor(time/turn)+Math.floor(elapsed/cycle),local=elapsed%cycle;
    const next=local<540?local*Math.PI/600:local<540+skyPreferences.sunsetSeconds?Math.PI*.9+(local-540)/skyPreferences.sunsetSeconds*Math.PI*.2:Math.PI*1.1+(local-540-skyPreferences.sunsetSeconds)*Math.PI/600;
    return cycles*turn+next;
}

function initCelestialSky({scene: world, camera: view, dirLight: light = null}) {
    if (celestialSky && celestialSky.scene === world && celestialSky.camera === view && celestialSky.light === light) return celestialSky;
    clearCelestialSky();
    const group = new THREE.Group();
    group.name = 'celestial-sky';
    group.visible = false;
    const s = {
        scene: world, camera: view, light, group, eye: new THREE.Vector3(),
        direction: new THREE.Vector3(1, 0, 0), origin: new THREE.Vector3(),
        basis: new THREE.Matrix4(), right: new THREE.Vector3(0, 0, 1),
        up: new THREE.Vector3(), normal: new THREE.Vector3(),
        lightColor: light ? light.color.clone() : null,
        lightPosition: light ? light.position.clone() : null,
        lightIntensity: light ? light.intensity : 0,
        lighting: false,
        nightTop: new THREE.Color(0x050510), nightHorizon: new THREE.Color(0x121b30),
        dayTop: new THREE.Color(0x5eace5), dayHorizon: new THREE.Color(0xb8d9ec),
        warmTop: new THREE.Color(0x7a91ba), warmHorizon: new THREE.Color(0xf2a573),
        warmLight: new THREE.Color(0xffbd83), whiteLight: new THREE.Color(0xffffff),
        moonLight: new THREE.Color(0xbac9e5)
    };
    const atmosphere = new THREE.ShaderMaterial({
        uniforms: {zenith: {value: new THREE.Color()}, horizon: {value: new THREE.Color()}, aurora:{value:0}, skyTime:{value:0}},
        vertexShader: `
            varying vec3 skyDirection;
            void main() {
                skyDirection = position;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                gl_Position.z = gl_Position.w;
            }
        `,
        fragmentShader: `
            uniform vec3 zenith;
            uniform vec3 horizon;
            uniform float aurora;
            uniform float skyTime;
            varying vec3 skyDirection;
            void main() {
                vec3 direction = normalize(skyDirection);
                float height = max(direction.y, 0.0);
                vec3 color = mix(horizon, zenith, smoothstep(0.0, 0.65, height));
                if (aurora > 0.001 && height > 0.08) {
                    float angle = atan(direction.z, direction.x);
                    float ridge = 0.38 + 0.07 * sin(angle * 3.0 + skyTime * 0.09) + 0.035 * sin(angle * 7.0 - skyTime * 0.05);
                    float curtain = exp(-abs(height - ridge) * 25.0) + 0.35 * exp(-abs(height - ridge - 0.13) * 20.0);
                    float folds = 0.55 + 0.25 * sin(angle * 29.0 + skyTime * 0.12) + 0.2 * sin(angle * 53.0 - skyTime * 0.17);
                    vec3 glow = mix(vec3(0.12, 0.72, 0.39), vec3(0.45, 0.25, 0.70), smoothstep(ridge, ridge + 0.2, height));
                    color += glow * curtain * folds * aurora;
                }
                gl_FragColor = vec4(color, 1.0);
                #include <encodings_fragment>
            }
        `,
        side: THREE.BackSide, depthTest: true, depthWrite: false, fog: false, toneMapped: false
    });
    s.sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), atmosphere);
    s.sky.name = 'celestial-atmosphere';
    s.sky.renderOrder = -10000;
    s.sky.frustumCulled = false;
    // Per-render positioning also covers the mech, surveillance and reflection cameras.
    s.sky.onBeforeRender = (_renderer, _scene, camera) => {
        camera.getWorldPosition(s.eye);
        s.sky.position.copy(s.eye);
        s.sky.scale.setScalar(camera.far * 0.95);
        s.sky.updateMatrixWorld(true);
    };
    group.add(s.sky);

    const plane = new THREE.PlaneGeometry(1, 1);
    function body(name, angularSize) {
        const size = 256, half = size / 2;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext('2d');
        // Antialiased radial gradients replace the old blocky 16px sprite.
        const radial = (radius, stops) => {
            const gradient = ctx.createRadialGradient(half, half, 0, half, half, radius);
            for (const [offset, color] of stops) gradient.addColorStop(offset, color);
            return gradient;
        };
        if (name === 'sun') {
            ctx.fillStyle = radial(half * 0.995, [[0, 'rgba(255,240,205,0.90)'], [0.26, 'rgba(255,226,164,0.80)'], [0.36, 'rgba(255,196,112,0.22)'], [0.62, 'rgba(255,168,84,0.07)'], [1, 'rgba(255,150,60,0)']]);
            ctx.fillRect(0, 0, size, size);
            ctx.beginPath();
            ctx.arc(half, half, half * 0.26, 0, Math.PI * 2);
            ctx.fillStyle = radial(half * 0.26, [[0, '#fffdf2'], [0.55, '#fff3c6'], [0.86, '#ffdc8f'], [1, '#ffc86c']]);
            ctx.fill();
        } else {
            ctx.fillStyle = radial(half * 0.995, [[0, 'rgba(208,222,244,0.30)'], [0.24, 'rgba(196,212,238,0.24)'], [0.36, 'rgba(180,200,232,0.08)'], [1, 'rgba(170,190,225,0)']]);
            ctx.fillRect(0, 0, size, size);
            ctx.beginPath();
            ctx.arc(half, half, half * 0.24, 0, Math.PI * 2);
            ctx.fillStyle = radial(half * 0.24, [[0, '#f7f9fd'], [0.58, '#e3eaf4'], [0.88, '#c4cedc'], [1, '#a5b1c5']]);
            ctx.fill();
            ctx.save();
            ctx.beginPath();
            ctx.arc(half, half, half * 0.24, 0, Math.PI * 2);
            ctx.clip();
            for (const [dx, dy, r, alpha] of [[-0.08, -0.05, 0.085, 0.22], [0.06, 0.05, 0.065, 0.18], [-0.02, 0.10, 0.045, 0.15], [0.09, -0.09, 0.04, 0.13]]) {
                const crater = ctx.createRadialGradient(half + dx * size, half + dy * size, 0, half + dx * size, half + dy * size, r * size);
                crater.addColorStop(0, 'rgba(146,158,178,' + alpha + ')');
                crater.addColorStop(1, 'rgba(146,158,178,0)');
                ctx.fillStyle = crater;
                ctx.beginPath();
                ctx.arc(half + dx * size, half + dy * size, r * size, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.restore();
        }
        const texture = new THREE.CanvasTexture(canvas);
        texture.magFilter = THREE.LinearFilter;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.generateMipmaps = true;
        texture.anisotropy = 4;
        const eyeY = {value: 0};
        const material = new THREE.MeshBasicMaterial({
            map: texture, transparent: true, alphaTest: 0.01,
            depthTest: true, depthWrite: false, fog: false, toneMapped: false
        });
        material.onBeforeCompile = shader => {
            shader.uniforms.celestialEyeY = eyeY;
            shader.vertexShader = 'uniform float celestialEyeY;\nvarying float celestialAltitude;\n' + shader.vertexShader;
            shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
                #include <project_vertex>
                celestialAltitude = (modelMatrix * vec4(transformed, 1.0)).y - celestialEyeY;
                gl_Position.z = gl_Position.w;
            `);
            shader.fragmentShader = 'varying float celestialAltitude;\n' + shader.fragmentShader;
            shader.fragmentShader = shader.fragmentShader.replace('#include <clipping_planes_fragment>', `
                #include <clipping_planes_fragment>
                if (celestialAltitude < 0.0) discard;
            `);
        };
        material.customProgramCacheKey = () => 'celestial-horizon-r128-v1';
        const mesh = new THREE.Mesh(plane, material);
        mesh.name = 'celestial-' + name;
        mesh.frustumCulled = false;
        // Transparent bodies draw before clouds/glass; only landscape writes depth.
        mesh.renderOrder = -9999;
        mesh.userData.direction = new THREE.Vector3();
        mesh.onBeforeRender = (_renderer, _scene, camera) => {
            const direction = mesh.userData.direction;
            const distance = camera.far * 0.9;
            camera.getWorldPosition(s.eye);
            eyeY.value = s.eye.y;
            mesh.position.copy(s.eye).addScaledVector(direction, distance);
            mesh.scale.setScalar(distance * angularSize);
            s.up.set(-direction.y, direction.x, 0);
            s.normal.copy(direction).negate();
            s.basis.makeBasis(s.right, s.up, s.normal);
            mesh.quaternion.setFromRotationMatrix(s.basis);
            mesh.updateMatrixWorld(true);
        };
        group.add(mesh);
        return mesh;
    }
    // Larger planes because most of each texture is now soft glow around a smaller disc.
    s.sun = body('sun', 0.20);
    s.moon = body('moon', 0.18);
    world.add(group);
    celestialSky = s;
    return s;
}

function updateCelestialSky({dayTime, currentDimension = 'overworld', selectedTerrain = 'plains', inWater = false, inLava = false, submerged = false, timeSeconds = performance.now()/1000}) {
    const s = celestialSky;
    if (!s) return false;
    const active = currentDimension === 'overworld' && selectedTerrain !== 'moon' && !inWater && !inLava && !submerged && Number.isFinite(dayTime);
    s.group.visible = active;
    if (!active) {
        if (s.light && s.lighting) {
            s.light.color.copy(s.lightColor);
            s.light.position.copy(s.lightPosition);
        }
        // The main loop has already chosen this environment's intensity and fog.
        s.lighting = false;
        return false;
    }
    const phase = dayTime % (Math.PI * 2), height = Math.sin(phase);
    const smooth = THREE.MathUtils.smoothstep;
    const daylight = smooth(height, -0.20, 0.30);
    const warmth = (1 - smooth(Math.abs(height), 0.02, 0.32)) * smooth(height, -0.22, -0.02);
    s.direction.set(Math.cos(phase), height, 0);
    s.sun.userData.direction.copy(s.direction);
    s.moon.userData.direction.copy(s.direction).negate();
    s.sun.visible = height > -0.065;
    s.moon.visible = height < 0.055;
    s.sun.material.color.copy(s.whiteLight).lerp(s.warmLight, warmth * 0.55);
    const uniforms = s.sky.material.uniforms;
    const nightElapsed=skyPhaseSeconds(phase)-skyPhaseSeconds(Math.PI*1.1);
    uniforms.aurora.value=skyPreferences.auroraEnabled&&nightElapsed>=0&&nightElapsed<skyPreferences.auroraSeconds?
        smooth(nightElapsed,0,8)*(1-smooth(nightElapsed,Math.max(0,skyPreferences.auroraSeconds-8),skyPreferences.auroraSeconds))*(1-daylight):0;
    uniforms.skyTime.value=timeSeconds;
    uniforms.zenith.value.copy(s.nightTop).lerp(s.dayTop, daylight).lerp(s.warmTop, warmth * 0.35);
    uniforms.horizon.value.copy(s.nightHorizon).lerp(s.dayHorizon, daylight).lerp(s.warmHorizon, warmth * 0.90);
    if (s.scene.background && s.scene.background.isColor) s.scene.background.copy(uniforms.horizon.value);
    if (s.scene.fog) s.scene.fog.color.copy(uniforms.horizon.value);
    if (s.light) {
        s.lighting = true;
        s.light.intensity = 0.1 + 0.7 * smooth(height, -0.12, 0.55);
        s.light.color.copy(s.whiteLight).lerp(s.warmLight, warmth * 0.55);
        s.light.color.lerp(s.moonLight, 1 - smooth(height, -0.30, -0.08));
        s.light.target.getWorldPosition(s.origin);
        s.light.position.copy(s.origin).addScaledVector(height >= 0 ? s.sun.userData.direction : s.moon.userData.direction, 100);
        if (s.light.parent) s.light.parent.worldToLocal(s.light.position);
    }
    return true;
}

function clearCelestialSky() {
    const s = celestialSky;
    if (!s) return;
    if (s.group.parent) s.group.parent.remove(s.group);
    s.sky.geometry.dispose();
    s.sky.material.dispose();
    s.sun.geometry.dispose();
    for (const mesh of [s.sun, s.moon]) {
        mesh.material.map.dispose();
        mesh.material.dispose();
    }
    if (s.light && s.lighting) {
        s.light.color.copy(s.lightColor);
        s.light.position.copy(s.lightPosition);
        s.light.intensity = s.lightIntensity;
    }
    celestialSky = null;
}
