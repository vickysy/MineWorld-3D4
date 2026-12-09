// Miniature devices own cells in the existing fine voxel grid, never whole world blocks.
const miniatureRecords=new Map(),miniatureOwners=new Map(),miniatureModels=new Map();
const miniatureLockBindings=new Map();
const miniatureShots=[];
let miniatureTime=0,miniatureTick=0,miniatureLiquidCursor=0,miniatureBulk=false;
function miniatureCenter(c){const s=microCellSize(c);return new THREE.Vector3(c.x-.5+(c.mx+.5)*s,c.y-.5+(c.my+.5)*s,c.z-.5+(c.mz+.5)*s);}
function miniatureRecord(c){
    for(let l=c.level||1;l>=1;l--){const r=miniatureRecords.get(miniatureOwners.get(detailKey(microAncestor(c,l))));if(r)return r;}
    return null;
}
function miniatureCustom(id){return !!HOME_ITEMS[id]||isPistonType(id)||!!MACHINE_ITEMS[id]||[16,28,30,31,PRESSURE_PLATE_ID,14].includes(id);}
function miniatureFunctional(id){return miniatureCustom(id)||[12,13,TNT_ID,NUKE_ID,28,24,LAVA_ID,DRY_SPONGE_ID].includes(id);}
function miniatureWrite(c,type){
    if(miniatureBulk&&(c.level||1)>1){
        if(!canEditPasswordCircuit(c.x,c.y,c.z)||getBlock(c.x,c.y,c.z)===PASSWORD_LOCK_ID)return false;
        if(refinedMicroCells.has(detailKey(c)))clearFineDescendants(c);
        fineVoxelEdits.set(detailKey(c),type);markMicroNeighborhood(c.x,c.y,c.z);return true;
    }
    if(setMicroPlacement(c,type)===false)return false;
    if(!type&&(c.level||1)===1){
        const key=detailKey(c),parent=microParentKey(c.x,c.y,c.z);microMinedBlocks.add(key);
        if(!microEdits.has(parent))microEdits.set(parent,new Set());
        microEdits.get(parent).add(microIndex(c.mx,c.my,c.mz));
    }
    return true;
}
function miniatureRegister(cell,id,data={},parts=[]){
    const p=miniatureCenter(cell),key='micro:'+detailKey(cell);
    const r={key,id,cell:{...cell},dimension:currentDimension,micro:true,x:p.x,y:p.y,z:p.z,data,parts};
    miniatureRecords.set(key,r);
    for(const c of [cell,...parts])miniatureOwners.set(detailKey(c),key);
    if(data.extended&&data.dir)miniatureOwners.set(detailKey(offsetMicroCell(cell,...data.dir)),key);
    return r;
}
function canEditMiniature(r){return (r.id!==PASSWORD_LOCK_ID||r.data.owner===localLockIdentity?.id)&&!(miniatureLockBindings.get(r.key)||[]).some(lock=>lock.data.owner!==localLockIdentity?.id);}
function miniatureRemove(r,erase=true,force=false){
    if(!force&&!canEditMiniature(r))return false;
    const model=miniatureModels.get(r.key);if(model){disposeModModel(model);miniatureModels.delete(r.key);}
    const cells=[r.cell,...r.parts];if(r.data.extended)cells.push(offsetMicroCell(r.cell,...r.data.dir));
    for(const c of cells){miniatureOwners.delete(detailKey(c));if(erase)miniatureWrite(c,0);}
    miniatureRecords.delete(r.key);return true;
}
function clearMiniatureParent(x,y,z){
    for(const r of [...miniatureRecords.values()])if(r.dimension===currentDimension&&[r.cell,...r.parts].some(c=>c.x===x&&c.y===y&&c.z===z))miniatureRemove(r,true,true);
}
function placeMiniatureDevice(hit,item){
    const id=item===WATER_BUCKET_ID?24:item===LAVA_BUCKET_ID?LAVA_ID:item;
    if(!miniatureFunctional(id))return null;
    if(id===PASSWORD_LOCK_ID&&!localLockIdentity){showToast('Waiting for player identity.');return false;}
    if(!hasInventoryItem(item)||!hit?.norm?.lengthSq()||currentDimension==='nether'&&id===24)return false;
    const cell=offsetMicroCell(hit,hit.norm.x,hit.norm.y,hit.norm.z),p=miniatureCenter(cell);
    let yaw=Math.round(Math.atan2(camera.position.x-p.x,camera.position.z-p.z)/(Math.PI/2))*Math.PI/2;
    if(id===LASER_BLOCK_ID){if(hit.norm.y||!isSolidType(getMicroType(hit)))return false;yaw=Math.atan2(hit.norm.x,hit.norm.z);}
    const parts=kitchenParts(id).map(([x,y,z])=>offsetMicroCell(cell,Math.round(x*Math.cos(yaw)+z*Math.sin(yaw)),y,Math.round(-x*Math.sin(yaw)+z*Math.cos(yaw))));
    if([FRIDGE_ID,CHAIR_ID,88,112,SHOWER_ID,SHOWER_DOOR_ID].includes(id))parts.push(offsetMicroCell(cell,0,1,0));
    if(id===14)parts.push(offsetMicroCell(cell,1,0,0));
    if([cell,...parts].some(c=>![0,24,25,42,SNOW_LAYER_ID].includes(getMicroType(c))||miniatureRecord(c)||microCellTouchesPlayer(c)))return false;
    if(id===REDSTONE_DUST_ID&&!isSolidType(getMicroType(offsetMicroCell(cell,0,-1,0))))return false;
    if([cell,...parts].some(c=>!canEditPasswordCircuit(c.x,c.y,c.z)||getBlock(c.x,c.y,c.z)===PASSWORD_LOCK_ID))return false;
    if(!consumeInventoryItem(item))return false;
    miniatureWrite(cell,id);for(const c of parts)miniatureWrite(c,FURNITURE_PART_ID);
    const data={id,yaw,on:false,food:{},note:'',dir:[Math.round(Math.sin(yaw)),0,Math.round(Math.cos(yaw))],mode:'auto',amount:id===LAVA_ID?128:8};
    if(id===LASER_BLOCK_ID)data.on=true;
    if(id===PASSWORD_LOCK_ID)data.owner=localLockIdentity?.id;
    if(id===SECURITY_CAMERA_ID){data.on=true;data.pitch=-12;ensureSecurityCameraNumber(data);}
    const r=miniatureRegister(cell,id,data,parts);syncMiniatureModel(r);
    if(id===DRY_SPONGE_ID)for(let x=-3;x<=3;x++)for(let y=-3;y<=3;y++)for(let z=-3;z<=3;z++){
        const c=offsetMicroCell(cell,x,y,z);if(getMicroType(c)===24){const water=miniatureRecord(c);if(water)miniatureRemove(water);else miniatureWrite(c,0);}
    }
    if([WATER_BUCKET_ID,LAVA_BUCKET_ID].includes(item)&&!isCreativeMode())playerInventory[BUCKET_ID]=(playerInventory[BUCKET_ID]||0)+1;
    updateHotbarUI();updateInventoryCounts();playSound('place');updateMicroVoxelOverlay();return true;
}
function miniatureModel(r){
    if(HOME_ITEMS[r.id]||r.id===14)return createFurnitureModel(r.id,{...r.data,live:true});
    if(MACHINE_ITEMS[r.id])return buildCircuitModel(r.id,[[1,0,0],[-1,0,0],[0,0,1],[0,0,-1]],!!r.data.powered);
    const m=new THREE.Group(),box=(w,h,d,color,x,y,z)=>addModelBox(m,w,h,d,color,x,y,z);
    if(isPistonType(r.id)){
        const body=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),materials[r.id].clone());m.add(body);
        m.userData.rod=box(.22,.22,1,0xaab4bc,0,0,.5);m.userData.plate=box(.92,.92,.16,0xbe995f,0,0,.5);
        if(r.id===STICKY_PISTON_ID)addModelBox(m.userData.plate,.88,.88,.035,0x8bc969,0,0,.11);
    }else if(r.id===30||r.id===31){box(.45,.1,.45,0x626970,0,-.45,0);m.userData.handle=box(.12,.45,.12,0x9a774d,0,-.2,0);}
    else if(r.id===16){box(.12,.6,.12,0x94603c,0,-.2,0);const flame=box(.18,.18,.18,0xffc85c,0,.15,0);flame.material.emissive.setHex(0xff9f22);}
    else if(r.id===PRESSURE_PLATE_ID)box(.88,.1,.88,0xa99980,0,-.45,0);
    else if(r.id===28)box(.94,.1,.94,0xa52721,0,-.45,0);
    return m;
}
function syncMiniatureModel(r){
    if(r.dimension!==currentDimension||!miniatureCustom(r.id))return;
    let model=miniatureModels.get(r.key);
    if(!model){model=miniatureModel(r);model.position.set(r.x,r.y,r.z);model.scale.setScalar(microCellSize(r.cell));model.rotation.y=r.data.yaw||0;
        model.userData.miniatureKey=r.key;scene.add(model);miniatureModels.set(r.key,model);
        model.traverse(p=>{if(p.isLight)p.distance*=microCellSize(r.cell);});
    }
    return model;
}
function miniatureBoundsHit(r,min,max){
    if(!miniatureCustom(r.id))return null;
    const m=syncMiniatureModel(r);if(!m)return false;m.updateMatrixWorld(true);
    const volume=new THREE.Box3(new THREE.Vector3(...min),new THREE.Vector3(...max)),box=new THREE.Box3();let hit=false;
    m.traverseVisible(part=>{
        if(hit||!part.isMesh||part.geometry.type!=='BoxGeometry'||part.material.depthWrite===false||part.name==='bowlWater')return;
        part.geometry.computeBoundingBox();box.copy(part.geometry.boundingBox).applyMatrix4(part.matrixWorld);if(box.intersectsBox(volume))hit=true;
    });return hit;
}
function miniaturePanel(r,title,build){
    furnitureFocus=r.key;document.getElementById('home-panel').hidden=false;document.getElementById('home-title').textContent=title;
    const content=document.getElementById('home-content');content.replaceChildren();if(controls.isLocked)controls.unlock();blocker.style.display='none';
    const button=(text,run)=>{const b=document.createElement('button');b.textContent=text;b.onclick=run;content.append(b);return b;};build(content,button);
}
function openMiniaturePiston(r){
    if(!canEditMiniature(r)){showToast('Only the lock owner can change this circuit.');return;}
    miniaturePanel(r,getBlockName(r.id),(content)=>{
        const select=document.createElement('select');select.setAttribute('aria-label','Piston mode');
        for(const mode of PISTON_MODES)select.add(new Option(mode[0].toUpperCase()+mode.slice(1),mode));
        select.value=r.data.mode;select.onchange=()=>r.data.mode=select.value;content.append(select);
    });
}
function openMiniatureLock(r){
    miniaturePanel(r,'Password Lock',(content,button)=>{
        const owner=r.data.owner===localLockIdentity?.id,input=document.createElement('input');input.type='password';input.maxLength=64;input.setAttribute('aria-label','Password');content.append(input);
        const action=button(owner&&!r.data.hash?'Set Password':'Unlock',async()=>{
            if(!input.value)return;action.disabled=true;
            try{const hash=await lockDigest(r.key+input.value);
                if(owner&&!r.data.hash){r.data.hash=hash;showToast('Password saved.');}
                else if(hash===r.data.hash){r.data.remaining=DOOR_OPEN_HOLD;showToast('Unlocked.');}
                else showToast('Incorrect password.');
            }finally{input.value='';action.disabled=false;}
        });
    });
}
function useMiniatureRecord(r,e){
    if(e.shiftKey)return false;
    if(r.id===30||r.id===31){r.id=r.id===30?31:30;r.data.id=r.id;miniatureWrite(r.cell,r.id);playSound('click');return true;}
    if(r.id===BUTTON_ID){r.data.remaining=1;playSound('click');return true;}
    if(r.id===PASSWORD_LOCK_ID){openMiniatureLock(r);return true;}
    if(isPistonType(r.id)&&currentBlock===34){openMiniaturePiston(r);return true;}
    if(r.id===12){openWorkbench({...r,microCell:r.cell});return true;}
    if(r.id===13){openFurnacePanel(r.cell);return true;}
    if(r.id===14){handleBedRightClick(r);return true;}
    if(HOME_ITEMS[r.id]&&!isToolItem(currentBlock)&&(!HOME_ITEMS[currentBlock]||[SHOWER_ID,SHOWER_DOOR_ID,86,85,105,106,LASER_BLOCK_ID].includes(r.id))){
        if(r.id===SHOWER_ID){r.data.on=!r.data.on;playSound('click');}
        else if([CHAIR_ID,83,126,XL_SOFA_ID].includes(r.id))sitInChair(r);
        else if([KEYBOARD_ID,MOUSE_ID].includes(r.id)){const computer=nearbyHome([COMPUTER_ID,94,96],r,4)[0];if(computer)openFurniturePanel(computer);}
        else openFurniturePanel(r);
        return true;
    }
    return false;
}
function handleMiniatureClick(e){
    if(!isTinyMode()||![0,2].includes(e.button))return false;
    if([SHRINK_POTION_ID,GROW_POTION_ID,...Object.keys(CAR_ITEMS).map(Number),TV_REMOTE_ID,SURVEILLANCE_TABLET_ID,ENDER_EGG_ID].includes(currentBlock)||currentBlock>=67&&currentBlock<=71||e.button===0&&KITCHEN_FOOD[currentBlock])return false;
    if(e.button===2&&[35,BOW_ID,CROSSBOW_ID,TRIDENT_ID].includes(currentBlock)){shootRangedWeapon(currentBlock);return true;}
    cancelMining();const direction=camera.getWorldDirection(new THREE.Vector3()),hit=findMicroBlockHit(camera.position,direction);
    if(!hit)return true;
    const r=miniatureRecord(hit);
    if(e.button===2&&r?.id===119&&KITCHEN_FOOD[currentBlock]){
        if(!r.data.foodItem&&consumeInventoryItem(currentBlock)){r.data.foodItem=currentBlock;updateInventoryCounts();}return true;
    }
    if(e.button===0){if(r){if(miniatureRemove(r)){playMineSound(r.id);updateMicroVoxelOverlay();}else showToast('Only the owner can remove this lock.');}else mineMicroBlock(hit);return true;}
    if(currentBlock===LIGHTER_ID){if(r&&[TNT_ID,NUKE_ID].includes(r.id))primeMiniatureTNT(r);return true;}
    if(r&&useMiniatureRecord(r,e))return true;
    if(!toggleMicroDoor(hit))placeMicroBlock(hit,currentBlock);return true;
}
function miniatureNeighbor(r,dx,dy,dz){return miniatureRecord(offsetMicroCell(r.cell,dx,dy,dz));}
function miniatureGridDistance(a,b){return miniatureCenter(a.cell).distanceTo(miniatureCenter(b.cell))/microCellSize(a.cell);}
function updateMiniaturePower(records){
    const wires=records.filter(r=>[28,REDSTONE_DUST_ID].includes(r.id)),sources=records.filter(r=>r.id===31||[BUTTON_ID,PASSWORD_LOCK_ID].includes(r.id)&&r.data.remaining>0);
    miniatureLockBindings.clear();const visited=new Set(),locks=records.filter(r=>r.id===PASSWORD_LOCK_ID);
    for(const wire of wires){
        if(visited.has(wire.key))continue;
        const component=[wire];visited.add(wire.key);
        for(let i=0;i<component.length;i++)for(const d of HEAT_OFFSETS){const next=miniatureNeighbor(component[i],...d);if(next&&wires.includes(next)&&!visited.has(next.key)){visited.add(next.key);component.push(next);}}
        const attached=locks.filter(lock=>component.some(w=>lock.cell.level===w.cell.level&&miniatureGridDistance(lock,w)<=1.01));
        if(attached.length)for(const w of component)miniatureLockBindings.set(w.key,attached);
    }
    const unlocked=wire=>(miniatureLockBindings.get(wire.key)||[]).every(lock=>lock.data.remaining>0);
    const powered=new Set();
    for(const wire of wires)if(unlocked(wire)&&sources.some(s=>s.cell.level===wire.cell.level&&miniatureGridDistance(s,wire)<= (s.id===31?5:1.01)))powered.add(wire.key);
    const queue=wires.filter(w=>powered.has(w.key));
    for(let i=0;i<queue.length;i++)for(const d of HEAT_OFFSETS){
        const next=miniatureNeighbor(queue[i],...d);if(next&&wires.includes(next)&&unlocked(next)&&!powered.has(next.key)){powered.add(next.key);queue.push(next);}
    }
    const loads=new Map();
    for(const r of records){
        r.data.powered=powered.has(r.key)||(!isPistonType(r.id)&&sources.some(s=>s!==r&&s.cell.level===r.cell.level&&miniatureGridDistance(s,r)<=1.01));
        for(const wire of wires){
            if(wire.cell.level!==r.cell.level)continue;
            const range=isPistonType(r.id)&&wire.id===28?5:1.01;
            if(miniatureGridDistance(wire,r)>range)continue;
            if(isPistonType(r.id)&&miniatureLockBindings.has(wire.key)){
                miniatureLockBindings.set(r.key,[...(miniatureLockBindings.get(r.key)||[]),...miniatureLockBindings.get(wire.key)]);
                if(!unlocked(wire)){r.data.powered=false;break;}
            }
            if(!powered.has(wire.key))continue;
            if(isPistonType(r.id)&&(loads.get(wire.key)||0)>=8)continue;
            r.data.powered=true;if(isPistonType(r.id))loads.set(wire.key,(loads.get(wire.key)||0)+1);break;
        }
        if(r.data.redstone&&HOME_POWER_ITEMS.includes(r.id))r.data.on=r.data.powered;
    }
}
function moveMiniaturePiston(r,extend){
    const d=r.data.dir,front=offsetMicroCell(r.cell,...d),id=getMicroType(front);
    if(extend){
        const charge=miniatureRecord(front);
        if(charge?.id===TNT_ID){
            const stack=[charge];for(let y=1;y<16;y++){const next=miniatureRecord(offsetMicroCell(front,0,y,0));if(next?.id!==TNT_ID)break;stack.push(next);}
            stack.reverse().forEach((t,i)=>primeMiniatureTNT(t,d,{delay:.45+i*.85}));r.data.mode='cannon';return true;
        }
        const row=[];let c=front;
        while(getMicroType(c)&&row.length<=12){
            const type=getMicroType(c);if(!isMovableByPiston(type)||miniatureRecord(c))return false;
            row.push({from:c,to:offsetMicroCell(c,...d),type});c=offsetMicroCell(c,...d);
        }
        if(row.length>12||[front,...row.map(p=>p.to)].some(microCellTouchesPlayer))return false;
        for(let i=row.length-1;i>=0;i--){miniatureWrite(row[i].to,row[i].type);miniatureWrite(row[i].from,0);}
        miniatureWrite(front,PISTON_HEAD_ID);miniatureOwners.set(detailKey(front),r.key);r.data.pushed=row;r.data.extended=true;
    }else{
        const row=r.data.pushed||[];
        if(!row.length&&r.id===STICKY_PISTON_ID){const to=offsetMicroCell(front,...d),type=getMicroType(to);if(type&&isMovableByPiston(type)&&!miniatureRecord(to))row.push({from:front,to,type});}
        if(row.some(p=>microCellTouchesPlayer(p.from)))return false;
        const sources=new Set(row.map(p=>detailKey(p.to)));
        const intact=row.every(p=>getMicroType(p.to)===p.type&&(detailKey(p.from)===detailKey(front)||sources.has(detailKey(p.from))||!getMicroType(p.from)));
        if(getMicroType(front)===PISTON_HEAD_ID)miniatureWrite(front,0);miniatureOwners.delete(detailKey(front));
        if(intact)for(const p of row){miniatureWrite(p.from,p.type);miniatureWrite(p.to,0);}
        r.data.pushed=[];r.data.extended=false;
    }
    return true;
}
function primeMiniatureTNT(r,launch=null,options={}){
    if(miniatureShots.length>=64)return false;
    const s=microCellSize(r.cell),mesh=new THREE.Mesh(new THREE.BoxGeometry(s*.9,s*.9,s*.9),matTNT.clone());mesh.position.set(r.x,r.y,r.z);
    const nuclear=r.id===NUKE_ID;if(nuclear)mesh.position.y+=40*s;
    scene.add(mesh);miniatureShots.push({cell:r.cell,dimension:r.dimension,mesh,size:s,fuse:options.falling?null:nuclear||launch?8:4,delay:options.delay||0,velocity:new THREE.Vector3(...(launch||[0,0,0])).multiplyScalar(22*s).add(new THREE.Vector3(0,launch?9*s:0,0)),impact:!!launch||nuclear,nuclear});
    miniatureRemove(r);return true;
}
function explodeMiniature(shot){
    const base=microCellAt(...shot.mesh.position.toArray(),shot.cell.level),centers=[base],seen=new Set([detailKey(base)]);
    for(let i=0;i<centers.length&&centers.length<64;i++)for(const d of HEAT_OFFSETS){
        const c=offsetMicroCell(centers[i],...d),key=detailKey(c),r=miniatureRecord(c);
        if(!seen.has(key)&&r?.id===TNT_ID){seen.add(key);centers.push(c);miniatureRemove(r);}
    }
    const radius=shot.nuclear?10:Math.min(6,2.5+Math.log2(centers.length)*.65),removed=new Set();
    miniatureBulk=true;
    try{for(const c of centers)for(let x=-Math.ceil(radius);x<=radius;x++)for(let y=-Math.ceil(radius);y<=radius;y++)for(let z=-Math.ceil(radius);z<=radius;z++){
        if(x*x+y*y+z*z>radius*radius)continue;const at=offsetMicroCell(c,x,y,z),key=detailKey(at),type=getMicroType(at);
        if(!type||removed.has(key)||[OBSIDIAN_ID,BARRIER_ID,PASSWORD_LOCK_ID].includes(type))continue;removed.add(key);
        const r=miniatureRecord(at);if(r)miniatureRemove(r);else miniatureWrite(at,0);
    }}finally{miniatureBulk=false;if(shot.cell.level>1)rebuildFineIndex();}
    const start=explosionParticles.length;spawnExplosionParticles(...shot.mesh.position.toArray(),32);
    for(const p of explosionParticles.slice(start)){p.effectScale=shot.size;p.mesh.position.sub(shot.mesh.position).multiplyScalar(shot.size).add(shot.mesh.position);p.mesh.scale.multiplyScalar(shot.size);p.velocity?.multiplyScalar(shot.size);}
    if(camera.position.distanceTo(shot.mesh.position)<radius*shot.size+getPlayerRadius())takeDamage(4);
    for(const m of [...villagers,...animals,...zombies,...creepers,...endermen,...adventureMobs])if(m.mesh.position.distanceTo(shot.mesh.position)<radius*shot.size+.4)damageMob(m,4,'explosion');
    playSound('explosion');updateMicroVoxelOverlay();
}
function tickMiniatureShots(dt){
    for(let i=miniatureShots.length-1;i>=0;i--){
        const shot=miniatureShots[i];shot.mesh.visible=shot.dimension===currentDimension;if(!shot.mesh.visible)continue;
        if(shot.delay>0){shot.delay=Math.max(0,shot.delay-dt);continue;}
        if(shot.fuse!==null)shot.fuse-=dt;shot.velocity.y=Math.max(-40*shot.size,shot.velocity.y-18*shot.size*dt);
        const steps=Math.max(1,Math.ceil(shot.velocity.length()*dt/(shot.size*.2)));let impact=false;
        for(let j=0;j<steps&&!impact;j++){
            const before=shot.mesh.position.clone();shot.mesh.position.addScaledVector(shot.velocity,dt/steps);
            for(const x of [-.44,.44])for(const y of [-.44,.44])for(const z of [-.44,.44]){
                const p=shot.mesh.position.clone().add(new THREE.Vector3(x,y,z).multiplyScalar(shot.size)),c=microCellAt(...p.toArray(),shot.cell.level);
                if(isSolidType(getMicroType(c)))impact=true;
            }
            if(impact){shot.mesh.position.copy(before);shot.velocity.set(0,0,0);}
        }
        if(impact&&shot.fuse===null){
            const c=microCellAt(...shot.mesh.position.toArray(),shot.cell.level);if(!getMicroType(c)){miniatureWrite(c,TNT_ID);miniatureRegister(c,TNT_ID,{id:TNT_ID});disposeModModel(shot.mesh);miniatureShots.splice(i,1);}
        }else if(shot.fuse!==null&&shot.fuse<=0||impact&&shot.impact){explodeMiniature(shot);disposeModModel(shot.mesh);miniatureShots.splice(i,1);}
    }
}
function tickMiniatureLiquid(r){
    if(!miniatureRecords.has(r.key))return;
    const other=r.id===24?LAVA_ID:24;
    for(const d of HEAT_OFFSETS){const c=offsetMicroCell(r.cell,...d);if(getMicroType(c)===other){const n=miniatureRecord(c);if(n)miniatureRemove(n);miniatureWrite(c,OBSIDIAN_ID);return;}}
    const below=offsetMicroCell(r.cell,0,-1,0);
    if(!getMicroType(below)){
        const data={...r.data};miniatureRemove(r);miniatureWrite(below,r.id);miniatureRegister(below,r.id,data);return;
    }
    if(r.data.amount<=1)return;
    for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){
        const c=offsetMicroCell(r.cell,dx,0,dz);if(getMicroType(c))continue;
        const amount=Math.max(1,Math.floor(r.data.amount/2));r.data.amount-=amount;miniatureWrite(c,r.id);miniatureRegister(c,r.id,{id:r.id,amount});break;
    }
}
function updateMiniatureWorld(delta){
    if(!isGameStarted)return;
    miniatureTime+=delta;miniatureTick+=delta;
    const records=[...miniatureRecords.values()].filter(r=>r.dimension===currentDimension);
    for(const [key,m] of miniatureModels)if(miniatureRecords.get(key)?.dimension!==currentDimension){disposeModModel(m);miniatureModels.delete(key);}
    for(const r of records){
        if(Math.hypot(r.x-camera.position.x,r.y-camera.position.y,r.z-camera.position.z)>64)continue;
        const m=syncMiniatureModel(r);if(!m)continue;
        if(m.userData.rod){const target=r.data.extended?1:0;m.userData.extension=THREE.MathUtils.clamp((m.userData.extension||0)+(target?1:-1)*delta*6,0,1);
            const e=m.userData.extension;m.userData.rod.scale.z=Math.max(.01,e*.5);m.userData.rod.position.z=.42+e*.25;m.userData.plate.position.z=.42+e*.5;
        }
        if(m.userData.handle)m.userData.handle.rotation.z=r.id===31?-.6:.6;
        if([28,REDSTONE_DUST_ID].includes(r.id))m.traverse(part=>{if(part.isMesh)part.material.color.setHex(r.data.powered?0xff3c27:0x811c18);});
        if(r.id===SECURITY_CAMERA_ID)m.rotation.y=r.data.yaw||0;
        if(m.userData.door)m.userData.door.rotation.y=r.data.open?-Math.PI*.55:0;
        if(m.userData.cabinetDoors)m.userData.cabinetDoors.forEach((d,i)=>d.rotation.y=r.data.open?(i?1:-1)*Math.PI*.55:0);
        updateWaterDroplets(m,r.data,delta);if(m.userData.glassPanel)updateShowerGlass(m,r.data,delta);
        updateExtraFurniture(m,r.data,delta);
        if(m.userData.securityHead){m.userData.securityHead.rotation.y=cameraPanDegrees(r.data)*Math.PI/180;m.userData.securityHead.rotation.x=-(r.data.pitch??-12)*Math.PI/180;}
    }
    if(!controls.isLocked||isSleeping||miniatureTick<.1)return;
    const dt=Math.min(.25,miniatureTick);miniatureTick=0;updateMiniaturePower(records);tickMiniatureShots(dt);
    const liquids=records.filter(r=>[24,LAVA_ID].includes(r.id));
    for(let i=0;i<Math.min(64,liquids.length);i++)tickMiniatureLiquid(liquids[(miniatureLiquidCursor+i)%liquids.length]);
    miniatureLiquidCursor=liquids.length?(miniatureLiquidCursor+64)%liquids.length:0;
    for(const r of records){
        if(!miniatureRecords.has(r.key))continue;
        r.data.remaining=Math.max(0,(r.data.remaining||0)-dt);
        const m=miniatureModels.get(r.key);if(m?.userData.screen)paintDeviceScreen(m,r.data,miniatureTime);
        if(r.id===94&&r.data.tower)r.data.on=!!miniatureRecords.get(r.data.tower)?.data.on;
        if(isPistonType(r.id)){
            const front=offsetMicroCell(r.cell,...r.data.dir),mode=r.data.mode==='auto'?(getMicroType(front)===TNT_ID?'cannon':r.data.extended||getMicroType(front)?'door':'cycle'):r.data.mode;
            if(r.data.powered&&mode==='door')r.data.hold=DOOR_OPEN_HOLD;else r.data.hold=Math.max(0,(r.data.hold||0)-dt);
            const extend=mode==='door'?!r.data.powered&&!r.data.hold:mode==='cannon'?r.data.powered&&!r.data.lastPower:r.data.powered&&miniatureTime%1.2<.6;
            if(!!r.data.extended!==!!extend)moveMiniaturePiston(r,extend);r.data.lastPower=r.data.powered;
        }
        if(r.id===TNT_ID&&r.data.powered)primeMiniatureTNT(r);
        else if(r.id===TNT_ID&&!isSolidType(getMicroType(offsetMicroCell(r.cell,0,-1,0))))primeMiniatureTNT(r,null,{falling:true});
        if(r.id===PRESSURE_PLATE_ID&&r.data.powered&&jumpPadCooldown<=0){
            const s=microCellSize(r.cell),feet=camera.position.y-getPlayerHeight();
            if(Math.abs(camera.position.x-r.x)<.5*s+getPlayerRadius()&&Math.abs(camera.position.z-r.z)<.5*s+getPlayerRadius()&&Math.abs(feet-(r.y-.4*s))<.2*s){
                velocity.y=14*playerScale;velocity.addScaledVector(camera.getWorldDirection(new THREE.Vector3()).setY(0),18*playerScale);jumpPadCooldown=.8;
            }
        }
    }
}
function saveMiniatures(){return {records:[...miniatureRecords.values()].map(({cell,id,data,parts,dimension})=>({cell,id,data,parts,dimension})),shots:miniatureShots.map(s=>({cell:s.cell,dimension:s.dimension,at:s.mesh.position.toArray(),velocity:s.velocity.toArray(),fuse:s.fuse,delay:s.delay,impact:s.impact,nuclear:s.nuclear}))};}
function clearMiniatures(){for(const m of miniatureModels.values())disposeModModel(m);for(const s of miniatureShots)disposeModModel(s.mesh);miniatureShots.length=0;miniatureModels.clear();miniatureRecords.clear();miniatureOwners.clear();miniatureLockBindings.clear();miniatureTime=miniatureTick=miniatureLiquidCursor=0;}
function restoreMiniatures(saved={}){
    clearMiniatures();const dimension=currentDimension;
    const valid=c=>c&&[c.x,c.y,c.z,c.mx,c.my,c.mz,c.level].every(Number.isSafeInteger)&&c.level>=1&&1/microDivisions(c.level)>=MIN_PLAYER_SCALE*.99&&[c.mx,c.my,c.mz].every(n=>n>=0&&n<microDivisions(c.level));
    for(const r of (saved.records||[]).slice(0,20000))if(valid(r.cell)&&miniatureFunctional(r.id)&&['overworld','nether','end'].includes(r.dimension)){
        const data=r.data&&typeof r.data==='object'?{...r.data,id:r.id}:{id:r.id};
        data.yaw=Number.isFinite(data.yaw)?data.yaw:0;
        if(isPistonType(r.id)){
            if(!Array.isArray(data.dir)||data.dir.length!==3||!data.dir.every(Number.isSafeInteger)||data.dir.reduce((n,v)=>n+Math.abs(v),0)!==1)data.dir=[0,0,1];
            if(!PISTON_MODES.includes(data.mode))data.mode='auto';
            data.pushed=(Array.isArray(data.pushed)?data.pushed:[]).slice(0,12).filter(p=>valid(p.from)&&valid(p.to)&&materials[p.type]);
        }
        if([24,LAVA_ID].includes(r.id))data.amount=Math.max(1,Math.min(128,Number(data.amount)||1));
        currentDimension=r.dimension;miniatureRegister(r.cell,r.id,data,(Array.isArray(r.parts)?r.parts:[]).filter(valid).slice(0,8));
    }
    currentDimension=dimension;
    for(const s of (saved.shots||[]).slice(0,64))if(valid(s.cell)&&['overworld','nether','end'].includes(s.dimension)&&s.at?.length===3&&s.at.every(n=>Number.isFinite(n)&&Math.abs(n)<=100000)&&s.velocity?.length===3&&s.velocity.every(n=>Number.isFinite(n)&&Math.abs(n)<=80*microCellSize(s.cell))&&(s.fuse===null||Number.isFinite(s.fuse)&&s.fuse>=0&&s.fuse<=10)){
        const size=microCellSize(s.cell),mesh=new THREE.Mesh(new THREE.BoxGeometry(size*.9,size*.9,size*.9),matTNT.clone());mesh.position.fromArray(s.at);scene.add(mesh);
        miniatureShots.push({...s,size,mesh,delay:Math.max(0,Math.min(16,Number(s.delay)||0)),velocity:new THREE.Vector3(...s.velocity)});
    }
}
