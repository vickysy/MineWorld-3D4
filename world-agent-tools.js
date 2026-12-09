const ASSISTANT_BUILD_IDS=new Set([0,1,2,3,4,6,23,44,51,59,60,61,62,127,253,254]);
const assistantCopy=value=>JSON.parse(JSON.stringify(value));
const assistantSame=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

function assistantGuard(edit=false){
    if(!isGameStarted||worldLoading)throw Error('世界尚未准备好。');
    if(edit){
        if(!assistantState.observed)throw Error('先调用 observe_world 读取当前世界。');
        if(!isCreativeMode())throw Error('世界创造工具只在创造模式开放；不能跳过生存采集。');
        if(multiplayerRoom)throw Error('联机中的世界编辑尚未同步，暂时不能执行。');
        if(commandJob)throw Error('已有建造任务正在进行，请稍后重试。');
    }
}
function assistantSafeMaterial(id){return ASSISTANT_BUILD_IDS.has(id)||assistantBlocks.has(id);}
function assistantInventory(){
    const aliases={...COMMAND_ITEMS,'草块':1,'土块':2,'泥土':2,'石头':3,'木头':4,'冰':253,'史莱姆方块':254};
    return [...new Set(Object.values(getInventorySlotMapping()))].map(id=>{
        const el=document.querySelector('.catalog-item[data-item="'+id+'"]');
        return {id,name:getBlockName(id),aliases:Object.keys(aliases).filter(key=>aliases[key]===id),category:el?.parentElement.id.replace('tab-','')||'',blueprint_safe:assistantSafeMaterial(id)};
    });
}
function assistantObserve(){
    assistantGuard();assistantState.observed=true;
    const at=camera.position.toArray().map(v=>Math.round(v*100)/100),ground=[];
    for(let dx=-6;dx<=6;dx+=3)for(let dz=-6;dz<=6;dz+=3){
        const x=Math.round(at[0])+dx,z=Math.round(at[2])+dz;let y=Math.ceil(at[1])+8;
        for(;y>Math.floor(at[1])-24&&!isSolidType(getBlock(x,y,z));y--);
        ground.push([x,y,z,getBlock(x,y,z)]);
    }
    return {ok:true,dimension:currentDimension,mode:gameMode,multiplayer:!!multiplayerRoom,player:at,eye_height:getPlayerHeight(),scale:playerScale,hotbar:assistantCopy(hotbarItems),fov:camera.fov,sky:{...skyPreferences},weather:weatherOverride?.kind||'auto',nearby_ground:ground,source_access:assistantState.codeEnabled===true,recent_changes:assistantState.changes.slice(-8).map(c=>({id:c.id,label:c.label,undone:!!c.undone})),limits:{blueprint_cells_per_turn:8192,inspect_cells:4096,horizontal_radius:48,vertical_radius:64},capabilities:'World tools: custom cubes, blueprints, hotbar, sky, weather and FOV. New mechanics: use project source tools when source_access is true without asking for access again; every patch still needs approval and save/reload. No multiplayer world editing.'};
}
function assistantRegion(min,max,limit){
    let cells=1;
    for(let axis=0;axis<3;axis++){if(min[axis]>max[axis])throw Error('区域起点不能大于终点。');cells*=max[axis]-min[axis]+1;}
    if(cells>limit)throw Error('区域超出本次方块数量上限。');
    for(const at of [min,max])if(Math.abs(at[0]-camera.position.x)>48||Math.abs(at[2]-camera.position.z)>48||Math.abs(at[1]-camera.position.y)>64)throw Error('区域太远，请先走近再操作。');
    return cells;
}
function assistantInspect(args){
    assistantGuard();assistantRegion(args.min,args.max,4096);
    const counts={},runs=[];let total=0,runCount=0;
    const append=run=>{runCount++;if(runs.length<160)runs.push(run);};
    for(let x=args.min[0];x<=args.max[0];x++)for(let z=args.min[2];z<=args.max[2];z++){
        let start=args.min[1],last=getBlock(x,start,z);
        for(let y=start;y<=args.max[1];y++){
            const type=getBlock(x,y,z);counts[type]=(counts[type]||0)+1;total++;
            if(type!==last){append({x,z,from_y:start,to_y:y-1,id:last});start=y;last=type;}
        }
        append({x,z,from_y:start,to_y:args.max[1],id:last});
    }
    return {ok:true,min:args.min,max:args.max,cells:total,counts,runs,truncated:runCount>runs.length};
}
function assistantRecord(label,check,restore,extra={}){
    const change={id:crypto.randomUUID(),label,epoch:assistantState.epoch,dimension:currentDimension,check,restore,...extra};
    assistantState.changes.push(change);if(assistantState.changes.length>32)assistantState.changes.shift();return change;
}
function assistantStateChange(label,read,expected,restore){
    return assistantRecord(label,()=>{const actual=read();return {verified:assistantSame(actual,expected),expected,actual};},restore);
}
function assistantVerify(id){
    const c=assistantState.changes.find(c=>c.id===id);
    if(!c||c.epoch!==assistantState.epoch||c.dimension!==currentDimension)throw Error('这项修改不属于当前世界，不能核验。');
    const result=c.check();return {ok:result.verified,change_id:id,label:c.label,...result};
}
async function assistantUndo(signal){
    assistantGuard();
    const c=[...assistantState.changes].reverse().find(c=>!c.undone&&c.restore);
    if(!c)throw Error('没有可撤销的助手修改。');
    assistantGuard(!c.personal);
    if(!assistantVerify(c.id).verified)throw Error('修改后的位置已发生其他变化，为保护你的建造，没有撤销。');
    const result=await c.restore(signal);if(result.ok)c.undone=true;return result;
}
function assistantConfigure(args){
    const personal=Object.keys(args).every(key=>key==='fov');
    assistantGuard(!personal);
    if(!assistantState.observed)throw Error('先调用 observe_world 读取当前世界。');
    if(args.weather!==undefined&&(currentDimension!=='overworld'||selectedTerrain==='moon'))throw Error('雨雪设置只在主世界生效，这次没有修改任何设置。');
    const read=()=>({fov:camera.fov,sky:{...skyPreferences},weather:weatherOverride?.kind||'auto'}),before=read();
    if(args.fov!==undefined)setViewFov(args.fov);
    if(args.sunset_seconds!==undefined)setSkyPreference('sunsetSeconds',args.sunset_seconds);
    if(args.aurora_seconds!==undefined)setSkyPreference('auroraSeconds',args.aurora_seconds);
    if(args.aurora_enabled!==undefined)setSkyPreference('auroraEnabled',args.aurora_enabled);
    if(args.weather!==undefined)setWorldWeather(args.weather);
    const expected={fov:args.fov??before.fov,sky:{sunsetSeconds:args.sunset_seconds??before.sky.sunsetSeconds,auroraSeconds:args.aurora_seconds??before.sky.auroraSeconds,auroraEnabled:args.aurora_enabled??(args.aurora_seconds!==undefined?true:before.sky.auroraEnabled)},weather:args.weather??before.weather};
    // Compare values, not object key order, when checking model-requested settings.
    const sortedRead=()=>[camera.fov,skyPreferences.sunsetSeconds,skyPreferences.auroraSeconds,skyPreferences.auroraEnabled,weatherOverride?.kind||'auto'];
    const expectedValues=[expected.fov,expected.sky.sunsetSeconds,expected.sky.auroraSeconds,expected.sky.auroraEnabled,expected.weather];
    const c=assistantStateChange('调整世界设置',sortedRead,expectedValues,()=>{
        setViewFov(before.fov);if(!personal){restoreSkyPreferences(before.sky);setWorldWeather(before.weather);}
        const undo=assistantStateChange('撤销世界设置',sortedRead,[before.fov,before.sky.sunsetSeconds,before.sky.auroraSeconds,before.sky.auroraEnabled,before.weather],null);return {ok:true,change_id:undo.id};
    });
    c.personal=personal;return {ok:true,change_id:c.id,settings:read()};
}
function assistantHotbar(args,created=null){
    assistantGuard(true);
    if(args.item_id!==0&&!Object.values(getInventorySlotMapping()).includes(args.item_id))throw Error('不存在这个物品，请先查找物品。');
    const slot=args.slot-1,before=assistantCopy(hotbarItems[slot]),expected=args.item_id?{id:args.item_id,count:args.count}:null;
    assignHotbar(slot,args.item_id,args.count);const read=()=>assistantCopy(hotbarItems[slot]);
    const c=assistantStateChange(created?'创建方块 '+getBlockName(created):'更新第'+args.slot+'格',read,expected,()=>{
        assignHotbar(slot,before?.id||0,before?.count||64);
        if(created)applyAssistantCatalog(created,{hidden:true});
        const undo=assistantStateChange('撤销快捷栏修改',read,before,null);return {ok:true,change_id:undo.id};
    });
    if(created){const slotCheck=c.check;c.check=()=>{const r=slotCheck();r.verified=r.verified&&assistantBlocks.has(created)&&!!materials[created];return r;};}
    return {ok:true,change_id:c.id,slot:args.slot,item:expected};
}
function assistantCreate(args){
    assistantGuard(true);
    if(!/^[^<>\r\n]{1,24}$/.test(args.name))throw Error('方块名字不能包含标记或换行。');
    if(assistantInventory().some(i=>i.name.toLowerCase()===args.name.toLowerCase()))throw Error('已有同名物品，请使用已有物品或换名字。');
    const id=Array.from({length:ASSISTANT_CUSTOM_LIMIT},(_,i)=>i+ASSISTANT_CUSTOM_MIN).find(id=>!assistantBlocks.has(id)&&!materials[id]);
    if(!id||!registerAssistantBlock({id,name:args.name,color:args.color,style:args.style,accent:args.accent}))throw Error('自定义方块已达上限或未能创建。');
    return {...assistantHotbar({slot:args.slot,item_id:id,count:64},id),created:{...assistantBlocks.get(id),behavior:['grass','dirt'].includes(args.style)?'solid, mineable, placeable and plantable soil':'solid, mineable and placeable'}};
}
function assistantProtectedCell(x,y,z,type){
    const key=microParentKey(x,y,z),old=getBlock(x,y,z);
    if([microEdits,microPlacedBlocks,microPlacements,fineRoots].some(map=>map.has(key))||microMinedBlocks.has(key))return true;
    if(!lockedBlockWriteAllowed(x,y,z,type)||!assistantSafeMaterial(old)&&old!==42)return true;
    for(const [dx,dy,dz] of [[0,1,0],[0,-1,0],[1,0,0],[-1,0,0],[0,0,1],[0,0,-1]]){
        const n=getBlock(x+dx,y+dy,z+dz);
        if(HOME_ITEMS[n]||MACHINE_ITEMS[n]||[7,8,9,10,11,14,16,PISTON_ID,STICKY_PISTON_ID,PASSWORD_LOCK_ID,SNOW_LAYER_ID].includes(n))return true;
    }
    return false;
}
function assistantIntersectsPlayer(x,y,z,type){
    if(!isSolidType(type))return false;
    const r=.3*playerScale,feet=camera.position.y-getPlayerHeight();
    return x+.5>camera.position.x-r&&x-.5<camera.position.x+r&&z+.5>camera.position.z-r&&z-.5<camera.position.z+r&&y+.5>feet&&y-.5<feet+1.8*playerScale;
}
async function assistantWriteCells(cells,label,signal,undoable=true){
    const epoch=assistantState.epoch,dimension=currentDimension,dirty=new Set(),applied=[];let error=null;
    try{
        for(let index=0;index<cells.length;index++){
            const [x,y,z,before,after]=cells[index];
            if(signal.aborted||epoch!==assistantState.epoch||dimension!==currentDimension)throw Error('操作已停止或世界已切换。');
            assistantGuard(true);
            if(getBlock(x,y,z)!==before||assistantProtectedCell(x,y,z,after)||assistantIntersectsPlayer(x,y,z,after))throw Error('现场已变化或有受保护方块，已停止，未覆盖新变化。');
            if(setBlockNoRebuild(x,y,z,after,dirty)===false)throw Error('方块受到保护，未能完成。');
            applied.push(cells[index]);
            if(index%128===127){addDirtyChunksToQueue(dirty);dirty.clear();await new Promise(resolve=>setTimeout(resolve,8));}
        }
    }catch(e){error=e.message;}finally{if(epoch===assistantState.epoch&&dimension===currentDimension)addDirtyChunksToQueue(dirty);}
    if(epoch!==assistantState.epoch||dimension!==currentDimension)return {ok:false,error:'世界已切换，未在新世界记录旧操作。'};
    if(!applied.length)return {ok:!error,changed:0,...(error?{error}:{})};
    const check=()=>{
        const mismatches=[];let count=0;
        for(const [x,y,z,,expected] of applied){const actual=getBlock(x,y,z);if(actual!==expected){count++;if(mismatches.length<12)mismatches.push({at:[x,y,z],expected,actual});}}
        return {verified:count===0,checked:applied.length,mismatch_count:count,mismatches};
    };
    const c=assistantRecord(label,check,undoable?s=>assistantWriteCells(applied.map(([x,y,z,b,a])=>[x,y,z,a,b]),'撤销 '+label,s,false):null);
    return {ok:!error,change_id:c.id,changed:applied.length,...(error?{error,partial:true}:{})};
}
async function assistantBuild(args,signal){
    assistantGuard(true);let visits=0;const map=new Map();
    for(const box of args.boxes){
        if(!assistantSafeMaterial(box.item_id))throw Error('蓝图只能使用普通建筑材料；请通过 find_items 查看 blueprint_safe。装置不能当作普通方块写入。');
        visits+=assistantRegion(box.min,box.max,8192);if(visits+assistantState.turnCells>8192)throw Error('本轮建造超过8192格，请缩小设计。');
        for(let x=box.min[0];x<=box.max[0];x++)for(let y=box.min[1];y<=box.max[1];y++)for(let z=box.min[2];z<=box.max[2];z++)map.set([x,y,z].join(','),[x,y,z,box.item_id]);
    }
    const cells=[];let replacing=0;
    for(const [x,y,z,after] of map.values()){
        const before=getBlock(x,y,z);if(before===after)continue;
        if(assistantProtectedCell(x,y,z,after))throw Error('设计涉及装置、微型方块或保护区域，请换一个空地。');
        if(assistantIntersectsPlayer(x,y,z,after))throw Error('设计会把玩家困在方块里，请将建筑移到旁边。');
        if(before!==0&&before!==42)replacing++;cells.push([x,y,z,before,after]);
    }
    if(!cells.length)return {ok:true,changed:0,unchanged:true};
    const signature=JSON.stringify(cells);
    if(assistantState.denied.has(signature))return {ok:false,denied:true,error:'用户已经拒绝这项替换。'};
    if(replacing&&!await assistantApproval('“'+args.name+'”会替换或移除 '+replacing+' 个已有方块。是否允许这一次操作？',signal)){
        assistantState.denied.add(signature);return {ok:false,denied:true,error:'用户未允许替换，世界没有改变。'};
    }
    assistantState.turnCells+=visits;assistantStatus('正在建造 '+args.name+'…');return assistantWriteCells(cells,args.name,signal);
}
async function assistantRunTool(call,signal){
    if(assistantState.ledger.has(call.id))return assistantState.ledger.get(call.id);
    let result;
    try{
        if(signal.aborted)throw Error('用户已停止。');
        const args=WorldAgentProtocol.validate(call.name,JSON.parse(call.arguments));assistantGuard();
        assistantStatus(call.name==='verify_changes'?'正在检查实际结果…':call.name==='build_blueprint'?'正在检查建造区域…':'正在查看和操作世界…');
        switch(call.name){
            case 'project_files':case 'read_code':case 'search_code':case 'propose_code_edit':case 'verify_code_edit':result=await assistantCodeTool(call,signal);break;
            case 'observe_world':result=assistantObserve();break;
            case 'find_items':{const q=args.query.toLowerCase().replace(/\s/g,'');const all=assistantInventory().filter(i=>[i.name,i.category,...i.aliases].some(s=>s.toLowerCase().replace(/\s/g,'').includes(q)));result={ok:true,items:all.slice(0,32),total:all.length};break;}
            case 'inspect_region':result=assistantInspect(args);break;
            case 'set_hotbar':result=assistantHotbar(args);break;
            case 'create_block':result=assistantCreate(args);break;
            case 'configure_world':result=assistantConfigure(args);break;
            case 'build_blueprint':result=await assistantBuild(args,signal);break;
            case 'verify_changes':result=assistantVerify(args.change_id);break;
            case 'undo_change':result=await assistantUndo(signal);break;
            default:throw Error('不支持这个工具。');
        }
    }catch(error){result={ok:false,error:error.message};}
    assistantRecordTool(call,result);
    assistantState.ledger.set(call.id,result);if(assistantState.ledger.size>128)assistantState.ledger.delete(assistantState.ledger.keys().next().value);return result;
}
