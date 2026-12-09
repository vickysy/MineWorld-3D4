function assistantCodeDiff(proposal){
    return proposal.files.map(file=>'--- '+file.path+'\n'+file.edits.map(edit=>edit.before.split('\n').filter((line,i,a)=>line||a.length>1).map(line=>'- '+line).join('\n')+'\n'+edit.after.split('\n').map(line=>'+ '+line).join('\n')).join('\n')).join('\n\n');
}
async function assistantCodeTool(call,signal){
    if(typeof assistantState.codeEnabled!=='boolean')throw Error('当前是旧版 AI 后台，没有源码工具。请保存世界并打开新版游戏，不能只在旧页面重试。');
    if(!assistantState.codeEnabled)throw Error('源码访问尚未授权，请在连接设置中允许读取本地游戏源码。');
    assistantStatus('正在读取与检查本地游戏源码…');
    const context={sessionId:assistantState.session,callId:call.id};
    let result=await assistantAPI('code/tool',context,signal);
    if(result.requires_approval){
        const approved=await assistantApproval(result.summary+'\n将修改：'+result.files.map(f=>f.path).join('、')+'\n语法检查通过。应用前会备份；尚未做运行测试。修改会在你保存世界并刷新后运行。',signal,result);
        if(signal.aborted)return {ok:false,error:'用户已停止，未批准写入。'};
        result=await assistantAPI('code/decision',{...context,proposalId:result.proposal_id,approve:approved},signal);
        if(result.source_saved){
            document.getElementById('assistant-code-saved').hidden=false;
            assistantReply('源码已备份并写入本地文件。当前游戏没有自动重载；先下载世界存档，再刷新并加载存档。','notice');
        }
    }
    return result;
}
function initAssistantCodeEditor(){
    const form=document.getElementById('assistant-config'),label=document.createElement('label');label.className='assistant-consent';
    const access=document.createElement('input');access.type='checkbox';access.id='assistant-code-access';
    const text=document.createElement('span');text.textContent='允许 AI 读取本地游戏源码（发送给所选服务商），并提出代码修改；每次写入前由我确认。';label.append(access,text);form.append(label);
    access.onchange=async()=>{try{await assistantAPI('code/access',{enabled:access.checked});await assistantRefreshConnection();}catch(e){access.checked=false;document.getElementById('assistant-config-result').textContent=e.message;}};
    const recovery=document.createElement('a');recovery.href='code-recovery.html';recovery.target='_blank';recovery.rel='noopener';recovery.textContent='本地代码备份与回退';const row=document.createElement('p');row.append(recovery);form.append(row);
    const diff=document.createElement('pre');diff.id='assistant-code-diff';diff.hidden=true;document.getElementById('assistant-preview').after(diff);
    const notice=document.createElement('div');notice.id='assistant-code-saved';notice.hidden=true;
    const message=document.createElement('span');message.textContent='源码已保存，刷新后生效。';
    const save=document.createElement('button');save.type='button';save.textContent='下载世界存档';save.onclick=()=>downloadSave();notice.append(message,save);document.getElementById('assistant-form').before(notice);
}
