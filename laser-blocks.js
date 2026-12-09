// A shallow wall emitter. Beams are bounded draw geometry, never rows of world blocks.
const LASER_BLOCK_ID=256;
const LASER_BEAM_COLOR=0xff3b38;
const LASER_DRAW_DISTANCE=512;
const laserBeams=new Map();
let laserTick=0;
Object.assign(HOME_ITEMS,{[LASER_BLOCK_ID]:'Laser Emitter'});
Object.assign(EXTRA_HOME_ITEMS,{[LASER_BLOCK_ID]:'Laser Emitter'});
Object.assign(COMMAND_ITEMS,{'激光':LASER_BLOCK_ID,'激光方块':LASER_BLOCK_ID,'激光发射器':LASER_BLOCK_ID});
HOME_POWER_ITEMS.push(LASER_BLOCK_ID);

const LASER_UP=new THREE.Vector3(0,1,0);
function laserIsFloorMounted(data){return !!data&&data.mount==='floor';}
function laserDirection(data){
    if(laserIsFloorMounted(data))return LASER_UP.clone();
    return new THREE.Vector3(Math.round(Math.sin(data.yaw||0)),0,Math.round(Math.cos(data.yaw||0)));
}
function laserMountFacing(x,y,z,face){
    const toPlayer=laserDirection({yaw:Math.round(Math.atan2(camera.position.x-x,camera.position.z-z)/(Math.PI/2))*Math.PI/2});
    if(toPlayer.x===0&&toPlayer.z===0)return null;
    if(face&&face.y===1)return isSolid(x,y-1,z)?{yaw:Math.atan2(-toPlayer.x,-toPlayer.z),mount:'floor'}:null;
    if(face&&face.y!==0)return null;
    const d=face?.y===0?face:toPlayer;
    if(!d||Math.abs(d.x)+Math.abs(d.z)!==1||!isSolid(x-d.x,y,z-d.z))return null;
    return {yaw:Math.atan2(d.x,d.z),mount:'wall'};
}
function buildLaserModel(group,data){
    if(data.mount==='floor'){
        addModelBox(group,.4,.06,.4,0x3a464a,0,-.47,0);
        addModelBox(group,.14,.26,.14,0x59666b,0,-.31,0);
        addModelBox(group,.3,.16,.3,0x59666b,0,-.10,0);
        addModelBox(group,.22,.03,.22,0xc3d4d7,0,-.005,0);
        addModelBox(group,.13,.03,.13,0x252b2c,0,.012,0);
        const floorLens=addModelBox(group,.105,.012,.105,LASER_BEAM_COLOR,0,.025,0);
        floorLens.material.emissive.setHex(data.on?LASER_BEAM_COLOR:0);group.userData.laserLens=floorLens;
        for(const x of [-.15,.15])for(const z of [-.15,.15])addModelBox(group,.04,.04,.04,0x273438,x,-.415,z);
        return;
    }
    addModelBox(group,.68,.68,.1,0x59666b,0,0,-.45);
    addModelBox(group,.5,.5,.045,0xc3d4d7,0,0,-.3775);
    addModelBox(group,.24,.24,.065,0x252b2c,0,0,-.3225);
    const lens=addModelBox(group,.13,.13,.012,LASER_BEAM_COLOR,0,0,-.284);
    lens.material.emissive.setHex(data.on?LASER_BEAM_COLOR:0);group.userData.laserLens=lens;
    for(const x of [-.26,.26])for(const y of [-.26,.26])addModelBox(group,.055,.055,.015,0x273438,x,y,-.392);
}
function openLaserPanel(record,content){
    const label=document.createElement('label'),power=document.createElement('input');power.type='checkbox';power.checked=!!record.data.on;
    power.onchange=()=>{record.data.redstone=false;record.data.on=power.checked;homeChanged(record);updateLaserBeams(0,true);};
    label.append(power,document.createTextNode(' Laser power'));content.append(label);
}
function laserRecords(){
    const records=[];
    for(const [key,data] of furnitureData){
        if(![LASER_BLOCK_ID,87].includes(data.id)||!key.startsWith(currentDimension+'|'))continue;
        const [x,y,z]=key.split('|')[1].split(',').map(Number);
        if(getBlock(x,y,z)===data.id)records.push({key,id:data.id,x,y,z,data,scale:1});
    }
    for(const r of miniatureRecords.values())if(r.dimension===currentDimension&&[LASER_BLOCK_ID,87].includes(r.id)&&getMicroType(r.cell)===r.id)records.push({...r,scale:microCellSize(r.cell)});
    return records;
}
function traceLaser(record,mirrors){
    const direction=laserDirection(record.data),origin=new THREE.Vector3(record.x,record.y,record.z);
    if(!record.micro&&laserIsFloorMounted(record.data))origin.y+=.5*record.scale;else origin.addScaledVector(direction,-.277*record.scale);
    const ray=new THREE.Ray(origin,direction);let distance=LASER_DRAW_DISTANCE,hit=null;
    for(const mirror of mirrors){
        const normal=new THREE.Vector3(Math.sin(mirror.data.yaw||0),0,Math.cos(mirror.data.yaw||0));
        if(direction.dot(normal)>=-1e-6)continue;
        const center=new THREE.Vector3(mirror.x,mirror.y,mirror.z).addScaledVector(normal,-.398*mirror.scale);
        const point=ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(normal,center),new THREE.Vector3());
        if(!point)continue;
        const offset=point.clone().sub(center),right=new THREE.Vector3(normal.z,0,-normal.x),length=point.distanceTo(origin);
        if(length<.001*record.scale||length>=distance||Math.abs(offset.dot(right))>.41*mirror.scale||Math.abs(offset.y)>.46*mirror.scale)continue;
        distance=length;hit={key:mirror.key,point,normal};
    }
    return {origin,direction,distance,hit};
}
function clearLaserBeams(){for(const group of laserBeams.values())disposeModModel(group);laserBeams.clear();laserTick=0;}
function updateLaserBeams(delta,force=false){
    laserTick+=delta;if(!force&&laserTick<.1)return;laserTick=0;
    const records=laserRecords(),mirrors=records.filter(r=>r.id===87),visible=new Set();
    const emitters=records.filter(r=>r.id===LASER_BLOCK_ID&&camera.position.distanceToSquared(new THREE.Vector3(r.x,r.y,r.z))<256*256).sort((a,b)=>Math.hypot(a.x-camera.position.x,a.z-camera.position.z)-Math.hypot(b.x-camera.position.x,b.z-camera.position.z)).slice(0,64);
    for(const r of emitters){
        const d=laserDirection(r.data),floorMounted=!r.micro&&r.data.mount==='floor';
        const supported=r.micro?isSolidType(getMicroType(offsetMicroCell(r.cell,-d.x,0,-d.z))):floorMounted?isSolid(r.x,r.y-1,r.z):isSolid(r.x-d.x,r.y,r.z-d.z);
        const model=(r.micro?miniatureModels:furnitureMeshes).get(r.key);
        if(model?.userData.laserLens)model.userData.laserLens.material.emissive.setHex(r.data.on&&supported?LASER_BEAM_COLOR:0);
        if(!supported||!r.data.on)continue;
        visible.add(r.key);let group=laserBeams.get(r.key);
        if(!group){
            group=new THREE.Group();
            for(const [color,opacity] of [[LASER_BEAM_COLOR,.8],[0xffeee8,1]])group.add(new THREE.Mesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshBasicMaterial({color,transparent:opacity<1,opacity,depthWrite:false,fog:false})));
            const spot=new THREE.Mesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial({color:LASER_BEAM_COLOR,side:THREE.DoubleSide,depthWrite:false,fog:false}));group.add(spot);
            group.name='laser-beam';scene.add(group);laserBeams.set(r.key,group);
        }
        const trace=traceLaser(r,mirrors),center=trace.origin.clone().addScaledVector(trace.direction,trace.distance/2);
        group.userData.trace=trace;
        const viewHeight=(renderer.domElement&&renderer.domElement.height)||window.innerHeight||1;
        const blockPerPixel=2*Math.max(.05,camera.position.distanceTo(center))*Math.tan((camera.fov||90)*Math.PI/360)/viewHeight;
        for(let i=0;i<2;i++){
            const beam=group.children[i],width=Math.max((i?.012:.035)*r.scale,(i?2.2:5)*blockPerPixel);beam.position.copy(center);beam.scale.set(width,width,trace.distance);
            if(trace.direction.y>.5)beam.rotation.set(-Math.PI/2,0,0);else beam.rotation.set(0,r.data.yaw||0,0);
        }
        const spot=group.children[2];spot.visible=!!trace.hit;
        if(trace.hit){spot.position.copy(trace.hit.point).addScaledVector(trace.hit.normal,.003*r.scale);spot.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),trace.hit.normal);spot.scale.setScalar(Math.max(.17*r.scale,5*(blockPerPixel||0)));}
    }
    for(const [key,group] of laserBeams)if(!visible.has(key)){disposeModModel(group);laserBeams.delete(key);}
}
