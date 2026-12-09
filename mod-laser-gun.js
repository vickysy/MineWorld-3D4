// A 3D first-person laser rifle. Holding the Gun item and clicking the left
// mouse button fires one long beam; every creature the beam passes through dies.
// The beam is additive draw geometry only, never rows of world blocks.
const LASER_GUN_ITEM=35;
const LASER_GUN_RANGE=140;
const LASER_GUN_COOLDOWN_MS=240;
const LASER_GUN_BEAM_LIFE=.34;
const LASER_GUN_CORE_COLOR=0xffeee8;
const LASER_GUN_DEFAULT_HEIGHT=1.95;
const laserGunBeams=[];
let laserGunCooldownUntil=0;
const laserGunMuzzleWorldPos=new THREE.Vector3();

function laserGunBeamColor(){return typeof LASER_BEAM_COLOR==='number'?LASER_BEAM_COLOR:0xff3b38;}

// --- 3D viewmodel: grip sits at the rig origin, barrel points down -z ---
function buildLaserGunModel(){
    const group=new THREE.Group();
    group.userData.modItem=true;
    const glow=laserGunBeamColor();
    const wood=0x9d5a24,woodDark=0x7a4318,woodLight=0xb06a2c,steel=0x2f363a,steelLight=0x4a555a,steelDark=0x1b2124;
    // Receiver + dust cover (AK's slab-sided steel body)
    addModelBox(group,.14,.14,.46,steel,0,.06,-.12);
    addModelBox(group,.12,.05,.44,steelLight,0,.145,-.14);
    // Wooden butt stock, tapering back to a steel butt plate
    addModelBox(group,.115,.14,.24,wood,0,.045,.28);
    addModelBox(group,.095,.115,.1,woodDark,0,.04,.14);
    addModelBox(group,.125,.16,.05,steelDark,0,.035,.425);
    // Pistol grip and trigger guard
    const grip=addModelBox(group,.075,.2,.09,woodDark,0,-.085,.03);
    grip.rotation.x=-.28;
    addModelBox(group,.05,.022,.13,steelDark,0,-.04,-.01);
    // Lower wooden handguard, upper wooden handguard over the gas tube
    addModelBox(group,.1,.11,.3,wood,0,.045,-.48);
    addModelBox(group,.09,.068,.26,woodLight,0,.166,-.45);
    addModelBox(group,.085,.08,.06,woodDark,0,.045,-.65);
    // Gas block, barrel and slanted muzzle brake
    addModelBox(group,.06,.1,.06,steel,0,.115,-.63);
    addModelBox(group,.045,.045,.32,steel,0,.075,-.73);
    addModelBox(group,.065,.065,.09,steelDark,0,.075,-.885);
    // Front sight post with protective ears, rear sight leaf
    addModelBox(group,.035,.075,.035,steelDark,0,.162,-.84);
    addModelBox(group,.075,.02,.05,steel,0,.155,-.36);
    // Curved banana magazine, built from tilted segments
    for(let i=0;i<4;i++){
        const mag=addModelBox(group,.075,.1,.08,i===3?steelDark:steel,0,-.135-i*.086,-.135-i*.03);
        mag.rotation.x=-.16-i*.18;
    }
    // Emissive laser parts so it still reads as an energy weapon
    const core=addModelBox(group,.052,.052,.16,glow,0,.06,-.42);
    core.material.emissive.setHex(glow);
    for(const x of [-.076,.076]){
        const strip=addModelBox(group,.014,.022,.22,glow,x,.045,-.42);
        strip.material.emissive.setHex(glow);
    }
    const lens=addModelBox(group,.05,.05,.02,glow,0,.075,-.927);
    lens.material.emissive.setHex(glow);
    const muzzle=new THREE.Object3D();
    muzzle.position.set(0,.075,-.96);
    group.add(muzzle);
    group.userData.muzzle=muzzle;
    group.scale.setScalar(.62);
    return group;
}

function attachLaserGunViewmodel(){
    if(typeof heldItemGroup==='undefined'||!heldItemGroup)return;
    const rig=heldItemGroup.children[0];
    if(!rig||rig.userData.laserGunModel)return;
    const gun=buildLaserGunModel();
    if(rig.userData.weapon&&rig.userData.weapon!==gun)rig.remove(rig.userData.weapon);
    rig.add(gun);
    rig.userData.weapon=gun;
    rig.userData.laserGunModel=gun;
}

