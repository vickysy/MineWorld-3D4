// Room data channels carry membership and SDP only. Each pair of volunteers
// negotiates its own audio transport, even when the host isn't on the call.
class RoomVoice {
    constructor(room) {
        this.room=room;
        this.host=room.role==='host';
        this.calls=new Map();
        this.count=0;
        this.notice='';
        this.panel=document.getElementById('room-voice');
        this.button=document.getElementById('voice-toggle');
        this.play=document.getElementById('voice-play');
    }

    render() {
        if(this.disposed)return;
        this.panel.hidden=!this.room.entered;
        const calls=[...this.calls.values()];
        const connected=calls.filter(c=>c.pc?.connectionState==='connected').length;
        const failed=calls.filter(c=>c.failed).length;
        this.button.setAttribute('aria-pressed',String(!!this.stream));
        document.getElementById('voice-label').textContent=this.pending?'取消开麦':this.stream?'关闭麦克风':'与联机队友说话';
        this.play.hidden=!calls.some(c=>c.blocked);
        let status=this.notice||(this.count ? this.count+' 位队友已开麦 · 加入通话' : '麦克风已关 · 房间语音');
        if(this.pending)status='请允许使用麦克风';
        if(this.stream){
            status='已开麦 · '+(connected?'已连通 '+connected+' 位队友':calls.length?'正在直连…':'等待队友开麦');
            if(failed)status=(connected?'已连通 '+connected+' 人':'已开麦')+' · '+failed+' 人直连失败，关麦重试';
        }
        document.getElementById('voice-status').textContent=status;
    }

