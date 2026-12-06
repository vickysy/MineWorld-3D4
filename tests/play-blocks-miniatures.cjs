const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1280,height:800}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>requestAnimationFrame=()=>0);
  await page.goto(process.env.GAME_URL||pathToFileURL(path.resolve(__dirname,'../game3d.html')).href);
  await page.waitForFunction(()=>expansionReady);
  console.log(await page.evaluate(()=>{
   const passed=[],check=(ok,name)=>{if(!ok)throw Error(name);passed.push(name);};
   window.featureReset=()=>{
    clearExpansionWorld();clearNuclearMissiles();clearMech();resetPlayerFlight();restoreMicroEdits([]);restoreFineVoxelEdits([]);
    worldMap.clear();modifiedColumns.clear();heightCache.clear();columnMinY.clear();chunkMaxY.clear();rebuildQueue.clear();chunkQueue.length=0;
    for(const meshes of chunkMeshes.values())for(const m of Object.values(meshes))releaseChunkMesh(m);chunkMeshes.clear();
    for(const list of [villagers,zombies,creepers,animals,endermen]){for(const m of list)disposeModModel(m.mesh);list.length=0;}
    selectedTerrain='moon';currentDimension='overworld';getSurfaceHeight=()=>0;
    for(let x=-12;x<=12;x++)for(let z=-12;z<=12;z++)worldMap.set(`${x},0,${z}`,3);
    gameMode='creative';isGameStarted=true;controls.isLocked=true;playerScale=1;camera.position.set(0,3,8);camera.updateMatrixWorld(true);
    blocker.style.display='none';inventoryUI.style.display='none';document.getElementById('home-panel').hidden=true;document.getElementById('command-panel').hidden=true;
   };
   featureReset();
   for(const id of [ICE_ID,SLIME_ID,STICKY_PISTON_ID]){check(!!document.getElementById(`inv-${id-12}`),getBlockName(id)+' inventory entry');check(Object.values(getInventorySlotMapping()).includes(id),getBlockName(id)+' selectable');}
   check(materials[ICE_ID].opacity>.6&&materials[ICE_ID].opacity<.9&&!occludesBlockFaces(ICE_ID),'Ice slightly translucent without hiding adjacent faces');
   setBlock(0,0,0,1);mineBlock(new THREE.Vector3(0,0,0),false,new THREE.Vector3(0,1,0));check(getBlock(0,0,0)===2,'Top hit removes grass turf but retains dirt');
   mineBlock(new THREE.Vector3(0,0,0),false,new THREE.Vector3(0,1,0));check(getBlock(0,0,0)===0,'Next hit removes underlying dirt');
   setBlock(0,0,0,SLIME_ID);camera.position.set(0,.5+getPlayerHeight(),0);velocity.set(0,0,0);
   check(bounceOnSlime(camera.position.clone().add(new THREE.Vector3(0,.2,0)),-9)&&velocity.y>0,'Slime bounces a landing player');
   camera.position.set(0,3,8);setBlock(2,1,0,STICKY_PISTON_ID);pistonDirections.set('2,1,0',{x:1,y:0,z:0});
   check(extendPiston(2,1,0),'Sticky piston extends');setBlock(4,1,0,4);check(retractPiston(2,1,0)&&getBlock(3,1,0)===4&&getBlock(4,1,0)===0,'Sticky face pulls a newly attached block');
   updatePistonVisuals(.2);check(!!pistonVisuals.get('2,1,0').userData.slime,'Sticky piston visible green coating');
   featureReset();detonateAt([0,1,0]);const single=[...worldMap.values()].filter(id=>id===0).length;
   featureReset();for(let x=0;x<3;x++)setBlock(x,1,0,TNT_ID);detonateAt([0,1,0]);
   check([0,1,2].every(x=>getBlock(x,1,0)===0)&&!movingTNT.size&&[...worldMap.values()].filter(id=>id===0).length>single*2,'Connected TNT produces one stronger blast with no duplicate charges');
   featureReset();setBlock(0,1,0,NUKE_ID);check(igniteNuke(0,1,0)&&nuclearMissiles.length===1&&getBlock(0,1,0)===0,'Nuke starts falling instead of instant destruction');
   const shot=nuclearMissiles[0],high=shot.mesh.position.y;updateNuclearMissiles(.5);check(shot.mesh.position.y<high&&shot.mesh.position.x===0&&shot.mesh.position.z===0,'Nuke descends vertically');
   const save=saveNuclearMissiles();restoreNuclearMissiles(save);check(nuclearMissiles[0].drop,'Falling bomb survives save/load');
   const flight={from:[0,2,0],target:[30,0,10]};check(nuclearFlightPoint(flight,.8).x===30&&nuclearFlightPoint(flight,.9).z===10&&nuclearFlightPoint(flight,.9).y<nuclearFlightPoint(flight,.8).y,'Launcher final approach is top-down');
   featureReset();gameDifficulty='normal';dayTime=Math.PI*1.5;setBlock(6,1,-10,WHEAT_RIPE);
   const party=spawnPillagerParty([0,1,0],{home:{x:0,y:0,z:0,farm:true}});check(!!party&&party.members.filter(m=>m.harvester).length===2,'Raiding party has dedicated harvesters');
   const farmer=party.members[0];farmer.mesh.position.set(6,1,-9.3);farmer.partyStep=party.route.length-1;
   spawnVillagerAt(10,1,-9);const villager=villagers[villagers.length-1],healthBefore=villager.hp;
   const guard=party.members[2];guard.mesh.position.set(8,1,-7);guard.partyStep=party.route.length-1;guard.attackTimer=0;
   updateAdventureMobs(.2);check(farmer.harvesting&&getBlock(6,1,-10)===WHEAT_RIPE&&farmer.vx===0&&farmer.vz===0,'Harvester pauses at wheat instead of circling or chasing villagers');
   for(let i=0;i<60;i++){updateAdventureMobs(1/60);updateFlyingArrows(1/60);}
   check(getBlock(6,1,-10)===WHEAT_YOUNG&&farmer.raid.loot?.id===WHEAT&&party.leaving,'Harvester takes real wheat then party retreats');
   check(villager.hp<healthBefore,'Raid escort actually damages a villager');
   featureReset();
   for(const level of [1,2,3,4,5,6]){
    playerScale=1/microDivisions(level);camera.position.set(0,3,8);
    const floor=microCellAt(level*2,.5-playerScale*.5,0,level),hit={...floor,type:3,norm:new THREE.Vector3(0,1,0)};
    const before=JSON.stringify([...worldMap]);
    check(placeMicroBlock(hit,SHOWER_ID),'Place functional shower at shrink level '+level);
    const c=offsetMicroCell(floor,0,1,0),r=miniatureRecord(c),m=miniatureModels.get(r.key);m.updateMatrixWorld(true);
    check(Math.abs(m.scale.x-playerScale)<1e-10&&m.children.length>3,'Shower retains original model at level '+level);
    currentBlock=2;check(useMiniatureRecord(r,{shiftKey:false})&&r.data.on,'Right-click toggles tiny shower at level '+level);
    updateMiniatureWorld(.2);check(m.userData.waterDrops.visible&&m.userData.waterDrops.children.length>=40,'Tiny shower visibly sprays at level '+level);
    check(JSON.stringify([...worldMap])===before,'Tiny device never edits full-size world at level '+level);
    const chestFloor=offsetMicroCell(floor,4,0,0);check(placeMicroBlock({...chestFloor,type:3,norm:new THREE.Vector3(0,1,0)},CHEST_ID),'Place tiny chest '+level);
    const chest=miniatureRecord(offsetMicroCell(chestFloor,0,1,0));check(chestTransfer(chest,0,'store',4,64)===64&&chestTransfer(chest,0,'take',4,2)===2,'Tiny chest stores and retrieves real inventory '+level);
    const furnaceFloor=offsetMicroCell(floor,7,0,0);check(placeMicroBlock({...furnaceFloor,type:3,norm:new THREE.Vector3(0,1,0)},13),'Place tiny furnace '+level);
    const fc=offsetMicroCell(furnaceFloor,0,1,0),fp=miniatureCenter(fc);camera.position.copy(fp).add(new THREE.Vector3(0,2*playerScale,2*playerScale));
    check(addFurnaceTorch(fc)&&furnaceHasHeat(fc)&&smeltOreAt(fc,36,1)===1,'Tiny furnace actually smelts iron '+level);
   }
   const saved=JSON.parse(JSON.stringify(saveMiniatures()));clearMiniatures();restoreMiniatures(saved);updateMiniatureWorld(.2);
   check(miniatureRecords.size===saved.records.length&&[...miniatureRecords.values()].filter(r=>r.id===SHOWER_ID).every(r=>r.data.on),'Miniature state survives save/load');
   featureReset();playerScale=.05;camera.position.set(0,3,8);
   window.tinyPut=(x,z,id)=>{const floor=microCellAt(x*.05,.475,z*.05,1),h={...floor,type:3,norm:new THREE.Vector3(0,1,0)};if(!placeMicroBlock(h,id))throw Error('place '+id);return miniatureRecord(offsetMicroCell(floor,0,1,0));};
   const piston=tinyPut(0,0,STICKY_PISTON_ID);piston.data.dir=[1,0,0];piston.data.mode='cycle';
   tinyPut(-1,0,28);const lever=tinyPut(-3,0,30);useMiniatureRecord(lever,{shiftKey:false});
   const front=offsetMicroCell(piston.cell,1,0,0),end=offsetMicroCell(front,1,0,0);miniatureWrite(front,4);const worldBefore=JSON.stringify([...worldMap]);
   for(let i=0;i<12;i++)updateMiniatureWorld(1/60);
   check(piston.data.extended&&getMicroType(front)===PISTON_HEAD_ID&&getMicroType(end)===4,'Tiny redstone circuit pushes a tiny wood block');
   for(let i=0;i<42;i++)updateMiniatureWorld(1/60);
   check(!piston.data.extended&&getMicroType(front)===4&&getMicroType(end)===0,'Tiny piston retracts without duplicate blocks');
   check(JSON.stringify([...worldMap])===worldBefore,'Operating tiny pistons leaves full-size terrain unchanged');
   const lock=tinyPut(-1,1,PASSWORD_LOCK_ID);updateMiniaturePower([...miniatureRecords.values()]);
   check(!piston.data.powered,'Tiny password lock cannot be bypassed with a lever');lock.data.remaining=8;updateMiniaturePower([...miniatureRecords.values()]);
   check(piston.data.powered,'Unlocked tiny lock powers the connected piston');
   check(setBlock(lock.cell.x,lock.cell.y,lock.cell.z,3)===false,'Covering an entire parent cannot erase a miniature lock');
   miniatureRemove(lock);updateMiniaturePower([...miniatureRecords.values()]);
   const support=offsetMicroCell(piston.cell,0,3,5),chargeCell=offsetMicroCell(support,0,1,0);miniatureWrite(chargeCell,TNT_ID);miniatureRegister(chargeCell,TNT_ID,{id:TNT_ID});
   for(let i=0;i<60;i++)updateMiniatureWorld(1/60);
   const landed=[...miniatureRecords.values()].find(r=>r.id===TNT_ID);
   check(landed&&landed.y<miniatureCenter(chargeCell).y&&!miniatureShots.length,'Unsupported tiny TNT falls and lands intact');
   primeMiniatureTNT(landed);for(let i=0;i<260;i++)updateMiniatureWorld(1/60);
   check(!miniatureShots.length&&JSON.stringify([...worldMap])===worldBefore,'Tiny TNT blast changes only small voxels, not entire world blocks');
   const smoke=explosionParticles.find(p=>p.effectScale);updateExplosionParticles(.1);
   check(smoke&&smoke.mesh.scale.x<.15,'Tiny blast smoke stays tiny while expanding');
   const floor=microCellAt(.25,.475,0,1),hit={...floor,type:3,norm:new THREE.Vector3(0,1,0)};
   check(placeMicroBlock(hit,SHOWER_ID),'Interaction screenshot shower');window.testTinyShower=miniatureRecord(offsetMicroCell(floor,0,1,0));
   currentBlock=2;camera.position.set(.275,.56,.15);camera.lookAt(testTinyShower.x,testTinyShower.y+.025,testTinyShower.z);camera.near=.0005;camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
   document.dispatchEvent(new MouseEvent('mousedown',{button:2}));check(testTinyShower.data.on,'Actual mouse handler reaches miniature shower');
   buildChunkMesh(0,0);buildChunkMesh(-1,0);updateMicroVoxelOverlay();updateMiniatureWorld(.2);
   heldItemGroup.visible=false;microTarget.visible=false;scene.fog=null;renderer.render(scene,camera);
   return passed;
  }));
  fs.mkdirSync('/private/tmp/mc-play-blocks',{recursive:true});
  await page.screenshot({path:'/private/tmp/mc-play-blocks/desktop.png'});
  for(const viewport of [{width:1280,height:800},{width:390,height:844}]){
   await page.setViewportSize(viewport);
   const pixels=await page.evaluate(()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);renderer.render(scene,camera);const gl=renderer.getContext(),p=new Uint8Array(40*40*4);gl.readPixels(Math.floor(gl.drawingBufferWidth/2)-20,Math.floor(gl.drawingBufferHeight/2)-20,40,40,gl.RGBA,gl.UNSIGNED_BYTE,p);return new Set(Array.from({length:1600},(_,i)=>p.slice(i*4,i*4+3).join(','))).size;});
   assert.ok(pixels>4,'nonblank scene '+viewport.width);await page.screenshot({path:`/private/tmp/mc-play-blocks/view-${viewport.width}.png`});
  }
  assert.deepEqual(errors,[]);console.log('Desktop/mobile canvases and browser errors checked.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