function installLaserGunViewmodel(){
    if(typeof updateHeldItem3D!=='function'||typeof heldItemGroup==='undefined'||typeof currentBlock==='undefined')return;
    if(!updateHeldItem3D.laserGunWrapped){
        const base=updateHeldItem3D;
        const wrapped=function(blockId){
            base(blockId);
            if(Number(blockId)===LASER_GUN_ITEM)attachLaserGunViewmodel();
        };
        wrapped.laserGunWrapped=true;
        updateHeldItem3D=wrapped;
    }
    if(currentBlock===LASER_GUN_ITEM)attachLaserGunViewmodel();
}

// --- Beam geometry ---
function spawnLaserGunBeam(from,to){
    const glow=laserGunBeamColor();
    const group=new THREE.Group();
    group.name='laser-gun-beam';
    const length=Math.max(.02,from.distanceTo(to));
    const direction=to.clone().sub(from).normalize();
    const quaternion=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1),direction);
    const center=from.clone().addScaledVector(direction,length/2);
    const layers=[[glow,.07,.55,THREE.AdditiveBlending],[LASER_GUN_CORE_COLOR,.026,.95,THREE.NormalBlending]];
    for(const [color,width,opacity,blending] of layers){
        const mesh=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshBasicMaterial({
            color,transparent:true,opacity,depthWrite:false,fog:false,blending}));
        mesh.scale.set(width,width,length);
        mesh.position.copy(center);
        mesh.quaternion.copy(quaternion);
        mesh.userData.baseOpacity=opacity;
        group.add(mesh);
    }
    const spot=new THREE.Mesh(new THREE.SphereGeometry(.16,10,8),new THREE.MeshBasicMaterial({
        color:glow,transparent:true,opacity:.9,depthWrite:false,fog:false,blending:THREE.AdditiveBlending}));
    spot.position.copy(to);
    spot.userData.baseOpacity=.9;
    spot.userData.grow=true;
    group.add(spot);
    scene.add(group);
    laserGunBeams.push({group,born:performance.now(),life:LASER_GUN_BEAM_LIFE});
}

function updateLaserGunEffects(){
    requestAnimationFrame(updateLaserGunEffects);
    try{installLaserGunViewmodel();}catch(error){console.warn('laser gun viewmodel check failed',error);}
    const now=performance.now();
    for(let i=laserGunBeams.length-1;i>=0;i--){
        const beam=laserGunBeams[i],age=(now-beam.born)/1000;
        if(age>=beam.life){laserGunBeams.splice(i,1);disposeModModel(beam.group);continue;}
        const fade=Math.max(0,1-age/beam.life);
        for(const child of beam.group.children){
            if(child.userData.baseOpacity===undefined)continue;
            child.material.opacity=child.userData.baseOpacity*fade;
            if(child.userData.grow)child.scale.setScalar(.6+(1-fade)*2.2);
        }
    }
}

// --- Firing ---
function laserGunMobs(){
    const out=[];
    const push=list=>{if(Array.isArray(list))out.push(...list);};
    if(typeof zombies!=='undefined')push(zombies);
    if(typeof creepers!=='undefined')push(creepers);
    if(typeof endermen!=='undefined')push(endermen);
    if(typeof animals!=='undefined')push(animals);
    if(typeof villagers!=='undefined')push(villagers);
    if(typeof adventureMobs!=='undefined')push(adventureMobs);
    if(typeof wildlifeCompanions!=='undefined')push(wildlifeCompanions);
    return out;
}

function laserGunHitsColumn(origin,direction,length,base,height,radius){
    if(!direction)return false;
    if(Math.abs(direction.y)>.5){
        if(Math.hypot(base.x-origin.x,base.z-origin.z)>Math.max(radius,.16))return false;
        const top=origin.y+direction.y*length,low=Math.min(origin.y,top),high=Math.max(origin.y,top);
        return high>=base.y-.35&&low<=base.y+height+.35;
    }
    const along=(base.x-origin.x)*direction.x+(base.z-origin.z)*direction.z;
    if(along<-radius||along>length+radius)return false;
    const t=Math.max(0,Math.min(length,along));
    const px=origin.x+direction.x*t,py=origin.y+direction.y*t,pz=origin.z+direction.z*t;
    if(Math.hypot(base.x-px,base.z-pz)>radius)return false;
    return py>=base.y-.35&&py<=base.y+height+.35;
}

