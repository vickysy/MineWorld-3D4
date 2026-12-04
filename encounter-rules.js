// Main integration: load before adventure-mobs.js. In the zombie loop replace
// targeting, walking/gravity and both damage blocks with updateZombieEncounter(z,delta).
// Keep damage-state removal, sounds and animation. After damageMob's initial guard:
// if(!encounterDamageAllowed(source))return false;
function villageSpawnRadius(home){return home.farm?(wildernessVersion>=4?80:62):24;}
function naturalVillageZones(x,z,home=null){
    if(currentDimension!=='overworld'||selectedTerrain==='moon')return [];
    const zones=new Map(),add=h=>{const key=h.x+','+h.z,old=zones.get(key);if(!old||villageSpawnRadius(h)>villageSpawnRadius(old))zones.set(key,h);};
    // Include neighboring regions: a village boundary can cross the region containing the player.
    if(selectedTerrain==='random'&&wildernessVersion>=3){
        for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++){
            const region=villageRegion(x+dx*192,z+dz*192);if(region)add({...region,farm:true});
        }
    }
    for(const v of villagers){
        if(v.eggId||v.merchantId||v.dying||v.dimension&&v.dimension!==currentDimension)continue;
        const h=v.raidHome||(v.raidHome={x:Math.round(v.mesh.position.x),y:Math.round(v.mesh.position.y-1),z:Math.round(v.mesh.position.z),farm:false});
        if(Math.hypot(h.x-x,h.z-z)>220)continue;
        if([...zones.values()].some(c=>c.farm&&Math.hypot(h.x-c.x,h.z-c.z)<villageSpawnRadius(c)))continue;
        add(h);
    }
    if(home)add(home);
    return [...zones.values()];
}
function insideVillageSpawnZone(x,z,zones){
    return zones.some(h=>Math.hypot(x-h.x,z-h.z)<villageSpawnRadius(h)+6);
}
function naturalMobSpawnPoint(x,z,height,radius,zones,occupied){
    x=Math.round(x);z=Math.round(z);
    if(insideVillageSpawnZone(x,z,zones))return null;
    const y=getSurfaceHeight(x,z)+1,p=new THREE.Vector3(x,y,z);
    const floor=getBlock(x,y-1,z);
    if(!isSolid(x,y-1,z)||isWaterType(floor)||floor===LAVA_ID||mobBodyBlocked(p,height,radius))return null;
    for(let dy=0;dy<Math.ceil(height);dy++){
        const type=getBlock(x,y+dy,z);if(isWaterType(type)||type===25||type===LAVA_ID)return null;
    }
    if(p.distanceToSquared(camera.position)<144||occupied.some(m=>m.mesh.position.distanceToSquared(p)<2.25))return null;
    const top=Math.max(y+8,chunkMaxY.get(Math.floor(x/16)+','+Math.floor(z/16))||0);
    for(let roof=y+2;roof<=top;roof++)if(isSolid(x,roof,z))return null;
    return p;
}
function villageApproachRoute(home,origin,destination){
    if(!home.farm)return [destination.slice()];
    const dx=origin[0]-home.x,dz=origin[2]-home.z,y=home.y+1;
    // Enter along the generated village roads, not straight through the houses.
    const large=wildernessVersion>=4,edgeX=large?39:24,edgeZ=large?46:32,roadZ=large?9:-8;
    const entry=Math.abs(dx)>Math.abs(dz)?[home.x+Math.sign(dx)*edgeX,y,home.z+roadZ]:[home.x,y,home.z+Math.sign(dz)*edgeZ];
    const route=[entry];
    if(entry[0]!==home.x)route.push([home.x,y,entry[2]]);
    route.push([home.x,y,destination[2]],destination.slice());
    return route;
}
function findNaturalZombieSpawn(){
    const zones=naturalVillageZones(camera.position.x,camera.position.z);
    const home=zones.filter(h=>Math.hypot(h.x-camera.position.x,h.z-camera.position.z)<villageSpawnRadius(h)+16)
        .sort((a,b)=>Math.hypot(a.x-camera.position.x,a.z-camera.position.z)-Math.hypot(b.x-camera.position.x,b.z-camera.position.z))[0];
    const occupied=[...zombies,...creepers,...villagers,...animals,...endermen,...adventureMobs].filter(m=>!m.dying);
    const start=Math.random()*Math.PI*2,base=home?villageSpawnRadius(home)+10:25;
    for(let attempt=0;attempt<24;attempt++){
        const angle=start+attempt*Math.PI/4,distance=base+Math.random()*12+Math.floor(attempt/8)*4;
        const x=(home?.x??camera.position.x)+Math.cos(angle)*distance,z=(home?.z??camera.position.z)+Math.sin(angle)*distance;
        const position=naturalMobSpawnPoint(x,z,1.95,.35,zones,occupied);if(!position)continue;
        return {position,route:home?villageApproachRoute(home,position.toArray(),[home.x,home.y+1,home.z]):null};
    }
    return null;
}
function guideZombieApproach(mob,delta){
    if(!mob.villageApproach)return false;
    mob.approachTime-=delta;
    const p=mob.mesh.position,target=mob.villageApproach[0];
    if(mob.approachTime<=0||!target){mob.villageApproach=null;return false;}
    if(Math.hypot(target[0]-p.x,target[2]-p.z)<1.4&&Math.abs(target[1]-p.y)<2){mob.villageApproach.shift();return true;}
    steerEncounterMob(mob,target[0]-p.x,target[2]-p.z,.55);return true;
}
function encounterDamageAllowed(source){
    return gameDifficulty!=='peaceful'||!['hostile','companion'].includes(source);
}
function encounterTargetAlive(target){
    if(target===camera)return hostileMobsEnabled()&&!isRespawning;
    return !!target&&!target.dying&&target.hp!==0&&target.mesh?.parent===scene&&
        (!target.dimension||target.dimension===currentDimension);
}
function encounterVictims(){
    return [...new Set([...villagers,...[...zombies,...creepers,...endermen,...animals].filter(isCompanion)])];
}
function encounterTargetPosition(target){
    if(target===camera)return camera.position.clone().add(new THREE.Vector3(0,-getPlayerHeight()*.35,0));
    const height=target.mesh.userData.mobHeight||(target.kind==='enderman'?2.9:1.95);
    return target.mesh.position.clone().add(new THREE.Vector3(0,height*.55-.5,0));
}
function encounterTargetVisible(mob,target,{range=18,originHeight=.9,maxHeight=6}={}){
    if(gameDifficulty==='peaceful'||!encounterTargetAlive(target)||target===mob)return false;
    const p=mob.mesh.position,point=encounterTargetPosition(target),origin=p.clone();origin.y+=originHeight;
    return Math.abs(point.y-origin.y)<=maxHeight&&p.distanceToSquared(point)<=range*range&&hasClearLineBetween(origin,point);
}
function encounterHostiles(){
    return [...zombies.filter(m=>!isCompanion(m)),...adventureMobs.filter(m=>m.kind==='pillager')];
}
function selectHostileTarget(mob,options={}){
    const previous=mob.encounterTarget;mob.encounterTarget=null;
    if(gameDifficulty==='peaceful'||mob.dying)return null;
    const targets=encounterVictims();if(hostileMobsEnabled())targets.push(camera);
    const visible=targets.filter(t=>encounterTargetVisible(mob,t,options)).map(target=>({target,distance:mob.mesh.position.distanceTo(encounterTargetPosition(target))}));
    const nearestOther=Math.min(Infinity,...visible.filter(t=>t.target!==camera).map(t=>t.distance));
    const hostiles=encounterHostiles();let best=null,bestScore=Infinity;
    for(const {target,distance} of visible){
        // Nearby residents never lose to a farther player because of crowd weighting.
        if(target===camera&&nearestOther<distance)continue;
        let crowd=0;
        for(const other of hostiles)if(other!==mob&&encounterTargetAlive(other)&&other.encounterTarget===target&&other.mesh.position.distanceToSquared(mob.mesh.position)<144)crowd++;
        const score=distance+Math.min(2.1,crowd*.7)-(target===previous?0.25:0);
        if(score<bestScore){best=target;bestScore=score;}
    }
    mob.encounterTarget=best;
    if(previous&&!best){mob.wanderHome=mob.mesh.position.clone();mob.wanderTime=0;}
    return best;
}
function steerEncounterMob(mob,dx,dz,speed,height=1.95,radius=.35){
    mob.vx=mob.vz=0;const length=Math.hypot(dx,dz);if(length<.01||!speed)return;
    let x=dx/length,z=dz/length;const p=mob.mesh.position;
    for(const other of encounterHostiles()){
        if(other===mob||other.dying||other.mesh.parent!==scene)continue;
        const ox=p.x-other.mesh.position.x,oz=p.z-other.mesh.position.z,d=Math.hypot(ox,oz);
        if(d>.01&&d<1.15&&Math.abs(p.y-other.mesh.position.y)<1.5){const push=(1.15-d)*.7;x+=ox/d*push;z+=oz/d*push;}
    }
    const angle=Math.atan2(x,z);
    for(const offset of [0,.6,-.6,1.2,-1.2]){
        const a=angle+offset,next=p.clone().add(new THREE.Vector3(Math.sin(a)*.65,0,Math.cos(a)*.65));
        const nx=Math.round(next.x),ny=Math.round(next.y-1),nz=Math.round(next.z),floor=getBlock(nx,ny,nz);
        if(isWaterType(floor)||floor===LAVA_ID)continue;
        if(!isSolid(nx,ny,nz)){
            const below=getBlock(nx,ny-1,nz);
            if(!isSolid(nx,ny-1,nz)||isWaterType(below)||below===LAVA_ID)continue;
        }
        if(mobBodyBlocked(next,height,radius)){
            next.y+=1;if(!mob.onGround||mobBodyBlocked(next,height,radius))continue;
        }
        mob.vx=Math.sin(a)*speed;mob.vz=Math.cos(a)*speed;return;
    }
}
function wanderEncounterMob(mob,delta,speed=.32){
    const p=mob.mesh.position;
    if(!mob.wanderHome||mob.wanderHome.distanceToSquared(p)>144)mob.wanderHome=p.clone();
    mob.wanderTime=Math.max(0,(mob.wanderTime||0)-delta);
    if(!mob.wanderTime){
        mob.wanderTime=1.8+Math.random()*2.5;
        mob.wanderAngle=Math.random()*Math.PI*2;mob.wanderMoving=Math.random()>.3;
    }
    let dx=Math.sin(mob.wanderAngle),dz=Math.cos(mob.wanderAngle);
    if(p.distanceToSquared(mob.wanderHome)>36){dx=mob.wanderHome.x-p.x;dz=mob.wanderHome.z-p.z;}
    steerEncounterMob(mob,dx,dz,mob.wanderMoving?speed:0);
}
function updateZombieEncounter(z,delta){
    const friendly=isCompanion(z),fighting=gameDifficulty!=='peaceful';
    const target=friendly?(fighting?findCompanionEnemy(z):null):selectHostileTarget(z);
    z.attackCooldown=Math.max(0,(z.attackCooldown||0)-delta);z.vx=z.vz=0;
    if(friendly){
        const destination=target?target.mesh.position:camera.position,dx=destination.x-z.mesh.position.x,dz=destination.z-z.mesh.position.z,d=Math.hypot(dx,dz);
        if(d>(target?0.85:2.6)){z.vx=dx/d*1.6;z.vz=dz/d*1.6;}
    }else if(target){
        const point=encounterTargetPosition(target),dx=point.x-z.mesh.position.x,dz=point.z-z.mesh.position.z;
        if(Math.hypot(dx,dz)>.85)steerEncounterMob(z,dx,dz,.55);
    }else if(fighting&&!guideZombieApproach(z,delta))wanderEncounterMob(z,delta);
    moveWalkingMob(z,delta,1.95,.35);
    if(!fighting||!target||z.attackCooldown||!encounterTargetVisible(z,target,{range:1.5,maxHeight:1.5}))return;
    if(target===camera)takeDamage(1);else damageMob(target,1,friendly?'companion':'hostile');
    z.attackCooldown=.9;
}
