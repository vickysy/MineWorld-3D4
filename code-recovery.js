let recoveryProposal=null;
const recoveryStatus=text=>document.getElementById('status').textContent=text;
async function recoveryAPI(route,data){
    const response=await fetch('/api/agent/code/'+route,{method:data?'POST':'GET',headers:data?{'Content-Type':'application/json'}:{},body:data?JSON.stringify(data):undefined,cache:'no-store'});
    const result=await response.json();if(!response.ok||result.ok===false)throw Error(result.error||'未完成回退。');return result;
}
async function refreshBackups(){
    try{
        const result=await recoveryAPI('history'),list=document.getElementById('history');list.replaceChildren();
        for(const change of result.changes){
            const row=document.createElement('article'),body=document.createElement('div'),title=document.createElement('strong'),detail=document.createElement('small'),button=document.createElement('button');
            title.textContent=change.summary;detail.textContent=new Date(change.created).toLocaleString()+' · '+change.files.join('、');button.textContent='查看回退';
            button.onclick=async()=>{button.disabled=true;try{
                const proposal=await recoveryAPI('rollback',{changeId:change.id});recoveryProposal=proposal;
                document.getElementById('summary').textContent=proposal.summary;document.getElementById('diff').textContent=proposal.files.map(f=>f.path+'\n'+f.edits.map(e=>'- '+e.before+'\n+ '+e.after).join('\n')).join('\n\n');
                document.getElementById('review').hidden=false;document.getElementById('review').scrollIntoView({block:'start'});recoveryStatus('仅检查了源码与语法。回退不会自动刷新正在运行的游戏。');
            }catch(e){recoveryStatus(e.message);}finally{button.disabled=false;}};
            body.append(title,detail);row.append(body,button);list.append(row);
        }
        recoveryStatus(result.changes.length?'已读取 '+result.changes.length+' 个代码备份。':'还没有 AI 代码修改备份。');
    }catch(e){recoveryStatus('无法读取本机备份：'+e.message);}
}
document.getElementById('cancel').onclick=()=>{recoveryProposal=null;document.getElementById('review').hidden=true;};
document.getElementById('apply').onclick=async()=>{
    if(!recoveryProposal)return;const button=document.getElementById('apply');button.disabled=true;
    try{await recoveryAPI('restore',{proposalId:recoveryProposal.proposal_id,approve:true});recoveryProposal=null;document.getElementById('review').hidden=true;await refreshBackups();recoveryStatus('已回退本地代码。保存正在玩的世界后，再刷新游戏。');}catch(e){recoveryStatus(e.message);}finally{button.disabled=false;}
};
refreshBackups();