function laserGunBurnMobs(origin,direction,length){
    const glow=laserGunBeamColor();
    let killed=0;
    for(const mob of laserGunMobs()){
        if(!mob||mob.dying||!mob.mesh||mob.mesh.parent!==scene)continue;
        const data=mob.mesh.userData||{};
        const height=data.mobHeight||(mob.kind==='enderman'?2.9:mob.kind==='warden'?3.05:LASER_GUN_DEFAULT_HEIGHT);
        const radius=.5+(data.mobRadius||.45)*.5;
        if(!laserGunHitsColumn(origin,direction,length,mob.mesh.position,height,radius))continue;
        try{damageMob(mob,9999,'laser');killed++;}catch(error){console.warn('laser gun kill failed',error);continue;}
        if(typeof combatFlash==='function')combatFlash(mob.mesh.position.clone().add(new THREE.Vector3(0,height*.6,0)),glow,.3,.24);
    }
    return killed;
}

function laserGunMuzzleWorld(){
    const rig=heldItemGroup?.children[0],gun=rig?.userData?.laserGunModel,muzzle=gun?.userData?.muzzle;
    if(muzzle&&typeof camera!=='undefined'){
        camera.updateMatrixWorld(true);
        muzzle.getWorldPosition(laserGunMuzzleWorldPos);
        if(laserGunMuzzleWorldPos.distanceToSquared(camera.position)>.02)return laserGunMuzzleWorldPos.clone();
    }
    if(typeof camera==='undefined')return originFallback(laserGunMuzzleWorldPos.set(0,0,0));
    const forward=new THREE.Vector3();camera.getWorldDirection(forward);
    const right=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,0);
    const up=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,1);
    return camera.position.clone().addScaledVector(forward,.85).addScaledVector(right,.16).addScaledVector(up,-.12);
}
function originFallback(vector){return vector;}

// --- Alien ray-gun sound ---------------------------------------------
// A warbling, ring-modulated "pew": two gliding carriers, an audio-rate
// modulator for the metallic trill, a bright discharge hiss and a short
// space echo so the zap trails off like a distant siren.
function playLaserGunSound(){
    if(typeof audioCtx==='undefined'||!audioCtx)return false;
    if(typeof getSoundOutput!=='function')return false;
    try{
        if(audioCtx.state==='suspended')audioCtx.resume();
        const now=audioCtx.currentTime;
        const out=getSoundOutput();
        const bus=audioCtx.createGain();
        bus.gain.value=.45;
        const tone=audioCtx.createBiquadFilter();
        tone.type='lowpass';
        tone.Q.value=5;
        tone.frequency.setValueAtTime(5200,now);
        tone.frequency.exponentialRampToValueAtTime(700,now+.34);
        bus.connect(tone);
        tone.connect(out);
        const base=880*(.94+Math.random()*.12);
        // Carrier: sawtooth gliding an octave-and-a-half downward = the "pew"
        const carrier=audioCtx.createOscillator();
        carrier.type='sawtooth';
        carrier.frequency.setValueAtTime(base,now);
        carrier.frequency.exponentialRampToValueAtTime(base*.16,now+.3);
        // Slow warble riding on the pitch
        const vib=audioCtx.createOscillator();
        vib.type='sine';
        vib.frequency.setValueAtTime(13,now);
        vib.frequency.exponentialRampToValueAtTime(4,now+.3);
        const vibGain=audioCtx.createGain();
        vibGain.gain.value=base*.22;
        vib.connect(vibGain);
        vibGain.connect(carrier.frequency);
        // Audio-rate modulator turns the carrier into a metallic alien trill
        const ring=audioCtx.createOscillator();
        ring.type='square';
        ring.frequency.setValueAtTime(base*2.51,now);
        ring.frequency.exponentialRampToValueAtTime(base*.9,now+.3);
        const ringDepth=audioCtx.createGain();
        ringDepth.gain.value=.5;
        ring.connect(ringDepth);
        const ringGain=audioCtx.createGain();
        ringGain.gain.value=.5;
        ringDepth.connect(ringGain.gain);
        const carrierGain=audioCtx.createGain();
        carrierGain.gain.setValueAtTime(.001,now);
        carrierGain.gain.exponentialRampToValueAtTime(.5,now+.012);
        carrierGain.gain.exponentialRampToValueAtTime(.0006,now+.3);
        carrier.connect(ringGain);
        ringGain.connect(carrierGain);
        carrierGain.connect(bus);
        // Sub whoop gives the shot some body
        const sub=audioCtx.createOscillator();
        sub.type='sine';
        sub.frequency.setValueAtTime(base*.5,now);
        sub.frequency.exponentialRampToValueAtTime(base*.09,now+.26);
        const subGain=audioCtx.createGain();
        subGain.gain.setValueAtTime(.3,now);
        subGain.gain.exponentialRampToValueAtTime(.001,now+.3);
        sub.connect(subGain);
        subGain.connect(bus);
        // Bright discharge hiss
        const noiseLen=Math.floor(audioCtx.sampleRate*.14);
        const noiseBuf=audioCtx.createBuffer(1,noiseLen,audioCtx.sampleRate);
        const noiseData=noiseBuf.getChannelData(0);
        for(let i=0;i<noiseLen;i++)noiseData[i]=(Math.random()*2-1)*Math.exp(-i/(audioCtx.sampleRate*.03));
        const noise=audioCtx.createBufferSource();
        noise.buffer=noiseBuf;
        const noiseFilter=audioCtx.createBiquadFilter();
        noiseFilter.type='highpass';
        noiseFilter.frequency.value=2200;
        const noiseGain=audioCtx.createGain();
        noiseGain.gain.value=.18;
        noise.connect(noiseFilter);
        noiseFilter.connect(noiseGain);
        noiseGain.connect(bus);
        // Short feedback echo, like a ray gun in a metal corridor
        const echo=audioCtx.createDelay(.5);
        echo.delayTime.value=.12;
        const echoGain=audioCtx.createGain();
        echoGain.gain.value=.28;
        const echoOut=audioCtx.createGain();
        echoOut.gain.value=.35;
        bus.connect(echo);
        echo.connect(echoGain);
        echoGain.connect(echo);
        echoGain.connect(echoOut);
        echoOut.connect(out);
        const stopAt=now+.36;
        [carrier,vib,ring,sub].forEach(osc=>{osc.start(now);osc.stop(stopAt);});
        noise.start(now);
        noise.stop(now+.14);
        return true;
    }catch(error){console.warn('alien laser sound failed',error);return false;}
}

