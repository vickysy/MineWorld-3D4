const ROOM_PROTOCOL='daniel-mc-room-18', ROOM_PREFIX='daniel-mc-room2-';
const ROOM_TIMEOUT_MS=30000, ROOM_MAX_SAVE=16*1024*1024, ROOM_PACKET_CELLS=128;
let multiplayerRoom=null, multiplayerMode='host', currentRoomCode='', remotePlayers={};

function setMultiplayerStatus(message) {
    document.getElementById('multiplayer-status').textContent=message;
}

function setRoomCode(code) {
    currentRoomCode=code||'';
    document.getElementById('room-code-display').value=currentRoomCode;
    updateRoomCodeFloat();
}

function updateRoomCodeFloat() {
    const el=document.getElementById('room-code-float');
    el.style.display=multiplayerRoom?.entered&&currentRoomCode?'block':'none';
    el.textContent=`Room Code: ${currentRoomCode}`;
}

function updateRoomButtons() {
    const r=multiplayerRoom,busy=r&&!['ready','playing'].includes(r.phase);
    document.getElementById('create-room-btn').disabled=!!busy;
    document.getElementById('join-room-btn').disabled=!!busy;
    const enter=document.getElementById('enter-room-btn');
    enter.style.display=r&&['ready','playing'].includes(r.phase)?'block':'none';
    enter.disabled=!r||!['ready','playing'].includes(r.phase);
    document.getElementById('leave-room-btn').hidden=!r;
    document.getElementById('pause-room-btn').hidden=!r;
    document.getElementById('copy-room-btn').disabled=!currentRoomCode;
}

function setMultiplayerMode(mode) {
    multiplayerMode=mode==='guest'?'guest':'host';
    for(const name of ['host','guest']) {
        document.getElementById(name+'-panel').style.display=multiplayerMode===name?'block':'none';
        const button=document.getElementById(name+'-mode-btn');
        button.style.background=multiplayerMode===name?'#356b46':'#333';
        button.setAttribute('aria-pressed',String(multiplayerMode===name));
    }
    if(!multiplayerRoom)setMultiplayerStatus(mode==='guest'?'Enter a room code.':'No room created.');
    updateRoomButtons();
}

function showMultiplayerMenu() {
    clearTimeout(toastTimeout);document.getElementById('toast-msg').style.display='none';
    document.getElementById('multiplayer-menu').style.display='block';
    document.getElementById('start-menu').style.display='none';
    document.getElementById('pause-menu').style.display='none';
    blocker.style.display='flex';
    if(controls.isLocked)controls.unlock();
    setMultiplayerMode(multiplayerRoom?.role||multiplayerMode);
}

function hideMultiplayerMenu() {
    if(multiplayerRoom&&!['ready','playing'].includes(multiplayerRoom.phase))leaveMultiplayerRoom();
    document.getElementById('multiplayer-menu').style.display='none';
    document.getElementById(isGameStarted?'pause-menu':'start-menu').style.display='block';
}

async function copyRoomCode() {
    if(!currentRoomCode){setMultiplayerStatus('Create a room first.');return;}
    try {
        if(!navigator.clipboard?.writeText)throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(currentRoomCode);setMultiplayerStatus('Room code copied.');
    } catch {
        const input=document.getElementById('room-code-display');input.focus();input.select();
        let copied=false;try{copied=document.execCommand('copy');}catch{}
        setMultiplayerStatus(copied?'Room code copied.':'Copy was blocked. Select the room code and copy it.');
    }
}

function leaveMultiplayerRoom(message='Left room.') {
    closeChestTransfer();
    const r=multiplayerRoom;
    r?.voice?.dispose();
    multiplayerRoom=null;
    if(r){for(const timer of r.timers)clearTimeout(timer);r.peer?.destroy();}
    for(const p of Object.values(remotePlayers))disposeModModel(p);remotePlayers={};
    setRoomCode('');setMultiplayerStatus(message);updateRoomButtons();
}

function roomTimer(r,fn,ms=ROOM_TIMEOUT_MS) {
    const timer=setTimeout(()=>{r.timers.delete(timer);if(multiplayerRoom===r)fn();},ms);
    r.timers.add(timer);return timer;
}

