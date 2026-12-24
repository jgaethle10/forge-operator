// Synthetic planner only. No host input, model API, network or authentication.
export function createPlanner({sandbox,provider,timeoutMs=2000}) {
  if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>60000)throw Error('invalid_timeout');
  let active=null;
  const expected=o=>!o.opened?'open':!o.titleSet?'fill':o.scroll!==100?'scroll':!o.finished?'finish':null;
  const observation=v=>Object.freeze({epoch:v.epoch,frame:v.frame,opened:v.app.opened,titleSet:!!v.app.title,scroll:v.app.scroll,finished:v.app.finished});
  const same=(a,b)=>Object.keys(a).every(k=>a[k]===b[k]);
  return Object.freeze({
    cancel(){const a=active;if(a){active=null;a.interrupt('cancelled');}},
    async step(){
      if(active)return {status:'busy'};
      const initial=sandbox.snapshot();
      if(!initial.active)return {status:'inactive'};
      if(initial.pending)return {status:'pending_exists'};
      const seen=observation(initial),kind=expected(seen);
      if(!kind)return {status:'complete'};
      const controller=new AbortController();
      const deadline=performance.now()+timeoutMs;
      let resolveInterrupt;
      const interrupted=new Promise(resolve=>{resolveInterrupt=resolve;});
      const a={reason:null,timer:null,interrupt(reason){if(a.reason!==null)return;a.reason=reason;clearTimeout(a.timer);resolveInterrupt({status:reason});controller.abort();}};
      active=a;
      a.timer=setTimeout(()=>a.interrupt('timeout'),timeoutMs);
      try{
        // Attach both handlers even if the provider ignores cancellation and settles late.
        const result=Promise.resolve(provider(seen,()=>active!==a||a.reason!==null,controller.signal)).then(reply=>({reply}),()=>({status:'provider_error'}));
        const outcome=await Promise.race([result,interrupted]);
        if(a.reason!==null)return {status:a.reason};
        if(active!==a)return {status:'cancelled'};
        if(performance.now()>=deadline){a.interrupt('timeout');return {status:'timeout'};}
        if(outcome.status)return {status:outcome.status};
        const reply=outcome.reply;
        const latest=sandbox.snapshot();
        if(!latest.active||!same(seen,observation(latest))||latest.pending)return {status:'stale'};
        if(!reply||typeof reply!=='object'||Array.isArray(reply)||Object.keys(reply).sort().join(',')!=='epoch,frame,kind'||reply.epoch!==seen.epoch||reply.frame!==seen.frame||reply.kind!==kind)return {status:'rejected'};
        const ticket=sandbox.propose();
        if(!ticket||ticket.kind!==kind||ticket.epoch!==seen.epoch||ticket.frame!==seen.frame)return {status:'adapter_mismatch'};
        return {status:'proposed',ticket};
      }catch{
        return {status:a.reason??'provider_error'};
      }finally{
        clearTimeout(a.timer);
        if(active===a)active=null;
      }
    }
  });
}
export async function mockProvider(o,cancelled){
  if(cancelled())return null;
  const kind=!o.opened?'open':!o.titleSet?'fill':o.scroll!==100?'scroll':!o.finished?'finish':null;
  return {epoch:o.epoch,frame:o.frame,kind};
}