function fireLaserGun(){
    if(typeof camera==='undefined')return false;
    if(performance.now()<laserGunCooldownUntil)return false;
    laserGunCooldownUntil=performance.now()+LASER_GUN_COOLDOWN_MS;
    const direction=new THREE.Vector3();
    camera.getWorldDirection(direction);
    const origin=camera.position.clone();
    let distance=LASER_GUN_RANGE;
    try{
        const block=traceVoxelRay(origin,direction,LASER_GUN_RANGE,(type,x,y,z)=>isSolid(x,y,z));
        if(block&&block.distance>0)distance=Math.min(distance,block.distance);
    }catch(error){console.warn('laser gun block trace failed',error);}
    // 先“嘣”一声，再让红光射出
    if(!playLaserGunSound()&&typeof playSound==='function'){try{playSound('gun');}catch(error){console.warn('laser gun sound failed',error);}}
    const muzzle=laserGunMuzzleWorld();
    // 射线严格沿准星方向：从枪口沿摄像机朝向直射到命中点，中间不折角
    const aimLength=Math.max(.5,distance+muzzle.clone().sub(origin).dot(direction));
    const impact=muzzle.clone().addScaledVector(direction,aimLength);
    spawnLaserGunBeam(muzzle,impact);
    if(typeof combatFlash==='function')combatFlash(muzzle.clone(),laserGunBeamColor(),.24,.12);
    laserGunBurnMobs(origin,direction,distance);
    if(typeof startHandAnimation==='function')startHandAnimation('use');
    return true;
}

function laserGunCanFire(){
    if(typeof controls==='undefined'||!controls.isLocked)return false;
    if(typeof worldLoading!=='undefined'&&worldLoading)return false;
    if(typeof eatingState!=='undefined'&&eatingState)return false;
    if(typeof currentBlock==='undefined'||currentBlock!==LASER_GUN_ITEM)return false;
    if(typeof isWorldAssistantOpen==='function'&&isWorldAssistantOpen())return false;
    if(document.getElementById('home-panel')?.hidden===false)return false;
    if(document.getElementById('command-panel')?.hidden===false)return false;
    return true;
}

// Registered before the core click handler so a gun click never mines or swings.
document.addEventListener('mousedown',(event)=>{
    if(event.button!==0||!laserGunCanFire())return;
    event.preventDefault();
    event.stopImmediatePropagation();
    fireLaserGun();
});

requestAnimationFrame(updateLaserGunEffects);