function roomFailure(r,message) {
    if(multiplayerRoom!==r)return;
    leaveMultiplayerRoom(message);showToast(message);
}

function roomErrorMessage(error) {
    if(error.type==='peer-unavailable')return 'Room not found. Check the code and keep the host page open.';
    if(error.type==='browser-incompatible')return 'This browser does not support WebRTC multiplayer.';
    if(error.type==='unavailable-id')return 'Room code is busy. Click Create Room again.';
    return 'Connection failed. Check your network, then try again.';
}

function newRoomSession(role,code) {
    leaveMultiplayerRoom('Connecting...');
    if(typeof Peer!=='function'||typeof RTCPeerConnection!=='function') {
        setMultiplayerStatus('Multiplayer is unavailable in this browser.');return null;
    }
    const r={role,code,phase:'connecting',entered:false,worldReady:false,peer:null,connections:new Map(),
        timers:new Set(),dirty:new Map(),positions:new Map(),skins:new Map(),applying:false,seq:0,nextTick:0,transfer:null};
    r.voice=new RoomVoice(r);
    multiplayerRoom=r;updateRoomButtons();
    r.deadline=roomTimer(r,()=>roomFailure(r,'Connection timed out. Check your network and try again.'));
    return r;
}

function connectRoomPeer(r,id,onOpen) {
    try {
        // The signaling service registers room IDs; WebRTC carries game data, using the library's TURN fallback.
        r.peer=new Peer(id,{secure:true,debug:0});
        r.peer.on('open',()=>{if(multiplayerRoom===r)onOpen();});
        r.peer.on('error',error=>{
            if(r.role==='host'&&r.worldReady&&error.type==='peer-unavailable')return;
            roomFailure(r,roomErrorMessage(error));
        });
        r.peer.on('disconnected',()=>{
            if(multiplayerRoom!==r)return;
            if(r.worldReady&&Array.from(r.connections.values()).some(e=>e.conn.open)) {
                setMultiplayerStatus('Room directory disconnected. Current players are still connected.');
                roomTimer(r,()=>{if(!r.peer.destroyed&&r.peer.disconnected)r.peer.reconnect();},2000);
            } else roomFailure(r,'Room service disconnected. Please create or join again.');
        });
    } catch(error){roomFailure(r,roomErrorMessage(error));}
}

function createRoom() {
    if(multiplayerRoom?.role==='host'&&['ready','playing'].includes(multiplayerRoom.phase)) {
        setMultiplayerMode('host');setMultiplayerStatus('Room ready.');return;
    }
    if(multiplayerRoom&& !['ready','playing'].includes(multiplayerRoom.phase))return;
    setMultiplayerMode('host');
    const code=Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>String(n%1000).padStart(3,'0')).join('');
    const r=newRoomSession('host',code);if(!r)return;
    setMultiplayerStatus('Creating room...');
    connectRoomPeer(r,ROOM_PREFIX+code,()=>{
        clearTimeout(r.deadline);r.phase=r.entered?'playing':'ready';
        setRoomCode(code.match(/.{4}/g).join('-'));setMultiplayerStatus('Room ready.');updateRoomButtons();
    });
    r.peer?.on('connection',conn=>{
        if(multiplayerRoom!==r||conn.metadata?.protocol!==ROOM_PROTOCOL||r.connections.has(conn.peer)||r.connections.size>=7){conn.close();return;}
        const entry=attachRoomConnection(r,conn);
        conn.on('open',()=>{
            if(multiplayerRoom!==r)return;
            if(r.worldReady)sendRoomSnapshot(r,entry);
            else sendRoomPacket(conn,{type:'waiting'});
        });
    });
}

function joinRoom() {
    const raw=document.getElementById('room-code-input').value.trim(),code=raw.replace(/[\s.-]/g,'');
    if(!/^\d{12}$/.test(code)){setMultiplayerStatus('Enter the 12-digit room code from the host.');return;}
    if(multiplayerRoom?.role==='host'&&code===multiplayerRoom.code){setMultiplayerStatus('This is your room. Click Enter Room.');return;}
    if(multiplayerRoom&&!['ready','playing'].includes(multiplayerRoom.phase))return;
    setMultiplayerMode('guest');const r=newRoomSession('guest',code);if(!r)return;
    setMultiplayerStatus('Joining room...');
    connectRoomPeer(r,undefined,()=>{
        if(r.connections.size)return;
        const conn=r.peer.connect(ROOM_PREFIX+code,{serialization:'json',reliable:true,metadata:{protocol:ROOM_PROTOCOL}});
        attachRoomConnection(r,conn);
    });
}

