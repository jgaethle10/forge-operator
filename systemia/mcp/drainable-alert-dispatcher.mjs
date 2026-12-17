// Shared in-process drain contract. Not a cross-process lease.
export function createDrainableAlertDispatcher({enabled,runBatch,intervalMs=60000}){
 let quiesced=false,active=null,timer=null;
 async function dispatch(){
  if(quiesced)return {state:'QUIESCED'};
  if(!enabled)return {state:'NOT_CONFIGURED'};
  if(active)return {state:'BUSY'};
  // Defer the batch until active is assigned, including synchronous failure.
  const batch=Promise.resolve().then(()=>runBatch(()=>!quiesced));
  active=batch;
  try{return await batch;}
  finally{if(active===batch)active=null;}
 }
 function stop(){if(timer)clearInterval(timer);timer=null;}
 async function quiesce(){
  quiesced=true;stop();
  // Settlement, not successful delivery, is the drain criterion.
  if(active)await active.catch(()=>{});
  return {dispatcher_drained:true,dispatcher_restart_allowed:false};
 }
 return {get enabled(){return enabled&&!quiesced;},dispatch,quiesce,stop,start(){
  if(!enabled||quiesced||timer)return;
  timer=setInterval(()=>{void dispatch().catch(()=>{});},Math.max(5000,intervalMs));timer.unref?.();
 }};
}
