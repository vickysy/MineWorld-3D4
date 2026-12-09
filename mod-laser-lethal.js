// Lethal laser beams: any beam drawn by laser-blocks.js kills whatever it touches.
const LASER_LETHAL_PLAYER_RADIUS=.55;
const LASER_LETHAL_MOB_RADIUS=.5;
const LASER_LETHAL_GRACE=900;
const LASER_LETHAL_HURTS_PLAYER=false; // 激光不再伤害玩家（对自己免疫），仍可烧掉生物
let laserLethalLockUntil=0;

function laserBeamTraceLength(trace){return Math.max(0,(trace.distance||0)-.02);}
function widthOfLaserBeam(trace){return .12*(trace.scale||1);}
function laserBeamHitsColumn(trace,base,height,radius){
    const dir=trace.direction,o=trace.origin;
    if(!dir||!o)return false;
    const length=laserBeamTraceLength(trace);
    if(Math.abs(dir.y)>.5){
        const radiusLimit=Math.max(radius,widthOfLaserBeam(trace));
        if(Math.hypot(base.x-o.x,base.z-o.z)>radiusLimit)return false;
        const top=o.y+dir.y*length,low=Math.min(o.y,top),high=Math.max(o.y,top);
        return high>=base.y-.35&&low<=base.y+height+.35;
    }
    const along=(base.x-o.x)*dir.x+(base.z-o.z)*dir.z;
    const t=Math.max(0,Math.min(length,along));
    const px=o.x+dir.x*t,pz=o.z+dir.z*t,py=o.y+dir.y*t;
    if(Math.hypot(base.x-px,base.z-pz)>radius)return false;
    return py>=base.y-.35&&py<=base.y+height+.35;
}
function laserPlayerColumn(){
    const height=typeof getPlayerHeight==='function'?getPlayerHeight():1.6*playerScale;
    return {base:new THREE.Vector3(camera.position.x,camera.position.y-height,camera.position.z),height};
}
function laserLethalTargets(){
    const out=[];
    const add=list=>{if(Array.isArray(list))out.push(...list);};
    if(typeof zombies!=='undefined')add(zombies);
    if(typeof creepers!=='undefined')add(creepers);
    if(typeof endermen!=='undefined')add(endermen);
    if(typeof animals!=='undefined')add(animals);
    if(typeof villagers!=='undefined')add(villagers);
    if(typeof adventureMobs!=='undefined')add(adventureMobs);
    if(typeof wildlifeCompanions!=='undefined')add(wildlifeCompanions);
    return out;
}
function laserLethalTraces(){
    const traces=[];
    if(typeof laserBeams==='undefined')return traces;
    for(const group of laserBeams.values())if(group.userData&&group.userData.trace)traces.push(group.userData.trace);
    return traces;
}
function laserKillPlayer(){
    if(typeof isRespawning!=='undefined'&&isRespawning)return;
    const now=performance.now();
    if(now<laserLethalLockUntil)return;
    laserLethalLockUntil=now+LASER_LETHAL_GRACE;
    if(typeof isCreativeMode==='function'&&isCreativeMode()){
        health=0;
        showToast('Laser beam vaporised you.');
        if(typeof updateHUD==='function')updateHUD();
        respawnPlayer();
        return;
    }
    takeDamage(Math.max(health,1)+20,'laser');
}
function laserLethalityTick(){
    const traces=laserLethalTraces();
    if(!traces.length)return;
    if(LASER_LETHAL_HURTS_PLAYER&&(typeof isRespawning==='undefined'||!isRespawning)&&performance.now()>=laserLethalLockUntil){
        const column=laserPlayerColumn();
        for(const trace of traces){
            if(laserBeamHitsColumn(trace,column.base,column.height,LASER_LETHAL_PLAYER_RADIUS)){laserKillPlayer();break;}
        }
    }
    const burned=new Set();
    for(const trace of traces){
        for(const mob of laserLethalTargets()){
            if(!mob||burned.has(mob)||mob.dying||!mob.mesh||mob.mesh.parent!==scene)continue;
            const data=mob.mesh.userData||{};
            const height=data.mobHeight||(mob.kind==='enderman'?2.9:mob.kind==='warden'?3.05:1.95);
            const radius=LASER_LETHAL_MOB_RADIUS+(data.mobRadius||.45)*.5;
            if(laserBeamHitsColumn(trace,mob.mesh.position,height,radius)){
                burned.add(mob);
                damageMob(mob,9999,'laser');
            }
        }
    }
}
(function installLethalLasers(){
    if(typeof updateLaserBeams!=='function')return;
    const base=updateLaserBeams;
    updateLaserBeams=function(delta,force){
        base(delta,force);
        try{laserLethalityTick();}catch(error){console.warn('laser lethality check failed',error);}
    };
})();