function enterCreatedRoom() {
    const r=multiplayerRoom;
    if(!r||!['ready','playing'].includes(r.phase)){setMultiplayerStatus('Wait for the room connection to finish.');return;}
    window.startNewGame(false);r.entered=r.worldReady=true;r.phase='playing';
    document.getElementById('multiplayer-menu').style.display='none';
    updateRoomCodeFloat();updateRoomButtons();r.voice.render();
    if(r.role==='host')for(const entry of r.connections.values())if(entry.conn.open&&!entry.sending&&!entry.ready)sendRoomSnapshot(r,entry);
}

function sendRoomPacket(conn,packet) {
    if(!conn.open)return false;
    try{conn.send(packet);return true;}catch{return false;}
}

function attachRoomConnection(r,conn) {
    const entry={conn,ready:false,sending:false,pending:[],rateStart:0,rate:0};r.connections.set(conn.peer,entry);
    conn.on('open',async()=>{
        if(r.role!=='guest')return;
        const identity=await lockIdentityReady;
        if(identity&&multiplayerRoom===r)sendRoomPacket(conn,{type:'lock-auth',token:identity.token});
    });
    conn.on('data',packet=>{
        if(multiplayerRoom!==r||r.connections.get(conn.peer)!==entry||!packet||typeof packet!=='object')return;
        if(packet.type==='voice'){
            if(r.worldReady&&(r.role==='guest'||entry.ready))r.voice.receive(entry,packet);
            return;
        }
        try {
            if(r.role==='host')receiveRoomGuest(r,entry,packet);
            else receiveRoomHost(r,entry,packet);
        } catch {if(r.role==='guest')roomFailure(r,'World sync failed. Please rejoin the room.');else conn.close();}
    });
    conn.on('error',error=>{console.warn('Room data connection error:',error);if(r.role==='guest')roomFailure(r,'Could not connect to the host. Check the code and your network.');else conn.close();});
    conn.on('close',()=>{
        if(multiplayerRoom!==r)return;
        if(r.connections.get(conn.peer)!==entry)return;
        r.connections.delete(conn.peer);
        if(r.role==='host'&&entry.voiceId)r.voice.publish();
        r.positions.delete(conn.peer);r.skins.delete(conn.peer);r.skinTransfers?.delete(conn.peer);
        disposeModModel(remotePlayers[conn.peer]);delete remotePlayers[conn.peer];
        if(r.role==='guest')roomFailure(r,'Host disconnected. Your current world is still available in single player.');
        else {for(const e of r.connections.values())if(e.ready)sendRoomPacket(e.conn,{type:'leave',id:conn.peer});showToast('A player left.');}
    });
    return entry;
}

function sendRoomSnapshot(r,entry) {
    if(entry.sending||!entry.conn.open)return;
    const text=JSON.stringify(getWorldSaveData(),(key,value)=>key==='lockSecrets'?undefined:value);
    if(text.length>ROOM_MAX_SAVE){sendRoomPacket(entry.conn,{type:'error',message:'This world is too large to transfer. Try a smaller world.'});return;}
    entry.sending=true;entry.pending=[];const size=8000,parts=Math.ceil(text.length/size);
    sendRoomPacket(entry.conn,{type:'world-begin',version:ROOM_PROTOCOL,parts,length:text.length,seq:r.seq});
    let index=0;
    const pump=()=>{
        if(multiplayerRoom!==r||!entry.conn.open)return;
        if(entry.conn.bufferSize>4||entry.conn.dataChannel?.bufferedAmount>256000){roomTimer(r,pump,30);return;}
        for(let count=0;count<4&&index<parts;count++,index++)sendRoomPacket(entry.conn,{type:'world-chunk',index,text:text.slice(index*size,(index+1)*size)});
        if(index<parts)roomTimer(r,pump,16);
        else sendRoomPacket(entry.conn,{type:'world-end'});
    };pump();
}

