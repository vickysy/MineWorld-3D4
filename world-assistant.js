// The model chooses actions; validated game tools execute them without evaluating model code.
const ASSISTANT_CUSTOM_MIN=1000,ASSISTANT_CUSTOM_LIMIT=64;
const ASSISTANT_LOCAL_GAME_URL='http://127.0.0.1:8788/game3d.html';
const ASSISTANT_SERVICES={deepseek:{name:'DeepSeek',model:'deepseek-flash',keys:'https://platform.deepseek.com/api_keys'},openai:{name:'OpenAI',model:'gpt-6.1-terra',keys:'https://platform.openai.com/api-keys'}};
const assistantBlocks=new Map(),assistantCatalog=new Map(),assistantDefaultCatalog=[];
const assistantState={session:null,busy:false,controller:null,approval:null,configured:false,available:false,provider:'deepseek',codeEnabled:undefined,resume:null,epoch:0,observed:false,turnCells:0,changes:[],ledger:new Map(),denied:new Set()};
function isWorldAssistantOpen(){return document.getElementById('assistant-panel')?.hidden===false;}
function assistantReply(message,role='assistant'){
    const log=document.getElementById('assistant-log');if(!log||!message)return;
    const row=document.createElement('p');row.className='assistant-message '+role;
    const name=document.createElement('strong');name.textContent=role==='user'?'你':role==='notice'?'游戏':'世界助手';
    row.append(name,document.createTextNode(message));log.append(row);
    while(log.children.length>80)log.firstElementChild.remove();log.scrollTop=log.scrollHeight;
}
function assistantStatus(text){const el=document.getElementById('assistant-status');if(el)el.textContent=text;}
function assistantRecordTool(call,result){
    const labels={project_files:'列出源码文件',read_code:'读取源码',search_code:'搜索源码',propose_code_edit:'修改源码',verify_code_edit:'核验源码',observe_world:'观察世界',find_items:'查找物品',inspect_region:'检查区域',set_hotbar:'设置快捷栏',create_block:'创建方块',configure_world:'调整世界',build_blueprint:'建造',verify_changes:'核验世界',undo_change:'撤销修改'};
    const details=document.getElementById('assistant-tools'),list=document.getElementById('assistant-tool-results');if(!details||!list)return;
    let args={};try{args=JSON.parse(call.arguments)||{};}catch{}
    const row=document.createElement('li'),name=labels[call.name]||call.name;
    let outcome=result.denied?'已取消，未应用':!result.ok?'失败：'+String(result.error||'未完成').slice(0,300):result.source_saved?'已备份并保存，刷新后生效':call.name==='verify_code_edit'?'文件和语法已核验，尚未验证运行':call.name==='read_code'?'已读取':call.name==='search_code'?'找到 '+result.hits.length+' 处':call.name==='project_files'?'找到 '+result.files.length+' 个文件':'完成';
    row.textContent=name+(args.path?' '+String(args.path).slice(0,80):'')+'：'+outcome;
    list.append(row);while(list.children.length>30)list.firstElementChild.remove();
    details.hidden=false;details.querySelector('summary').textContent='工具记录（'+list.children.length+'）';
    if(!result.ok&&!result.denied){details.open=true;row.dataset.failed='true';}
}
function assistantSetBusy(busy){
    assistantState.busy=busy;
    for(const id of ['assistant-send','assistant-new','assistant-settings','assistant-undo','assistant-provider','assistant-model','assistant-key','assistant-consent','assistant-disconnect','assistant-code-access','assistant-continue']){const el=document.getElementById(id);if(el)el.disabled=busy;}
    const connect=document.getElementById('assistant-connect');if(connect)connect.disabled=busy||!assistantState.available;
    const access=document.getElementById('assistant-code-access');if(access)access.disabled=busy||!assistantState.available||typeof assistantState.codeEnabled!=='boolean';
    const stop=document.getElementById('assistant-stop');if(stop)stop.hidden=!busy;
}
function openWorldAssistant(){
    if(!isGameStarted||worldLoading||!standFromChair()||!leaveCityCar())return;
    closeFurniturePanel(false);closeCommandPanel(false);inventoryUI.style.display='none';isInventoryOpen=false;
    document.getElementById('assistant-panel').hidden=false;
    if(controls.isLocked)controls.unlock();clearMovementInput();cancelMining();cancelEating();blocker.style.display='none';
    document.getElementById('assistant-input').focus();assistantRefreshConnection();
}
function closeWorldAssistant(resume=true){
    if(assistantState.busy)assistantStop();
    const panel=document.getElementById('assistant-panel');if(panel)panel.hidden=true;
    if(resume&&isGameStarted)controls.lock();
}
async function assistantAPI(route,body,signal){
    if(!/^https?:$/.test(location.protocol))throw Error('请通过本机 AI 服务打开游戏，直接打开 HTML 文件不能连接 AI。');
    const response=await fetch('/api/agent/'+route,{method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal,cache:'no-store'});
    if(!(response.headers.get('content-type')||'').includes('application/json'))throw Error('当前网址没有 AI 后端，请使用本机 AI 服务的游戏地址。');
    const data=await response.json();if(!response.ok)throw Object.assign(Error(data.error||'助手服务连接失败。'),{status:response.status});return data;
}
function assistantProviderForm(provider,model,clearKey=false){
    const service=ASSISTANT_SERVICES[provider]||ASSISTANT_SERVICES.deepseek;
    document.getElementById('assistant-provider').value=provider;
    document.getElementById('assistant-model').value=model||service.model;
    document.getElementById('assistant-key-label').textContent=service.name+' API Key';
    const link=document.getElementById('assistant-key-link');link.href=service.keys;link.textContent=service.name+' API 密钥管理';
    document.getElementById('assistant-consent-text').textContent='允许把对话和必要的游戏状态发送给 '+service.name+'；API 使用单独计费。';
    if(clearKey){document.getElementById('assistant-key').value='';document.getElementById('assistant-consent').checked=false;document.getElementById('assistant-config-result').textContent='';}
}
async function assistantRefreshConnection(syncForm=false){
    try{
        const data=await assistantAPI('status');assistantState.available=true;assistantState.configured=data.configured;
        assistantState.provider=data.provider||'openai';assistantState.codeEnabled=data.codeEnabled;
        const service=ASSISTANT_SERVICES[assistantState.provider];
        const sourceState=typeof data.codeEnabled!=='boolean'?' · 旧版服务，无代码工具':data.codeEnabled?' · 源码已授权':' · 源码未授权';
        document.getElementById('assistant-connection').textContent=data.configured?service.name+(data.verified?' 已连接':' 待验证')+sourceState:'未配置 '+service.name;
        if(syncForm)assistantProviderForm(assistantState.provider,data.model,document.getElementById('assistant-provider').value!==assistantState.provider);
        document.getElementById('assistant-connect').disabled=assistantState.busy;
        const access=document.getElementById('assistant-code-access');if(access){access.checked=!!data.codeEnabled;access.disabled=assistantState.busy||typeof data.codeEnabled!=='boolean';}
    }catch{
        assistantState.available=false;assistantState.configured=false;assistantState.codeEnabled=undefined;
        document.getElementById('assistant-connection').textContent='未连接 AI 服务';document.getElementById('assistant-connect').disabled=true;
    }
    const legacy=assistantState.available&&typeof assistantState.codeEnabled!=='boolean';
    document.getElementById('assistant-service-link').hidden=assistantState.available&&!legacy;
    document.getElementById('assistant-service-message').textContent=legacy?'当前后台是旧版，没有源码工具。请先保存世界，再打开新版。':'当前网址没有连接本机 AI 服务。修改本地源码需要通过本机服务打开游戏。';
    const access=document.getElementById('assistant-code-access');if(access&&!assistantState.available)access.disabled=true;
}
function clearAssistantPreview(approved=false){
    const pending=assistantState.approval;assistantState.approval=null;
    const actions=document.getElementById('assistant-actions');if(actions)actions.hidden=true;
    pending?.resolve(approved);
}
function assistantApproval(message,signal,code=null){
    if(signal.aborted)return Promise.resolve(false);
    document.getElementById('assistant-confirm').textContent=code?'备份并应用代码':'允许这次替换';
    const diff=document.getElementById('assistant-code-diff');if(diff){diff.hidden=!code;diff.textContent=code?assistantCodeDiff(code):'';}
    document.getElementById('assistant-preview').textContent=message;document.getElementById('assistant-actions').hidden=false;
    assistantStatus(code?'等待你确认本地源码修改':'等待你决定是否替换已有方块');
    return new Promise(resolve=>{
        const abort=()=>clearAssistantPreview(false);
        assistantState.approval={resolve:value=>{signal.removeEventListener('abort',abort);resolve(value);}};
        signal.addEventListener('abort',abort,{once:true});
    });
}
function assistantStop(){
    assistantState.controller?.abort();clearAssistantPreview(false);
    if(assistantState.session)assistantAPI('stop',{sessionId:assistantState.session}).catch(()=>{});
}
async function assistantNewConversation(){
    if(assistantState.busy)return;
    if(assistantState.session)await assistantAPI('reset',{sessionId:assistantState.session}).catch(()=>{});
    assistantState.session=null;assistantState.resume=null;document.getElementById('assistant-continue').hidden=true;assistantState.ledger.clear();document.getElementById('assistant-log').replaceChildren();
    document.getElementById('assistant-tool-results').replaceChildren();document.getElementById('assistant-tools').hidden=true;
    assistantReply('我们开始一段新对话。你想在这个世界里做什么？');
}
async function assistantReceive(text,continuing=false){
    if(assistantState.busy||!text.trim())return;
    if(/\bsk-[A-Za-z0-9_-]{12,}\b/.test(text)){assistantReply('请把 API Key 填入连接设置的密码框，不要发送在对话中。','notice');return;}
    const previous=continuing?assistantState.resume:null,recent=[];let recentSize=0;
    for(const row of [...document.querySelectorAll('#assistant-log .assistant-message:not(.notice)')].reverse()){
        if(recent.length===4||recentSize+row.textContent.length>1400)break;
        recent.unshift(row.textContent);recentSize+=row.textContent.length;
    }
    const task=new AgentTask.Task(previous?.message||text,previous?.pending||[],previous?.recentContext||recent);
    if(previous){task.changes=new Set(previous.changes);task.notes=previous.notes;}
    assistantState.resume=null;document.getElementById('assistant-continue').hidden=true;
    assistantReply(continuing?'继续完成':text,'user');assistantSetBusy(true);assistantState.controller=new AbortController();
    const signal=assistantState.controller.signal,epoch=assistantState.epoch,dimension=currentDimension;
    assistantState.observed=false;assistantState.turnCells=0;if(!continuing)assistantState.denied.clear();
    const pauseTask=(message,resumable=true)=>{assistantState.resume=resumable?{message:task.message,pending:[...task.pending],changes:[...task.changes],notes:task.notes,recentContext:task.recentContext}:null;document.getElementById('assistant-continue').hidden=!resumable;assistantReply(message,'notice');assistantStatus('进度已保留');};
    try{
        await assistantRefreshConnection();
        if(!assistantState.available)throw Error('这里没有运行 AI 后端。请打开连接设置中的本机游戏地址；GitHub Pages 本身不能运行 AI 服务。');
        if(!assistantState.configured){await assistantRefreshConnection(true);document.getElementById('assistant-config').hidden=false;throw Error('先在连接设置中填入 '+ASSISTANT_SERVICES[assistantState.provider].name+' API Key。密钥不会进入聊天或游戏存档。');}
        if(!assistantState.session)assistantState.session=(await assistantAPI('session',{},signal)).sessionId;
        let payload={message:task.request(assistantState.codeEnabled,continuing)};
        for(;;){
            if(signal.aborted||epoch!==assistantState.epoch||dimension!==currentDimension)throw new DOMException('Stopped','AbortError');
            assistantStatus('正在思考…');
            let response;
            try{response=await assistantAPI('step',{sessionId:assistantState.session,requestId:crypto.randomUUID(),...payload},signal);}
            catch(error){
                if(error.status===410)response={limited:true,stopReason:'session_expired',calls:[]};
                else if(error.status===409&&error.message.includes('对话已达到长度上限'))response={limited:true,stopReason:'context',calls:[]};
                else if(error.status===502&&error.message==='模型未完整完成这一步，没有执行不完整的操作。')response={limited:true,stopReason:'incomplete_unknown',calls:[]};
                else throw error;
            }
            if(response.step===1)await assistantRefreshConnection();
            const next=task.decide(response);
            if(next.kind==='pause'){assistantStop();pauseTask(next.message,next.resumable!==false);break;}
            if(next.kind==='retry_output'){
                assistantReply(next.message,'notice');assistantStatus('正在分步恢复任务…');
                if(next.delay)await new Promise((resolve,reject)=>{
                    const abort=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);reject(new DOMException('Stopped','AbortError'));};
                    const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},next.delay);
                    signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
                });
                payload={message:task.retryRequest(assistantState.codeEnabled,next.reason)};continue;
            }
            if(next.kind==='continue'){
                assistantStatus(next.verification?'正在核验已经完成的修改…':'正在接着处理任务…');
                payload={message:task.request(assistantState.codeEnabled,true)};continue;
            }
            if(next.kind==='compact'){
                const checkpoint=task.checkpoint(assistantState.codeEnabled);
                if(!checkpoint){pauseTask('这次任务和记录太长，不能无损地自动衔接。请把下一步单独告诉我；已经完成的修改仍保留。',false);break;}
                assistantStatus(next.expired?'正在恢复对话，已完成的修改不会重做…':'正在整理进度并继续…');
                try{await assistantAPI('reset',{sessionId:assistantState.session},signal);}catch(error){if(error.status!==410)throw error;}
                assistantState.session=null;
                assistantState.session=(await assistantAPI('session',{},signal)).sessionId;task.rollovers++;task.lastStep=0;
                payload={message:checkpoint};continue;
            }
            if(response.message)assistantReply(response.message);
            if(next.kind==='done'){assistantStatus('');break;}
            const results=[];
            for(const call of response.calls){
                if(signal.aborted)throw new DOMException('Stopped','AbortError');
                const result=await assistantRunTool(call,signal);task.result(call,result);results.push({id:call.id,result});
            }
            payload={results};
        }
    }catch(error){
        assistantStop();
        if(error.name==='AbortError'){assistantReply('已停止。已经完成的修改仍保留，可以撤销。','notice');assistantStatus('');}
        else if(error.status===429)pauseTask('调用暂时过于频繁，进度没有丢失。稍等一分钟后可继续完成。');
        else{assistantReply(error.message,'notice');assistantStatus('');}
    }finally{clearAssistantPreview(false);assistantState.controller=null;assistantSetBusy(false);assistantRefreshConnection();}
}
function updateWorldAssistant(){if(assistantState.busy&&worldLoading)assistantStop();}
function applyAssistantCatalog(id,preferences){
    const slot=document.getElementById('inv-'+Object.keys(getInventorySlotMapping()).find(key=>getInventorySlotMapping()[key]===id));
    if(!slot)return;
    if(preferences.category){
        const panel=document.getElementById('tab-'+preferences.category);
        if(panel){const others=[...panel.querySelectorAll('.catalog-item')].filter(el=>el!==slot);panel.insertBefore(slot,others[preferences.position]||null);}
    }
    slot.dataset.catalogHidden=preferences.hidden?'true':'false';
    assistantCatalog.set(id,{category:slot.parentElement.id.slice(4),position:[...slot.parentElement.querySelectorAll('.catalog-item')].indexOf(slot),hidden:!!preferences.hidden});
    filterCatalog();
}
function assistantBlockBase(id){return {grass:1,dirt:2,stone:3,wood:4,brick:239}[assistantBlocks.get(id)?.style]||id;}
function assistantBlockMaterial({id,color,style,accent}){
    const palette=c=>[.9,1,1.06].map(k=>'#'+new THREE.Color(c).multiplyScalar(k).getHexString()),colors=palette(color),detail=palette(accent);
    const make=(face,p,draw)=>new THREE.MeshLambertMaterial({map:pixelPattern('assistant-'+id+'-'+face,p,draw)});
    if(style==='grass'){
        const side=make('side',detail,(r,rand)=>{r(0,0,16,2,colors[1]);for(let x=0;x<16;x++)r(x,1,1,1+Math.floor(rand()*3),colors[x%3]);});
        const top=make('top',colors),bottom=make('bottom',detail);return [side,side,top,bottom,side,side];
    }
    if(style==='wood'){
        const side=make('side',colors,(r)=>{for(let x=1;x<16;x+=4){r(x,0,1,16,detail[0]);r(x+1,2,1,11,colors[2]);}});
        const top=make('top',detail,r=>{for(const d of [1,4,7]){r(d,d,16-2*d,1,colors[0]);r(d,15-d,16-2*d,1,colors[0]);r(d,d,1,16-2*d,colors[0]);r(15-d,d,1,16-2*d,colors[0]);}});return [side,side,top,top,side,side];
    }
    return make('all',colors,(r,rand)=>{
        if(style==='brick')for(let y=3;y<16;y+=4){r(0,y,16,1,detail[1]);for(let x=y%8===3?3:7;x<16;x+=8)r(x,y-3,1,3,detail[1]);}
        if(style==='stone')for(const [x,y,w] of [[1,3,4],[8,7,5],[3,12,6]]){r(x,y,w,1,detail[1]);r(x+1,y+1,w-1,1,colors[2]);}
        if(style==='dirt')for(let i=0;i<14;i++)r(Math.floor(rand()*16),Math.floor(rand()*16),1+Math.floor(rand()*2),1,detail[i%3]);
    });
}
function registerAssistantBlock(definition){
    const {id,name,color}=definition,style=definition.style||'plain',accent=definition.accent||(style==='grass'?'#826044':color);
    if(!Number.isInteger(id)||id<ASSISTANT_CUSTOM_MIN||id>=ASSISTANT_CUSTOM_MIN+ASSISTANT_CUSTOM_LIMIT||typeof name!=='string'||!/^[^<>\r\n]{1,24}$/.test(name)||!/^#[0-9a-f]{6}$/i.test(color)||!/^#[0-9a-f]{6}$/i.test(accent)||!['grass','dirt','stone','wood','brick','plain'].includes(style)||assistantBlocks.has(id)||materials[id])return false;
    materials[id]=assistantBlockMaterial({id,color,style,accent});
    NATURE_ITEMS[id]=name;NATURE_COLORS[id]=parseInt(color.slice(1),16);assistantBlocks.set(id,{id,name,color,style,accent});
    const slot=document.createElement('button');slot.type='button';slot.id='inv-'+(id-12);slot.className='slot catalog-item';slot.dataset.item=id;slot.dataset.search=name.toLowerCase();slot.title=name;
    appendItemIcon(slot,id);slot.append(document.createTextNode(name));
    slot.onclick=()=>chooseCatalogItem(id);slot.draggable=true;slot.ondragstart=e=>{chooseCatalogItem(id);e.dataTransfer.setData('text/plain',String(id));};
    document.getElementById('tab-build').prepend(slot);updateInventoryCounts();filterCatalog();return true;
}
function saveWorldAssistant(){return {blocks:[...assistantBlocks.values()],catalog:[...assistantCatalog],sky:{...skyPreferences}};}
function restoreWorldAssistant(data={}){
    assistantStop();assistantState.epoch++;assistantState.observed=false;assistantState.changes=[];assistantState.ledger.clear();assistantState.resume=null;
    const resume=document.getElementById('assistant-continue');if(resume)resume.hidden=true;
    if(assistantState.session){assistantAPI('reset',{sessionId:assistantState.session}).catch(()=>{});assistantState.session=null;}
    if(!data||typeof data!=='object')data={};
    clearAssistantPreview();
    for(const [id] of assistantBlocks){
        document.getElementById('inv-'+(id-12))?.remove();disposeBlockMaterial(materials[id]);delete materials[id];delete NATURE_ITEMS[id];delete NATURE_COLORS[id];itemIcons.delete(id);
        for(const mat of new Set(microMaterialCache.get(id)||[]))mat.dispose();microMaterialCache.delete(id);
        for(const [key,texture] of voxelSkinCache)if(key.startsWith('assistant-'+id+'-')){texture.dispose();voxelSkinCache.delete(key);}
    }
    assistantBlocks.clear();
    for(const slot of document.querySelectorAll('[data-catalog-hidden]'))delete slot.dataset.catalogHidden;
    assistantCatalog.clear();
    for(const {id,category} of assistantDefaultCatalog){const slot=document.querySelector('.catalog-item[data-item="'+id+'"]');if(slot)document.getElementById('tab-'+category).append(slot);}
    for(const d of (Array.isArray(data.blocks)?data.blocks:[]).slice(0,ASSISTANT_CUSTOM_LIMIT))if(d&&typeof d==='object')registerAssistantBlock(d);
    for(const entry of (Array.isArray(data.catalog)?data.catalog:[]).slice(0,500)){
        if(!Array.isArray(entry))continue;const [id,p]=entry;
        if(p&&Number.isInteger(id)&&Object.values(getInventorySlotMapping()).includes(id)&&typeof p.category==='string'&&Number.isInteger(p.position)&&p.position>=0&&p.position<=500)applyAssistantCatalog(id,p);
    }
    restoreSkyPreferences(data.sky);filterCatalog();
}

function initWorldAssistant(){
    for(const slot of document.querySelectorAll('.catalog-item'))assistantDefaultCatalog.push({id:Number(slot.dataset.item),category:slot.parentElement.id.slice(4)});
    const link=document.createElement('link');link.rel='stylesheet';link.href='world-assistant.css?v=20261208-connection';document.head.append(link);
    const trigger=document.createElement('button');trigger.id='assistant-button';trigger.type='button';trigger.textContent='AI';trigger.title='世界助手';trigger.onclick=openWorldAssistant;document.body.append(trigger);
    const panel=document.createElement('section');panel.id='assistant-panel';panel.hidden=true;
    panel.innerHTML=`<div class="assistant-dialog" role="dialog" aria-modal="true" aria-labelledby="assistant-title">
        <header><div class="assistant-heading"><h2 id="assistant-title">世界助手</h2><span id="assistant-connection">未连接 AI 服务</span></div>
        <button id="assistant-new" class="assistant-icon" title="新对话" aria-label="新对话">+</button>
        <button id="assistant-undo" class="assistant-icon" title="撤销上次操作" aria-label="撤销上次操作">↶</button>
        <button id="assistant-settings" class="assistant-icon" title="连接设置" aria-label="连接设置">⚙</button>
        <button id="assistant-close" class="assistant-icon" title="关闭助手" aria-label="关闭助手">×</button></header>
        <form id="assistant-config" hidden><h3>AI 连接</h3>
        <label>服务商<select id="assistant-provider"><option value="deepseek">DeepSeek</option><option value="openai">OpenAI</option></select></label>
        <label><span id="assistant-key-label">DeepSeek API Key</span><input id="assistant-key" type="password" autocomplete="off" spellcheck="false" placeholder="仅保存在本机服务的内存中"></label>
        <p><a id="assistant-key-link" href="https://platform.deepseek.com/api_keys" target="_blank" rel="noopener noreferrer">DeepSeek API 密钥管理</a></p>
        <label>模型<input id="assistant-model" type="text" maxlength="100" value="deepseek-flash" required></label>
        <label class="assistant-consent"><input id="assistant-consent" type="checkbox" required><span id="assistant-consent-text">允许把对话和必要的游戏状态发送给 DeepSeek；API 使用单独计费。</span></label>
        <div class="assistant-config-buttons"><button id="assistant-connect" type="submit">保存连接</button><button id="assistant-disconnect" type="button">断开并清除密钥</button></div>
        <p id="assistant-config-result" role="status"></p></form>
        <p id="assistant-service-link" role="status" hidden><span id="assistant-service-message"></span> <button id="assistant-save-before-switch" type="button">下载世界存档</button> <a href="${ASSISTANT_LOCAL_GAME_URL}" target="_blank" rel="noopener">打开新版游戏</a></p>
        <div id="assistant-log" role="log" aria-live="polite" aria-relevant="additions"></div>
        <details id="assistant-tools" hidden><summary>工具记录</summary><ol id="assistant-tool-results"></ol></details>
        <section id="assistant-actions" hidden><p id="assistant-preview"></p><div><button id="assistant-confirm">允许这次替换</button><button id="assistant-cancel">保留原状</button></div></section>
        <div id="assistant-status" role="status"></div><button id="assistant-continue" type="button" hidden>继续完成</button>
        <form id="assistant-form"><textarea id="assistant-input" rows="2" maxlength="4000" aria-label="和世界助手对话" placeholder="你想在这个世界里做什么？"></textarea>
        <button id="assistant-stop" type="button" class="assistant-icon" title="停止" aria-label="停止" hidden>■</button><button id="assistant-send" type="submit" class="assistant-icon" title="发送" aria-label="发送">↑</button></form></div>`;
    document.body.append(panel);
    for(const [id,icon] of Object.entries({'assistant-new':'plus','assistant-undo':'undo-2','assistant-settings':'settings','assistant-close':'x','assistant-stop':'square','assistant-send':'arrow-up'})){
        const image=document.createElement('img');image.src='assets/assistant-icons/'+icon+'.svg';image.alt='';image.setAttribute('aria-hidden','true');document.getElementById(id).replaceChildren(image);
    }
    panel.addEventListener('keydown',e=>{
        if(e.key!=='Tab')return;
        const fields=[...panel.querySelectorAll('button,textarea,input,select,a')].filter(el=>!el.disabled&&el.getClientRects().length),first=fields[0],last=fields[fields.length-1];
        if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
    });
    document.getElementById('assistant-close').onclick=()=>closeWorldAssistant();document.getElementById('assistant-new').onclick=assistantNewConversation;
    document.getElementById('assistant-settings').onclick=()=>{const form=document.getElementById('assistant-config');form.hidden=!form.hidden;if(!form.hidden)assistantRefreshConnection(true);};
    document.getElementById('assistant-provider').onchange=e=>assistantProviderForm(e.target.value,null,true);
    document.getElementById('assistant-stop').onclick=assistantStop;
    document.getElementById('assistant-save-before-switch').onclick=()=>downloadSave();
    document.getElementById('assistant-continue').onclick=()=>assistantReceive('继续完成',true);
    document.getElementById('assistant-undo').onclick=async()=>{
        if(assistantState.busy)return;assistantSetBusy(true);
        try{assistantObserve();const result=await assistantUndo(new AbortController().signal);assistantReply(result.ok?'已撤销。':result.error,'notice');if(result.change_id&&!assistantVerify(result.change_id).verified)assistantReply('撤销结果与预期不一致，请保留当前存档。','notice');}catch(e){assistantReply(e.message,'notice');}finally{assistantSetBusy(false);}
    };
    document.getElementById('assistant-confirm').onclick=()=>clearAssistantPreview(true);document.getElementById('assistant-cancel').onclick=()=>clearAssistantPreview(false);
    document.getElementById('assistant-form').onsubmit=e=>{e.preventDefault();if(assistantState.busy)return;const input=document.getElementById('assistant-input'),text=input.value.trim();if(!text)return;input.value='';assistantReceive(text);input.focus();};
    document.getElementById('assistant-input').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();document.getElementById('assistant-form').requestSubmit();}};
    document.getElementById('assistant-config').onsubmit=async e=>{
        e.preventDefault();const key=document.getElementById('assistant-key'),value=key.value.trim();key.value='';
        try{await assistantAPI('config',{provider:document.getElementById('assistant-provider').value,model:document.getElementById('assistant-model').value.trim(),...(value?{apiKey:value}:{})});assistantState.session=null;document.getElementById('assistant-config-result').textContent='已保存到本机内存，发送消息后验证连接。';await assistantRefreshConnection(true);document.getElementById('assistant-config').hidden=true;document.getElementById('assistant-input').focus();}catch(error){document.getElementById('assistant-config-result').textContent=error.message;}
    };
    document.getElementById('assistant-disconnect').onclick=async()=>{try{await assistantAPI('disconnect',{});assistantState.session=null;document.getElementById('assistant-key').value='';document.getElementById('assistant-config-result').textContent='已清除本机服务中的密钥。';assistantRefreshConnection();}catch(e){document.getElementById('assistant-config-result').textContent=e.message;}};
    initAssistantCodeEditor();
    assistantReply('你好。你想在这个世界里创造些什么？');
}
