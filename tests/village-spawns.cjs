const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
    const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
    try{
        const page=await browser.newPage({viewport:{width:1200,height:800}}),errors=[];
        page.on('pageerror',e=>errors.push(e.message));await page.addInitScript(()=>requestAnimationFrame=()=>0);
        await page.goto(process.env.GAME_URL||pathToFileURL(path.resolve(__dirname,'../game3d.html')).href,{timeout:120000});
        await page.waitForFunction(()=>expansionReady&&!worldLoading,null,{polling:50});
        await page.evaluate(()=>{
            window.ok=(v,name)=>{if(!v)throw Error(name);};window.realSpawnHeight=getSurfaceHeight;
            window.resetSpawns=(terrain='plains')=>{
                clearCombatState();clearExpansionWorld();
                for(const list of [villagers,animals,zombies,creepers,endermen,droppedItems,explosionParticles]){for(const m of list)disposeModModel(m.mesh);list.length=0;}
                for(const group of chunkMeshes.values())for(const mesh of Object.values(group))releaseChunkMesh(mesh);
                chunkMeshes.clear();rebuildQueue.clear();worldMap.clear();modifiedColumns.clear();columnMinY.clear();chunkMaxY.clear();chunkScanYRanges.clear();heightCache.clear();
                currentDimension='overworld';selectedTerrain=terrain;seed=42;setWildernessVersion(5);getSurfaceHeight=terrain==='random'?realSpawnHeight:()=>79;
                gameMode='creative';gameDifficulty='normal';isGameStarted=true;controls.isLocked=true;isSleeping=isRespawning=worldLoading=false;
                playerScale=1;health=maxHealth;activeMech=null;resetPlayerFlight();clearMovementInput();dayTime=Math.PI*1.5;camera.position.set(0,81.1,0);
            };
            window.fixedSpawnRandom=(value,fn)=>{const original=Math.random;Math.random=()=>value;try{return fn();}finally{Math.random=original;}};
            window.stepSpawnMobs=(seconds)=>{for(let i=0;i<seconds*30;i++)updateAdventureMobs(1/30);};
        });
        console.log(await page.evaluate(()=>{
            resetSpawns();spawnVillagerAt(0,80,0);const home=nearbyPillagerVillage();
            villagers[0].mesh.position.set(18,80,0);ok(nearbyPillagerVillage()===home,'Village boundary stays anchored when a resident walks');
            for(let i=0;i<12;i++){
                const zombie=fixedSpawnRandom(i/12,spawnZombie);ok(zombie,'Find an exterior zombie spawn '+i);
                ok(Math.hypot(zombie.mesh.position.x,zombie.mesh.position.z)>=30,'Zombie is outside the entire cottage village buffer');
                ok(!mobBodyBlocked(zombie.mesh.position,1.95,.35)&&zombie.onGround,'Zombie starts grounded with a clear body');
                ok(zombie.villageApproach?.length,'Village zombie has a fixed approach route');
            }
            const zombie=zombies[0],before=zombie.mesh.position.clone();
            for(let i=0;i<300;i++)updateZombieEncounter(zombie,1/30);
            ok(zombie.mesh.position.distanceTo(before)>3&&zombie.mesh.position.length()<before.length(),'Exterior zombie actually walks toward the village');
            camera.position.copy(zombie.mesh.position).add(new THREE.Vector3(.5,1.1,0));
            updateZombieEncounter(zombie,.1);ok(zombie.encounterTarget!==camera&&health===maxHealth,'Creative remains immune near a naturally spawned zombie');
            gameMode='survival';updateZombieEncounter(zombie,.1);ok(health<maxHealth,'Survival still receives nearby zombie damage');
            gameMode='creative';camera.position.set(0,81.1,0);
            const ally=spawnMobFromEgg(69,0,80,0);ok(ally&&isCompanion(ally),'Egg companions may still be placed inside the village');
            resetSpawns();spawnVillagerAt(0,80,0);
            const zones=naturalVillageZones(0,0),empty=[];
            setGenBlock(40,80,0,24);ok(!naturalMobSpawnPoint(40,0,1.95,.35,zones,empty),'No spawning in water');
            setGenBlock(40,80,0,0);setGenBlock(40,79,0,LAVA_ID);ok(!naturalMobSpawnPoint(40,0,1.95,.35,zones,empty),'No spawning on lava');
            setGenBlock(40,79,0,0);ok(!naturalMobSpawnPoint(40,0,1.95,.35,zones,empty),'No spawning over missing ground');
            setGenBlock(40,79,0,1);setGenBlock(40,85,0,3);ok(!naturalMobSpawnPoint(40,0,1.95,.35,zones,empty),'No spawning under a house roof');
            setGenBlock(40,85,0,0);ok(naturalMobSpawnPoint(40,0,1.95,.35,zones,empty),'Open dry exterior ground is allowed');
            const original=getSurfaceHeight;getSurfaceHeight=()=>0;
            ok(!spawnZombie()&&!startVillageRaid(home)&&!zombies.length&&!adventureMobs.length,'All unsafe exterior candidates cause a deferred spawn, not an inside-village fallback');
            getSurfaceHeight=original;
            for(const [r,size] of [[0,6],[.5,7],[.999,8]]){
                resetSpawns();const party=fixedSpawnRandom(r,()=>spawnPillagerParty([0,80,0],{home}));
                ok(party?.members.length===size,'Complete chosen party size '+size);
                ok(party.members.every(m=>Math.hypot(m.mesh.position.x,m.mesh.position.z)>=30),'Whole party is outside the cottage boundary');
            }
            resetSpawns();for(let i=0;i<15;i++)spawnAdventureMob(PILLAGER_EGG,i*2,80,-20);
            ok(!spawnPillagerParty([0,80,0],{home})&&adventureMobs.length===15,'Five free slots cannot create a partial party');
            resetSpawns();const allocation=spawnAdventureMob;let calls=0;
            spawnAdventureMob=(...args)=>++calls%3===0?null:allocation(...args);
            try{ok(!startVillageRaid(home)&&!adventureMobs.length,'Failed model allocation rolls back every partial formation');}finally{spawnAdventureMob=allocation;}
            gameDifficulty='peaceful';ok(!startVillageRaid(home),'Peaceful does not start raids');gameDifficulty='normal';
            const authority=thermalAuthority;thermalAuthority=()=>false;
            try{ok(!startVillageRaid(home),'Guests do not duplicate the host raid');}finally{thermalAuthority=authority;}
            dayTime=Math.PI/2;ok(!startVillageRaid(home),'No daytime raid');
            setWildernessVersion(3);const oldHome={x:0,y:79,z:0,farm:true};
            ok(insideVillageSpawnZone(66,0,[oldHome])&&!insideVillageSpawnZone(70,0,[oldHome]),'Legacy village uses its own boundary and safety margin');
            ok(villageApproachRoute(oldHome,[80,80,0],[6,80,0])[0].join(',')==='24,80,-8','Legacy villages use legacy roads');
            setWildernessVersion(5);
            return 'PASS: cottage exclusion, anchored boundaries, zombie approach, safe terrain/roof checks, modes, egg companions and atomic 6/7/8-member parties.';
        }));
        console.log(await page.evaluate(()=>{
            resetSpawns('random');let homes=[];
            for(let rx=-2;rx<=2;rx++)for(let rz=-2;rz<=2;rz++){const h=villageRegion(rx*192,rz*192);if(h)homes.push({...h,farm:true});}
            ok(homes.length>=3,'Find real seeded villages');let checked=0;
            for(const h of homes.slice(0,4)){
                camera.position.set(h.x,h.y+2.1,h.z);
                const zones=naturalVillageZones(h.x,h.z);
                ok(zones.some(z=>z.x===h.x&&z.z===h.z&&z.farm),'Procedural village is protected before residents are loaded');
                const edge=naturalVillageZones(h.x+110,h.z);
                ok(edge.some(z=>z.x===h.x&&z.z===h.z),'Neighboring region still excludes this village');
                for(let i=0;i<8;i++){
                    const zombie=fixedSpawnRandom(i/8,spawnZombie);
                    if(zombie){checked++;ok(!insideVillageSpawnZone(zombie.mesh.position.x,zombie.mesh.position.z,zones),'Seeded zombie outside all village zones');}
                }
                for(const m of zombies)disposeModModel(m.mesh);zombies.length=0;
                const party=spawnPillagerParty([h.x,h.y+1,h.z],{home:h});
                if(party){checked+=party.members.length;ok(party.members.length>=6&&party.members.every(m=>!insideVillageSpawnZone(m.mesh.position.x,m.mesh.position.z,zones)),'Real terrain party is complete and outside every village');}
                clearAdventureMobs();
            }
            ok(checked>=16,'Spawn checks exercise actual successful real-world placements');
            window.spawnVillage=homes.find(h=>h.y>SEA_LEVEL+8)||homes[0];
            const h=spawnVillage;camera.position.set(h.x,h.y+2.1,h.z);
            for(let cx=Math.floor((h.x-112)/16);cx<=Math.floor((h.x+112)/16);cx++)for(let cz=Math.floor((h.z-112)/16);cz<=Math.floor((h.z+112)/16);cz++){
                generateHouseData(cx,cz);generateTrees(cx,cz);
            }
            // No residents in this travel probe: combat must not distract the party from the route under test.
            for(const m of villagers)disposeModModel(m.mesh);villagers.length=0;
            ok(fixedSpawnRandom(.5,()=>startVillageRaid(h)),'Find a whole-party site with generated trees and houses');
            window.spawnParty=adventureMobs[0].party;
            ok(spawnParty.members.every(m=>Math.hypot(m.mesh.position.x-h.x,m.mesh.position.z-h.z)>=86),'Raid begins beyond the 80-block village plus its safety margin');
            const before=spawnParty.members.map(m=>m.mesh.position.clone());
            for(let i=0;i<300;i++){
                updateAdventureMobs(1/30);
                ok(spawnParty.members.every(m=>!mobBodyBlocked(m.mesh.position,1.98,.42)),'Walking raiders never intersect generated terrain or houses');
            }
            ok(spawnParty.members.every((m,i)=>m.mesh.position.distanceTo(before[i])>3),'Every raider makes actual progress on generated terrain');
            ok(adventureMobs.length===spawnParty.members.length,'Only one real village party is running');
            return {checked,village:h,partySize:spawnParty.members.length,spawn:before.map(p=>p.toArray()),movement:spawnParty.members.map((m,i)=>m.mesh.position.distanceTo(before[i]))};
        }));
        console.log(await page.evaluate(()=>{
            const party=spawnParty;
            stepSpawnMobs(Math.ceil(party.time)+35);
            ok(party.leaving,'Real village raid eventually retreats');
            ok(droppedItems.some(d=>d.itemType===WHEAT||d.itemType===RICE),'Actual road route reaches a field and brings back its crop');
            ok(!adventureMobs.length,'All party members finish their return route');
            for(const random of [0,.25,.75,.999]){
                clearAdventureMobs();
                ok(fixedSpawnRandom(random,()=>startVillageRaid(spawnVillage)),'Start another deterministic approach '+random);
                const next=adventureMobs[0].party,before=next.members.map(m=>m.mesh.position.clone());
                stepSpawnMobs(10);
                ok(next.members.every((m,i)=>m.mesh.position.distanceTo(before[i])>3),'Every member advances on approach '+random);
            }
            return 'PASS: generated village houses, crops, exterior march and full return route.';
        }));
        assert.deepEqual(errors,[]);console.log('PASS: no browser errors.');
    }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