function validateRoomPosition(p) {
    return ['x','y','z','ry'].every(k=>Number.isFinite(p[k])&&Math.abs(p[k])<=1000000)&&
        Number.isFinite(p.scale)&&p.scale>=MIN_PLAYER_SCALE&&p.scale<=MAX_PLAYER_SCALE&&['overworld','nether','end'].includes(p.dimension);
}

function displayRoomPlayer(id,p) {
    if(id===multiplayerRoom?.peer.id||!validateRoomPosition(p))return;
    const model=remotePlayers[id]||(remotePlayers[id]=createRemotePlayer());
    const skin=multiplayerRoom?.skins?.get(id);
    if(skin&&model.userData.skinPixels!==skin){applyAvatarSkin(model,decodeSkinPixels(skin));model.userData.skinPixels=skin;}
    const target=new THREE.Vector3(p.x,p.y-0.75*p.scale,p.z),last=model.userData.pose;
    if(!last||last.dimension!==p.dimension||model.position.distanceToSquared(target)>64*p.scale*p.scale){
        model.position.copy(target);model.rotation.y=p.ry;
    }
    model.visible=p.dimension===currentDimension;model.scale.setScalar(p.scale);
    model.userData.pose={from:model.position.clone(),target,yaw:model.rotation.y,turn:Math.atan2(Math.sin(p.ry-model.rotation.y),Math.cos(p.ry-model.rotation.y)),start:performance.now(),dimension:p.dimension};
    updateRemoteAppearance(model,p);
}

function poseQueueFree(c){return !(c.bufferSize>2||c.dataChannel?.bufferedAmount>64000);}
function interpolateRoomPlayers(now){
    for(const model of Object.values(remotePlayers)){
        const p=model.userData.pose;if(!p||p.done)continue;
        const t=Math.min(1,Math.max(0,(now-p.start)/100));
        model.position.lerpVectors(p.from,p.target,t);model.rotation.y=p.yaw+p.turn*t;p.done=t===1;
    }
}

function roomCellValid(cell) {
    return Array.isArray(cell)&&cell.length===4&&cell.every(Number.isSafeInteger)&&cell.slice(0,3).every(n=>Math.abs(n)<=100000)&&cell[3]>=0&&(cell[3]<=153||cell[3]===END_PORTAL_ID||!!HOME_ITEMS[cell[3]]||!!NATURE_ITEMS[cell[3]]||!!HIDDEN_BLOCKS[cell[3]]);
}

function applyRoomCells(r,cells,actor=null) {
    if(!Array.isArray(cells)||cells.length>ROOM_PACKET_CELLS)throw new Error('Invalid edit batch');
    const dirty=new Set(),editing=commandEditing,previousActor=lockEditActor;r.applying=true;commandEditing=true;lockEditActor=actor;
    try {
        for(const change of cells) {
            if(!roomCellValid(change.cell))throw new Error('Invalid cell');
            const [x,y,z,id]=change.cell,key=`${currentDimension}|${x},${y},${z}`;
            if(r.role==='host'&&(id===PASSWORD_LOCK_ID||getBlock(x,y,z)===PASSWORD_LOCK_ID||!canEditPasswordCircuit(x,y,z,actor,id)))continue;
            setBlockNoRebuild(x,y,z,id,dirty);
            applyMachineCellData(x,y,z,change.machine);
            if(id===LAVA_ID&&Number.isInteger(change.lava)&&change.lava>0&&change.lava<=8)lavaAmounts.set(`${x},${y},${z}`,change.lava);
            if(id===24&&Number.isInteger(change.water)&&change.water>0&&change.water<=8)waterAmounts.set(`${x},${y},${z}`,change.water);
            if(HOME_ITEMS[id]&&change.furniture&&typeof change.furniture==='object') {
                const data=JSON.parse(JSON.stringify(change.furniture),(key,value)=>['__proto__','constructor','prototype'].includes(key)?undefined:value);
                if(id===CHEST_ID&&r.role==='host'){data.chestSlots=chestSlots(furnitureData.get(key)||{});data.chestReceipts=furnitureData.get(key)?.chestReceipts||{};}
                data.id=id;furnitureData.set(key,data);
                const model=furnitureMeshes.get(key);if(model){disposeModModel(model);furnitureMeshes.delete(key);}
            }
        }
    } finally {r.applying=false;commandEditing=editing;lockEditActor=previousActor;addDirtyChunksToQueue(dirty);furnitureTick=1;refreshChestPanel();}
}