    async toggle() {
        if(this.disposed||!this.room.entered)return;
        if(this.pending||this.stream){this.stop();return;}
        if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia||!window.RTCPeerConnection){
            this.notice='请用支持语音的浏览器打开 HTTPS 网址';this.render();return;
        }
        const attempt=this.pending={};
        this.notice='';this.render();
        try {
            const stream=await navigator.mediaDevices.getUserMedia({
                audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false
            });
            if(this.pending!==attempt){stream.getTracks().forEach(t=>t.stop());return;}
            this.stream=stream;
            const mic=stream.getAudioTracks()[0];
            if(mic?.readyState!=='live'){this.stop('麦克风不可用');return;}
            mic.onended=()=>{if(this.stream===stream)this.stop('麦克风已断开');};
            // A fresh id for every opt-in invalidates late offers from previous calls.
            this.id=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
            this.pending=null;
            if(this.host)this.publish();
            else {
                this.joinTimer=setTimeout(()=>this.stop('语音未响应，请双方刷新版本'),15000);
                if(!this.toHost({op:'join',id:this.id}))this.stop('房主连接已断开');
            }
            this.render();
        } catch(error) {
            if(this.pending!==attempt)return;
            this.stop(error.name==='NotAllowedError'?'请在网站设置中允许麦克风':
                error.name==='NotFoundError'?'没有找到麦克风':'无法使用麦克风，请检查设备');
        }
    }

    stop(message='') {
        clearTimeout(this.joinTimer);
        const id=this.id;
        this.pending=this.id=null;
        if(this.stream)for(const track of this.stream.getTracks()){track.onended=null;track.stop();}
        this.stream=null;
        for(const call of this.calls.values())this.close(call);
        this.calls.clear();
        this.notice=message;
        if(id){
            if(this.host)this.publish();
            else this.toHost({op:'leave',id});
        }
        this.render();
    }

    dispose() {
        this.stop();this.disposed=true;this.panel.hidden=true;
    }

    toHost(packet) {
        const entry=this.room.connections.values().next().value;
        return !!entry&&sendRoomPacket(entry.conn,{type:'voice',...packet});
    }

    members() {
        const ids=this.id?[this.id]:[];
        for(const e of this.room.connections.values())if(e.ready&&e.voiceId)ids.push(e.voiceId);
        return ids;
    }

    publish() {
        const ids=this.members();
        for(const e of this.room.connections.values())if(e.ready)
            sendRoomPacket(e.conn,{type:'voice',op:'roster',ids:e.voiceId?ids:[],count:ids.length});
        this.sync(ids,ids.length);
    }

    receive(entry,p) {
        if(this.disposed)return;
        const valid=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id);
        if(this.host&&p.op==='join'&&valid(p.id)&&!entry.voiceId&&!this.members().includes(p.id)){
            entry.voiceId=p.id;this.publish();return;
        }
        if(this.host&&p.op==='leave'&&entry.voiceId&&entry.voiceId===p.id){
            entry.voiceId=null;this.publish();return;
        }
        if(!this.host&&p.op==='roster'&&Array.isArray(p.ids)&&p.ids.length<=8&&p.ids.every(valid)
            &&Number.isInteger(p.count)&&p.count>=0&&p.count<=8){
            this.sync(p.ids,p.count);return;
        }
        if(p.op!=='sdp'||!valid(p.to)||!valid(p.from)||p.from===p.to||
            !['offer','answer'].includes(p.kind)||typeof p.sdp!=='string'||p.sdp.length>16000)return;
        // Bind the sender to the admitted game connection, never to a claimed peer name.
        if(this.host&&entry.voiceId!==p.from)return;
        if(!this.host&&p.to!==this.id)return;
        const media=p.sdp.match(/^m=.*/gm);
        if(media?.length!==1||!/^m=audio \d+ UDP\/TLS\/RTP\/SAVPF /.test(media[0])||/\btyp relay\b/i.test(p.sdp))return;
        this.route(p.from,p.to,p.kind,p.sdp);
    }

    route(from,to,kind,sdp) {
        if(this.id===to){
            const call=this.calls.get(from);
            if(!call?.pc||call.received||kind!==(from<to?'offer':'answer'))return;
            call.received=true;
            this.accept(call,{type:kind,sdp}).catch(()=>this.fail(call));
            return;
        }
        const packet={type:'voice',op:'sdp',from,to,kind,sdp};
        if(!this.host)return this.toHost(packet);
        for(const e of this.room.connections.values())if(e.ready&&e.voiceId===to)return sendRoomPacket(e.conn,packet);
    }

    sync(ids,count) {
        this.count=count;
        if(!this.id||!ids.includes(this.id)){
            if(this.id&&!this.joinTimer)this.stop('已退出房间语音');
            else this.render();
            return;
        }
        clearTimeout(this.joinTimer);this.joinTimer=null;
        for(const [id,call] of this.calls)if(!ids.includes(id)){this.close(call);this.calls.delete(id);}
        for(const id of ids)if(id!==this.id&&!this.calls.has(id)){
            const call={id};
            this.calls.set(id,call);
            try {this.connect(call);} catch {this.fail(call);}
        }
        this.render();
    }

    connect(call) {
        // Use STUN for address discovery only. No TURN servers for voice.
        const pc=call.pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
        call.timer=setTimeout(()=>this.fail(call),25000);
        pc.onconnectionstatechange=()=>{
            if(!call.pc)return;
            if(pc.connectionState==='connected')clearTimeout(call.timer);
            if(pc.connectionState==='disconnected'){
                clearTimeout(call.timer);
                call.timer=setTimeout(()=>this.fail(call),12000);
            }
            if(pc.connectionState==='failed'||pc.connectionState==='closed')this.fail(call);
            else this.render();
        };
        pc.ontrack=event=>{
            if(!call.pc||call.audio||event.track.kind!=='audio')return;
            call.audio=new Audio();
            call.audio.srcObject=new MediaStream([event.track]);
            this.listen(call);
        };
        pc.addTrack(this.stream.getAudioTracks()[0],this.stream);
        // One deterministic offerer per pair, including simultaneous toggles.
        if(this.id<call.id)this.describe(call).catch(()=>this.fail(call));
    }

    async accept(call,description) {
        await call.pc.setRemoteDescription(description);
        if(call.pc&&description.type==='offer')await this.describe(call);
    }

    async describe(call) {
        const pc=call.pc;
        await pc.setLocalDescription();
        if(!call.pc)return;
        // Send one bounded SDP over the reliable room channel, with ICE candidates.
        if(pc.iceGatheringState!=='complete')await new Promise(resolve=>{
            const done=()=>{
                clearTimeout(timer);pc.onicegatheringstatechange=null;call.cancelGather=null;resolve();
            };
            const timer=setTimeout(done,4500);
            call.cancelGather=done;
            pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete')done();};
        });
        if(!call.pc)return;
        const {type,sdp}=pc.localDescription;
        if(this.route(this.id,call.id,type,sdp)===false)this.fail(call);
    }

    async listen(call) {
        try {await call.audio.play();call.blocked=false;}
        catch {call.blocked=true;}
        if(call.pc)this.render();
    }

    resume() {
        for(const call of this.calls.values())if(call.blocked)this.listen(call);
    }

    fail(call) {
        if(this.calls.get(call.id)!==call)return;
        this.close(call);call.failed=true;
        if([...this.calls.values()].every(c=>c.failed))this.stop('无法直连，已关麦 · 请重试');
        else this.render();
    }

    close(call) {
        clearTimeout(call.timer);call.cancelGather?.();
        if(call.audio){call.audio.pause();call.audio.srcObject=null;call.audio=null;}
        call.blocked=false;
        if(call.pc){
            call.pc.onconnectionstatechange=call.pc.ontrack=null;
            call.pc.close();call.pc=null;
        }
    }
}
