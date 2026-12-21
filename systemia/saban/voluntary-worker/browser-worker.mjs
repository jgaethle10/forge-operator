const sleep=(ms)=>new Promise((resolve)=>setTimeout(resolve,ms));

async function requestJson(url,{method='GET',headers={},body=null}={}){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),5000);
  try{
    const response=await fetch(url,{
      method,
      signal:controller.signal,
      headers:{
        'content-type':'application/json',
        ...headers,
      },
      body:body==null?undefined:JSON.stringify(body),
    });
    const payload=await response.json();
    if(!response.ok) throw new Error(`${response.status}:${payload.error||'request_failed'}`);
    return payload;
  }finally{
    clearTimeout(timer);
  }
}

function detectedResources(overrides={}){
  const cpu=Number(overrides.cpu_units??0);
  const deviceMemory=0;
  return {
    cpu_units:cpu,
    memory_mb:Number(overrides.memory_mb??deviceMemory),
    storage_gb:Math.max(0,Number(overrides.storage_gb||0)),
    gpu_count:Math.max(0,Number(overrides.gpu_count||0)),
    gpu_models:Array.isArray(overrides.gpu_models)?overrides.gpu_models:[],
  };
}

export async function createBrowserVoluntaryWorker({
  exchangeEndpoint,
  providerId,
  handlers,
  resources={},
  economics={zero_cost:true,hourly_usd:0},
  enrollmentConsent=false,
  decideProposal,
  pollMs=1000,
  heartbeatMs=30000,
  pauseWhenHidden=true,
  admissionToken='',
}={}){
  // An interactive owner-approved enrollment must explicitly opt in before
  // any device metadata is transmitted. Proposal authority is never inferred.
  if(enrollmentConsent!==true) throw new Error('explicit_compute_enrollment_consent_required');
  if(typeof decideProposal!=='function') throw new Error('explicit_compute_proposal_policy_required');
  const base=String(exchangeEndpoint||'').replace(/\/$/,'');
  if(!base) throw new Error('exchangeEndpoint_required');
  if(!providerId) throw new Error('providerId_required');
  if(!handlers||typeof handlers!=='object'||!Object.keys(handlers).length){
    throw new Error('at_least_one_workload_handler_required');
  }
  // Freeze the registered own-property workload set for this enrollment.
  const registeredHandlers=new Map(Object.entries(handlers));
  for(const [workload,handler] of registeredHandlers){
    if(typeof handler!=='function') throw new Error(`invalid_handler:${workload}`);
  }

  // Capacity is an offered limit, not unrestricted access to this machine.
  // Never advertise automatically detected full-device capacity for enrollment.
  if(!Number.isFinite(resources.cpu_units)||resources.cpu_units<=0||
     !Number.isFinite(resources.memory_mb)||resources.memory_mb<=0||
     !Number.isFinite(resources.storage_gb)||resources.storage_gb<0||
     (resources.gpu_count!==undefined&&resources.gpu_count!==0)||
     (resources.gpu_models!==undefined&&(!Array.isArray(resources.gpu_models)||resources.gpu_models.length!==0)))
    throw new Error('explicit_browser_capacity_limits_required');
  const registration=await requestJson(`${base}/v1/providers/register`,{
    method:'POST',
    headers:admissionToken
      ? {'x-evercraft-provider-admission':String(admissionToken)}
      : {},
    body:{
      provider_id:providerId,
      resources:detectedResources(resources),
      workload_classes:Array.from(registeredHandlers.keys()),
      economics,
      trust:{uptime_7d:0,attested:false},
      terms_ref:'evercraft-browser-voluntary-worker-v1',
    },
  });
  const headers={authorization:`Bearer ${registration.provider_token}`};
  let running=false,withdrawn=false,withdrawReceipt=null;
  let loopPromise=null;
  let activeTick=null;
  let withdrawalInFlight=null;
  const shutdownController=new AbortController();
  let lastHeartbeat=0;
  const seenProposals=new Set();
  const seenJobs=new Set();

  const heartbeat=async()=>{
    const result=await requestJson(
      `${base}/v1/providers/${encodeURIComponent(providerId)}/heartbeat`,
      {method:'POST',headers,body:{}}
    );
    lastHeartbeat=Date.now();
    return result;
  };

  const handleProposal=async()=>{
    const result=await requestJson(
      `${base}/v1/providers/${encodeURIComponent(providerId)}/proposals`,
      {headers}
    );
    if(withdrawn)return null;
    const proposal=(result.proposals||[]).find((row)=>!seenProposals.has(row.proposal_id));
    if(!proposal) return null;
    seenProposals.add(proposal.proposal_id);
    if(!registeredHandlers.has(proposal.terms?.workload_class)){
      return requestJson(
        `${base}/v1/providers/${encodeURIComponent(providerId)}/proposals/${encodeURIComponent(proposal.proposal_id)}/respond`,
        {
          method:'POST',
          headers,
          body:{decision:'reject',reason:'workload_handler_not_registered'},
        }
      );
    }
    const decision=await decideProposal(structuredClone(proposal));
    if(withdrawn)return null;
    const allowed=new Set(['accept','counter','reject']);
    if(!allowed.has(String(decision?.decision||''))){
      throw new Error('proposal_decision_invalid');
    }
    return requestJson(
      `${base}/v1/providers/${encodeURIComponent(providerId)}/proposals/${encodeURIComponent(proposal.proposal_id)}/respond`,
      {
        method:'POST',
        headers,
        body:{
          decision:decision.decision,
          counter_terms:decision.counter_terms||null,
          reason:decision.reason||null,
        },
      }
    );
  };

  const handleJob=async()=>{
    const result=await requestJson(
      `${base}/v1/providers/${encodeURIComponent(providerId)}/jobs/next`,
      {headers}
    );
    if(withdrawn||shouldPause())return null;
    const job=result.job;
    if(!job||seenJobs.has(job.job_id)) return null;
    seenJobs.add(job.job_id);
    const handler=registeredHandlers.get(job.workload_class);
    if(typeof handler!=='function'){
      return requestJson(
        `${base}/v1/providers/${encodeURIComponent(providerId)}/jobs/${encodeURIComponent(job.job_id)}/result`,
        {
          method:'POST',
          headers,
          body:{
            ok:false,
            error:'workload_handler_not_registered',
            delivery_id:job.delivery_id,
          },
        }
      );
    }
    try{
      const output=await handler({
        input:structuredClone(job.input),
        checkpoint:structuredClone(job.checkpoint),
        job_id:job.job_id,
        agreement_id:job.agreement_id,
        signal:shutdownController.signal,
      });
      if(withdrawn)return null;
      return requestJson(
        `${base}/v1/providers/${encodeURIComponent(providerId)}/jobs/${encodeURIComponent(job.job_id)}/result`,
        {
          method:'POST',
          headers,
          body:{
            ok:true,
            result:output?.result??output??null,
            checkpoint:output?.checkpoint??null,
            delivery_id:job.delivery_id,
          },
        }
      );
    }catch(error){
      if(withdrawn)return null;
      return requestJson(
        `${base}/v1/providers/${encodeURIComponent(providerId)}/jobs/${encodeURIComponent(job.job_id)}/result`,
        {
          method:'POST',
          headers,
          body:{
            ok:false,
            error:String(error?.message||error),
            delivery_id:job.delivery_id,
          },
        }
      );
    }
  };

  const shouldPause=()=>Boolean(
    pauseWhenHidden&&globalThis.document?.visibilityState==='hidden'
  );

  const runTick=async()=>{
    if(withdrawn)return {paused:true,withdrawn:true};
    if(Date.now()-lastHeartbeat>=heartbeatMs) await heartbeat();
    if(withdrawn||shouldPause()) return {paused:true};
    const proposal=await handleProposal();
    if(withdrawn||shouldPause())return {paused:true};
    const job=await handleJob();
    return {paused:false,proposal:Boolean(proposal),job:Boolean(job)};
  };

  // The foreground/manual API and resident loop share one in-flight poll.
  const tick=()=>{
    if(withdrawn)return Promise.resolve({paused:true,withdrawn:true});
    if(activeTick)return activeTick;
    activeTick=runTick().finally(()=>{activeTick=null;});
    return activeTick;
  };

  const loop=async()=>{
    while(running){
      try{await tick();}catch(error){
        globalThis.console?.warn?.('Evercraft voluntary worker tick failed',error);
      }
      await sleep(Math.max(250,pollMs));
    }
  };

  return {
    schema:'evercraft.browser-voluntary-worker.v1',
    provider_id:providerId,
    registration_receipt:registration.receipt_hash,
    workload_classes:Array.from(registeredHandlers.keys()),
    resources:detectedResources(resources),
    tick,
    start(){
      if(withdrawn)throw Error('worker_withdrawn_new_enrollment_required');
      if(running) return loopPromise;
      running=true;
      loopPromise=loop();
      return loopPromise;
    },
    async stop(){
      running=false;withdrawn=true;
      // Signal local cooperative cancellation before attempting remote withdrawal.
      // Non-cooperative handlers may still drain; this is not process termination.
      shutdownController.abort();
      // Do not claim remote withdrawal if the network request fails.
      if(!withdrawReceipt){
        if(!withdrawalInFlight){
          withdrawalInFlight=requestJson(`${base}/v1/providers/${encodeURIComponent(providerId)}/withdraw`,{method:'POST',headers,body:{}})
            .then(receipt=>{
              if(receipt?.provider_id!==providerId||receipt.new_dispatch_blocked!==true||
                 typeof receipt.receipt_hash!=='string'||!/^sha256:[0-9a-f]{64}$/.test(receipt.receipt_hash))
                throw Error('withdrawal_acknowledgement_invalid');
              withdrawReceipt=receipt;
              return receipt;
            }).finally(()=>{withdrawalInFlight=null;});
        }
        await withdrawalInFlight;
      }
      await loopPromise;
      // Manual ticks may exist even when start() was never called.
      if(activeTick)await activeTick.catch(()=>{});
      loopPromise=null;
      return withdrawReceipt;
    },
  };
}