function receiveRoomGuest(r,entry,p) {
    if(p.type==='lock-auth'){authenticateLockGuest(r,entry,p).catch(()=>entry.conn.close());return;}
    if(p.type==='ready'&&entry.sending) {
        entry.ready=true;entry.sending=false;
        for(const patch of entry.pending)sendRoomPacket(entry.conn,patch);entry.pending=[];
        for(const [id,pos] of r.positions)sendRoomPacket(entry.conn,{type:'pos',id,...pos});
        sendLocalRoomSkin(r,entry);
        for(const [id,pixels] of r.skins)sendSkinPackets(entry.conn,id,pixels);
        r.voice.publish();
        showToast('A player joined.');return;
    }
    if(!entry.ready||!r.worldReady)return;
    if(p.type==='skin'){
        if(p.part===0){const now=performance.now();if(now-(entry.skinTime??-2000)<1000)return;entry.skinTime=now;}
        if(receiveRoomSkinPart(r,entry.conn.peer,p))for(const other of r.connections.values())if(other!==entry&&other.ready)sendSkinPackets(other.conn,entry.conn.peer,r.skins.get(entry.conn.peer));
        return;
    }
    if(p.type==='chest-request'){receiveChestRequest(r,entry,p);return;}
    if(p.type==='ecology-request'){
        const player=r.positions.get(entry.conn.peer),now=performance.now();
        if(p.dimension!==currentDimension||!validMachineCell(p.at)||!player||player.dimension!==currentDimension||
            Math.hypot(player.x-p.at[0],player.y-p.at[1],player.z-p.at[2])>7||now-(entry.ecologyTime??-1000)<250)return;
        entry.ecologyTime=now;
        if(p.action==='harvest'){
            const reward=harvestPlant(...p.at);
            if(reward)sendRoomPacket(entry.conn,{type:'ecology-reward',...reward});
        }else if(p.action==='trapdoor'&&canEditPasswordCircuit(...p.at,entry.owner))toggleTrapdoor(...p.at);
        return;
    }
    if(p.type==='lock-request'){receiveGuestLockAction(r,entry,p).catch(()=>sendRoomPacket(entry.conn,{type:'lock-reply',request:p.request,ok:false,message:'Lock request failed.'}));return;}
    if(p.type==='cannon-request') {
        const player=r.positions.get(entry.conn.peer),now=performance.now();
        if(p.dimension!==currentDimension||!validMachineCell(p.at)||!player||player.dimension!==currentDimension||
            Math.hypot(player.x-p.at[0],player.y-p.at[1],player.z-p.at[2])>9||!entry.owner||now-(entry.cannonTime||-1000)<500)return;
        entry.cannonTime=now;
        const ok=fireCannon(p.at,p.target,p.single!==false,entry.owner);
        sendRoomPacket(entry.conn,{type:'cannon-result',ok});return;
    }
    if(p.type==='launcher-request') {
        if(p.dimension!==currentDimension||!Array.isArray(p.at)||p.at.length!==3||!p.at.every(Number.isSafeInteger))return;
        const launcher=furnitureRecord(...p.at);
        if(launcher?.id===NUCLEAR_LAUNCHER_ID&&validLauncherTarget(launcher,p.target,p.port)&&!launchNuclearMissile(launcher,p.target,p.port,p.confirmed===true))
            sendRoomPacket(entry.conn,{type:'launcher-rejected'});
        return;
    }
    if(p.type==='thermal-request') {
        if(!validRoomThermal(p))return;
        if(p.action==='nuke'&&getBlock(...p.at)===NUKE_ID)igniteNuke(...p.at);
        else if(p.action==='ignite')igniteThermalTarget(...p.at,p.air);
        else if(p.action==='button')pressMachineButton(...p.at);
        return;
    }
    if(p.type==='pos'&&validateRoomPosition(p)) {
        const pos={type:'pos',id:entry.conn.peer,x:p.x,y:p.y,z:p.z,ry:p.ry,scale:p.scale,dimension:p.dimension,...remoteAppearance(p)};
        r.positions.set(entry.conn.peer,pos);displayRoomPlayer(entry.conn.peer,pos);
        for(const e of r.connections.values())if(e.ready&&e!==entry&&poseQueueFree(e.conn))sendRoomPacket(e.conn,pos);
    } else if(p.type==='edit'&&p.dimension===currentDimension) {
        const now=performance.now();if(now-entry.rateStart>1000){entry.rate=0;entry.rateStart=now;}
        entry.rate+=(p.cells?.length||0);if(entry.rate>4096){entry.conn.close();return;}
        if(JSON.stringify(p).length>60000)throw new Error('Edit too large');
        applyRoomCells(r,p.cells,entry.owner||'unverified');
        for(const change of p.cells)r.dirty.set(change.cell.slice(0,3).join(','),change.cell.slice(0,3));
    }
}

