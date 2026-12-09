// Conversation continuation is bounded separately from permission to change files.
(function(root){
    const sourceTools=new Set(['project_files','read_code','search_code','propose_code_edit','verify_code_edit']);
    class Task {
        constructor(message,pending=[],recentContext=[]){
            this.message=message;this.requests=0;this.batch=1;this.rollovers=0;this.lastStep=0;this.maxSteps=12;
            this.outputRetries=0;this.interruptionRetries=0;
            this.failures=0;this.lastError='';this.pending=new Set(pending);this.changes=new Set(pending);this.notes=[];this.recentContext=recentContext;
        }
        context(enabled){return enabled===true?'本机已确认：用户已授权本游戏源码读取，project_files/read_code/search_code 可直接使用，不要再要求打开源码开关。修改仍必须通过 propose_code_edit 的真实用户确认。先搜索相关符号，再读取必要片段，不要逐页遍历整个项目。':enabled===false?'本机状态：源码访问尚未授权。普通世界工具可用；不要假装读过源码。':'本机状态：这个后端不支持源码工具。不要声称可以改代码。';}
        request(enabled,continuing=false){
            const verify=this.pending.size?' 尚未核验的修改：'+[...this.pending].join('、')+'。先逐项核验，不能重复执行已完成的修改。':'';
            const text=continuing?'接着完成同一个任务，沿用前面的对话、源码读取结果和用户决定，不要从头做，也不要重复索要已获得的权限。'+verify:this.message;
            const context=this.context(enabled)+' 完整保留用户的全部需求，按功能逐步完成；一次只提交一个小而完整的改动并核验，再继续下一项。不要一次输出全部模块或重写大文件。';
            return text.length+context.length+10<=4000?context+'\n用户任务：'+text:text;
        }
        retryRequest(enabled,reason){
            const explanation=reason==='output_length'?'上一步生成达到了输出长度上限，整个未完成的工具调用都已丢弃，没有执行。请把剩余任务进一步拆小，一次只生成一个完整工具调用；代码补丁只改必要片段，避免整文件 before/after，保持每个小补丁语法完整。':'上一步模型服务中断，未完成的工具没有执行。请从已确认的结果继续。';
            return this.request(enabled,true)+'\n'+explanation+' 以实际工具结果为准，不要重做已有修改，不要重复申请已获得的源码权限，也不要声称整个任务已经完成。';
        }
        result(call,result){
            this.failures=result.ok?0:this.failures+1;
            if(!result.ok)this.lastError=String(result.error||'工具没有完成').slice(0,450);
            if(result.change_id&&!['verify_changes','verify_code_edit'].includes(call.name)){this.pending.add(result.change_id);this.changes.add(result.change_id);}
            if(result.verified===true)this.pending.delete(result.change_id);
            let args;try{const parsed=JSON.parse(call.arguments);args=parsed&&typeof parsed==='object'?parsed:{};}catch{args={};}
            const note={tool:call.name,ok:result.ok};
            if(sourceTools.has(call.name)){
                if(args.path)note.path=args.path;
                if(result.sha256)note.sha256=result.sha256;
                if(Array.isArray(result.files))note.files=result.files.map(f=>typeof f==='string'?f:f.path).slice(0,4);
            }
            if(typeof args.summary==='string')note.intent=args.summary.slice(0,240);
            if(Array.isArray(args.changes))note.files=args.changes.map(c=>c?.path).slice(0,4);
            if(result.change_id)note.change_id=result.change_id;
            if(result.denied)note.denied=true;
            if(!result.ok)note.error=this.lastError;
            this.notes.push(note);
        }
        checkpoint(enabled){
            // A new model context retains the complete request and all mutation IDs.
            const summary={task:this.message,recent_conversation:this.recentContext,completed_changes:[...this.changes].filter(id=>!this.pending.has(id)),unverified_changes:[...this.pending],denied_operations:this.notes.filter(n=>n.denied),recent_tools:this.notes.slice(-6)};
            const text=this.context(enabled)+'\n上一段上下文过长，以下是继续同一任务的记录。不要重复执行已完成的修改；源码正文及较早对话已省略，编辑前重新读取并核验版本。用户拒绝过的操作不能重试。若指代无法从记录或现场确认，先问用户，不要猜测。\n'+JSON.stringify(summary);
            return text.length<=4000?text:null;
        }
        decide(response){
            this.requests++;
            if(response.step)this.lastStep=response.step;
            if(response.maxSteps)this.maxSteps=response.maxSteps;
            if(response.limited){
                const reason=response.stopReason||(this.failures>=3?'tool_errors':this.lastStep>=this.maxSteps?'batch':'context');
                if(reason==='output_length'){
                    if(this.outputRetries<2&&this.requests<64){this.outputRetries++;return {kind:'retry_output',reason,message:'上一步输出过长，未执行半截代码。正在拆成更小的步骤继续…',delay:0};}
                    return {kind:'pause',message:'模型连续输出过长，已保留任务和修改记录，没有执行半截代码。可以继续完成；不需要重新描述全部需求。',resumable:true};
                }
                if(reason==='upstream_interrupted'){
                    if(this.interruptionRetries<2&&this.requests<64){this.interruptionRetries++;return {kind:'retry_output',reason,message:'模型服务暂时中断，正在保留进度重试…',delay:this.interruptionRetries*1000};}
                    return {kind:'pause',message:'模型服务连续中断，进度已保留。稍后可继续完成。',resumable:true};
                }
                if(['model_refusal','invalid_response'].includes(reason))return {kind:'pause',message:response.message||'模型没有完成这一步，未执行。',resumable:false};
                if(reason==='incomplete_unknown')return {kind:'pause',message:'模型没有返回完整结果，未执行这一步，任务已保留。旧后台没有提供中断原因，无法区分输出过长、服务中断或拒绝；更新后台后才能准确判断并自动重试。',resumable:true};
                if(reason==='tool_errors')return {kind:'pause',message:'操作连续失败，已保留进度。具体原因：'+(this.lastError||'请查看上面的工具结果'),resumable:true};
                if(['context','session_expired'].includes(reason)&&this.rollovers<2&&this.requests<64)return {kind:'compact',expired:reason==='session_expired'};
                if(reason==='session_expired')return {kind:'pause',message:'对话连接多次失效，已保留任务和修改记录。请检查本机 AI 服务后继续完成。',resumable:true};
                if(reason==='batch'&&this.batch<3&&this.requests<64){this.batch++;this.lastStep=0;return {kind:'continue'};}
                return {kind:'pause',message:'这一轮任务还没完成，进度和已经核验的修改都保留了。可以继续完成。',resumable:true};
            }
            if(this.requests>=64)return {kind:'pause',message:'已完成这一段处理，进度保留。可以继续完成。',resumable:true};
            if(!response.calls.length&&this.pending.size)return {kind:'continue',verification:true};
            return {kind:response.calls.length?'tools':'done'};
        }
    }
    const api={Task};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.AgentTask=api;
})(typeof globalThis!=='undefined'?globalThis:this);
