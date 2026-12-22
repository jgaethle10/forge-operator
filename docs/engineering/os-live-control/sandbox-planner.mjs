// Synthetic structured observation only. No pixels, model API, host input or authentication.
export function createPlanner({sandbox,provider}) {
  let generation=0,busy=false;
  const expected=o=>!o.opened?'open':!o.titleSet?'fill':o.scroll!==100?'scroll':!o.finished?'finish':null;
  const observation=v=>Object.freeze({epoch:v.epoch,frame:v.frame,opened:v.app.opened,titleSet:!!v.app.title,scroll:v.app.scroll,finished:v.app.finished});
  const same=(a,b)=>Object.keys(a).every(k=>a[k]===b[k]);
  return Object.freeze({
    cancel(){generation++;busy=false;},
    async step(){
      if(busy)return {status:'busy'};
      const initial=sandbox.snapshot();
      if(!initial.active)return {status:'inactive'};
      if(initial.pending)return {status:'pending_exists'};
      const seen=observation(initial),kind=expected(seen);
      if(!kind)return {status:'complete'};
      const token=++generation;busy=true;
      try{
        const reply=await provider(seen,()=>token!==generation);
        if(token!==generation)return {status:'cancelled'};
        const latest=sandbox.snapshot();
        if(!latest.active||!same(seen,observation(latest))||latest.pending)return {status:'stale'};
        if(!reply||typeof reply!=='object'||Array.isArray(reply)||Object.keys(reply).sort().join(',')!=='epoch,frame,kind'||reply.epoch!==seen.epoch||reply.frame!==seen.frame||reply.kind!==kind)return {status:'rejected'};
        const ticket=sandbox.propose();
        if(!ticket||ticket.kind!==kind||ticket.epoch!==seen.epoch||ticket.frame!==seen.frame)return {status:'adapter_mismatch'};
        return {status:'proposed',ticket};
      }catch{
        return {status:token!==generation?'cancelled':'provider_error'};
      }finally{
        if(token===generation)busy=false;
      }
    }
  });
}
export async function mockProvider(o,cancelled){
  if(cancelled())return null;
  const kind=!o.opened?'open':!o.titleSet?'fill':o.scroll!==100?'scroll':!o.finished?'finish':null;
  return {epoch:o.epoch,frame:o.frame,kind};
}