function receiveRoomHost(r,entry,p) {
    if(p.type==='skin'&&r.worldReady){receiveRoomSkinPart(r,p.id,p);return;}
    if(p.type==='chest-reply'&&r.worldReady){receiveChestReply(p);return;}
    if(p.type==='weather'&&r.worldReady&&Number.isFinite(p.time)&&p.time>=0){weatherClock=p.time;restoreWeatherOverride(p.override);return;}
    if(p.type==='lock-auth-ok'){r.lockAuthenticated=true;return;}
    if(p.type==='lock-reply'){receiveLockReply(p);return;}
    if(p.type==='error'){roomFailure(r,String(p.message).slice(0,200));return;}
    if(p.type==='waiting') {
        clearTimeout(r.deadline);r.deadline=roomTimer(r,()=>roomFailure(r,'The host has not entered the room. Please try again.'),60000);
        setMultiplayerStatus('Connected. Waiting for the host to enter the room.');return;
    }
    if(p.type==='world-begin') {
        if(r.worldReady||r.transfer||p.version!==ROOM_PROTOCOL||!Number.isSafeInteger(p.parts)||p.parts<1||p.parts>Math.ceil(ROOM_MAX_SAVE/8000)||!Number.isSafeInteger(p.length)||p.length<1||p.length>ROOM_MAX_SAVE||!Number.isSafeInteger(p.seq))throw new Error('Invalid snapshot');
        r.transfer={...p,chunks:[],received:0};r.phase='syncing';setMultiplayerStatus('Loading host world...');
    } else if(p.type==='world-chunk'&&r.transfer) {
        const t=r.transfer;
        if(typeof p.text!=='string'||p.text.length>8000||p.index!==t.chunks.length||t.chunks.length>=t.parts)throw new Error('Invalid world chunk');
        t.chunks.push(p.text);t.received+=p.text.length;if(t.received>t.length)throw new Error('World too large');
        clearTimeout(r.deadline);r.deadline=roomTimer(r,()=>roomFailure(r,'World transfer timed out. Please rejoin.'));
        setMultiplayerStatus(`Loading host world: ${Math.round(t.received/t.length*100)}%`);
    } else if(p.type==='world-end'&&r.transfer) {
        const t=r.transfer;if(t.chunks.length!==t.parts||t.received!==t.length)throw new Error('Incomplete world');
        const save=JSON.parse(t.chunks.join(''),(key,value)=>['__proto__','constructor','prototype'].includes(key)?undefined:value);
        if(!Number.isFinite(save.seed)||!Array.isArray(save.worldMap)||!save.camera||!['x','y','z'].every(k=>Number.isFinite(save.camera[k])))throw new Error('Invalid world');
        r.applying=true;r.seq=t.seq;r.transfer=null;
        const inventory=playerInventory,guestHotbar={items:hotbarItems,active:activeHotbarSlot},hostScale=Math.max(MIN_PLAYER_SCALE,Math.min(MAX_PLAYER_SCALE,Number(save.playerScale)||1));
        save.camera.y+=PLAYER_HEIGHT*(1-hostScale);
        save.playerInventory=inventory;save.hotbar=guestHotbar;save.playerScale=1;save.activeMech=null;save.creativeFlying=false;
        const file=new File([JSON.stringify(save)],'room.json',{type:'application/json'});
        window.loadSaveFile({target:{files:[file]}},error=>{
            if(multiplayerRoom!==r)return;
            r.applying=false;if(error){roomFailure(r,'Could not load this room.');return;}
            const origin=camera.position.clone();
            for(const [dx,dz] of [[2,0],[-2,0],[0,2],[0,-2]]){const p=origin.clone().add(new THREE.Vector3(dx,0,dz));if(!checkScaledCollision(p)){camera.position.copy(p);break;}}
            if(checkScaledCollision(camera.position)) {
                camera.position.y=getSurfaceHeight(Math.round(origin.x),Math.round(origin.z))+0.5+getPlayerHeight();
                for(let i=0;i<256&&checkScaledCollision(camera.position);i++)camera.position.y++;
            }
            clearTimeout(r.deadline);r.worldReady=true;r.phase='ready';
            setRoomCode(r.code.match(/.{4}/g).join('-'));sendRoomPacket(entry.conn,{type:'ready'});
            document.getElementById('pause-menu').style.display='none';document.getElementById('multiplayer-menu').style.display='block';
            setMultiplayerStatus('World ready.');updateRoomButtons();
        },()=>multiplayerRoom===r);
    } else if(p.type==='patch'&&r.worldReady) {
        if(p.seq<=r.seq)return;if(p.seq!==r.seq+1||p.dimension!==currentDimension)throw new Error('World revision mismatch');
        applyRoomCells(r,p.cells);r.seq=p.seq;
    } else if(['machines','machine-blast','password-locks'].includes(p.type)&&r.worldReady) {
        receiveMachinePacket(p);
    } else if(p.type==='ecology-reward'&&r.worldReady) {
        if((EDIBLE_GARDEN.has(p.id)||p.id===WHEAT||p.id===RICE)&&Number.isInteger(p.count)&&p.count>=1&&p.count<=3)grantHarvest(p);
    } else if(p.type==='cannon-result'&&r.worldReady) {
        showToast(p.ok?'Cannon fired.':'Cannon did not fire. Check ammunition and permissions.');
    } else if(p.type==='launcher-rejected'&&r.worldReady) {
        showToast('Host blocked the launch. Check buildings, confirm the target, and wait for the port to reload.');
    } else if(p.type==='launcher-shot'&&r.worldReady&&p.dimension===currentDimension) {
        if(nuclearMissiles.length<8&&Array.isArray(p.from)&&p.from.length===3&&p.from.every(n=>Number.isFinite(n)&&Math.abs(n)<=100001)&&validLauncherTarget({x:p.from[0],y:p.from[1],z:p.from[2]},p.target,p.port))createNuclearMissile(p.from,p.target,p.port,0,p.drop===true);
    } else if(p.type==='thermal'&&r.worldReady&&validRoomThermal(p)) {
        if(p.action==='nuke')beginNuclearBlast(...p.at,true);
        else if(p.action==='extinguish')burningBlocks.delete(p.at.join(','));
        else {
            if(p.fuel===FIRE_ID&&getBlock(...p.at)===0) {
                r.applying=true;try {setBlock(...p.at,FIRE_ID);} finally {r.applying=false;}
            }
            startBurning(...p.at,true);
        }
    } else if(p.type==='pos'&&typeof p.id==='string')displayRoomPlayer(p.id,p);
    else if(p.type==='leave'&&typeof p.id==='string'){r.skins.delete(p.id);disposeModModel(remotePlayers[p.id]);delete remotePlayers[p.id];}
}

function queueRoomBlockChange(x,y,z) {
    const r=multiplayerRoom;
    if(r?.worldReady&&!r.applying&&!thermalBulkWrite)r.dirty.set(`${x},${y},${z}`,[x,y,z]);
}

function updateMultiplayer(now=performance.now()) {
    const r=multiplayerRoom;if(!r?.worldReady||r.applying)return;
    retryChestTransfers(r);
    interpolateRoomPlayers(now);
    if(now<r.nextTick)return;r.nextTick=now+100;
    for(const entry of r.connections.values())if((entry.ready||r.role==='guest')&&poseQueueFree(entry.conn))sendLocalRoomSkin(r,entry);
    if(r.role==='host'&&now>=(r.nextWeather||0)){
        r.nextWeather=now+5000;for(const entry of r.connections.values())if(entry.ready)sendRoomPacket(entry.conn,{type:'weather',time:weatherClock,override:weatherOverride});
    }
    if(r.entered) {
        const pos={type:'pos',id:r.peer.id,x:camera.position.x,y:camera.position.y,z:camera.position.z,ry:camera.rotation.y,scale:playerScale,dimension:currentDimension,...localRoomAppearance()};
        if(r.role==='host')r.positions.set(r.peer.id,pos);
        const signature=[pos.x,pos.y,pos.z,pos.ry,pos.scale,pos.dimension,pos.held,pos.mech?.id,pos.mech?.form].join('|');
        for(const entry of r.connections.values())if((entry.ready||r.role==='guest')&&poseQueueFree(entry.conn)&&
            (signature!==entry.poseSignature||now-entry.lastPoseTime>=1000)){
            sendRoomPacket(entry.conn,pos);entry.poseSignature=signature;entry.lastPoseTime=now;
        }
    }
    const cells=[];
    for(const [key,coords] of r.dirty) {
        const id=getBlock(...coords),furniture=furnitureData.get(`${currentDimension}|${key}`);
        cells.push({cell:[...coords,id],...((isPistonType(id)||id===BUTTON_ID||HIDDEN_BLOCKS[id])?{machine:machineCellData(...coords)}:{}),...(id===LAVA_ID?{lava:lavaAmount(...coords)}:{}),...(id===24?{water:waterAmount(...coords)}:{}),...(furniture?{furniture}: {})});r.dirty.delete(key);
        if(cells.length>=ROOM_PACKET_CELLS)break;
    }
    if(!cells.length)return;
    if(r.role==='guest') {for(const entry of r.connections.values())sendRoomPacket(entry.conn,{type:'edit',dimension:currentDimension,cells});}
    else {
        const patch={type:'patch',seq:++r.seq,dimension:currentDimension,cells};
        for(const entry of r.connections.values()) {
            if(entry.ready)sendRoomPacket(entry.conn,patch);
            else if(entry.sending){entry.pending.push(patch);if(entry.pending.length>512)entry.conn.close();}
        }
    }
}

function initMultiplayer() {
    setMultiplayerMode('host');setRoomCode('');
    document.getElementById('voice-toggle').onclick=()=>multiplayerRoom?.voice.toggle();
    document.getElementById('voice-play').onclick=()=>multiplayerRoom?.voice.resume();
    window.addEventListener('pagehide',()=>multiplayerRoom?.voice.stop());
    window.addEventListener('beforeunload',()=>{
        multiplayerRoom?.voice.stop();
        multiplayerRoom?.peer?.destroy();
    });
}

function validRoomThermal(p) {
    const coords=a=>Array.isArray(a)&&a.length===3&&a.every(n=>Number.isSafeInteger(n)&&Math.abs(n)<=100000);
    return p.dimension===currentDimension&&['ignite','nuke','extinguish','button'].includes(p.action)&&coords(p.at)&&
        (!p.air||(coords(p.air)&&p.air.reduce((n,v,i)=>n+Math.abs(v-p.at[i]),0)===1));
}
function requestRoomThermal(action,at,air) {
    const r=multiplayerRoom;if(!r?.worldReady||r.role!=='guest')return false;
    for(const e of r.connections.values())sendRoomPacket(e.conn,{type:'thermal-request',action,at,air,dimension:currentDimension});return true;
}
function broadcastRoomThermal(action,at,extra={}) {
    const r=multiplayerRoom;if(!r?.worldReady||r.role!=='host')return;
    const packet={type:'thermal',action,at,dimension:currentDimension,...extra};
    for(const e of r.connections.values()) {
        if(e.ready)sendRoomPacket(e.conn,packet);
        else if(e.sending){e.pending.push(packet);if(e.pending.length>512)e.conn.close();}
    }
}
