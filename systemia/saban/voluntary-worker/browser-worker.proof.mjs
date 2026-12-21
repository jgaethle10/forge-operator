import assert from 'node:assert/strict';
import { startVoluntaryComputeExchange } from '../voluntary-exchange.mjs';
import { createBrowserVoluntaryWorker } from './browser-worker.mjs';
import { createEvercraftVoluntaryMarketAdapter } from '../markets/evercraft-voluntary.mjs';
import { negotiateCompute } from '../compute-exchange.mjs';

// These reject before any network request or device registration.
const unapproved={exchangeEndpoint:'http://127.0.0.1:1',providerId:'held-worker',handlers:{'proof':async()=>({})},resources:{cpu_units:1,memory_mb:256,storage_gb:0}};
await assert.rejects(createBrowserVoluntaryWorker(unapproved),/explicit_compute_enrollment_consent_required/);
await assert.rejects(createBrowserVoluntaryWorker({...unapproved,enrollmentConsent:true}),/explicit_compute_proposal_policy_required/);
await assert.rejects(createBrowserVoluntaryWorker({...unapproved,enrollmentConsent:true,decideProposal:async()=>({decision:'reject'}),resources:{}}),/explicit_browser_capacity_limits_required/);
// Explicit GPU declarations must be numeric zero and an empty model list.
const approved={...unapproved,enrollmentConsent:true,decideProposal:async()=>({decision:'reject'})};
for(const invalid of [{gpu_count:-1},{gpu_count:NaN},{gpu_count:Infinity},{gpu_count:'0'},{gpu_count:null},{gpu_models:{}},{gpu_models:' '},{gpu_models:null},{gpu_models:['GPU']}]){
  await assert.rejects(createBrowserVoluntaryWorker({...approved,resources:{...approved.resources,...invalid}}),/explicit_browser_capacity_limits_required/);
}
await assert.rejects(createBrowserVoluntaryWorker({...approved,handlers:Object.create({proof:async()=>({})})}),/at_least_one_workload_handler_required/);
// Isolated transport fault injection: no real provider or network access.
const originalFetch=globalThis.fetch;
let withdrawalAttempts=0;
let unexpectedRequests=0;
const syntheticAck={
  schema:'evercraft.saban.voluntary-withdrawal.v1',
  provider_id:'held-worker',
  withdrawn_at:'2026-01-01T00:00:00.000Z',
  new_dispatch_blocked:true,
  remote_process_stop_verified:false,
  receipt_hash:'sha256:'+'a'.repeat(64),
};
try{
  globalThis.fetch=async(url)=>{
    if(String(url).endsWith('/v1/providers/register')){
      return Response.json({provider_token:'synthetic-test-only',receipt_hash:'sha256:'+'b'.repeat(64)});
    }
    if(String(url).endsWith('/v1/providers/held-worker/withdraw')){
      withdrawalAttempts++;
      if(withdrawalAttempts===1)return Response.json({...syntheticAck,provider_id:'wrong-provider'});
      if(withdrawalAttempts===2)throw new Error('synthetic_broker_unreachable');
      return Response.json(syntheticAck);
    }
    unexpectedRequests++;
    throw new Error('unexpected_mock_request');
  };
  const faultWorker=await createBrowserVoluntaryWorker(approved);
  await assert.rejects(faultWorker.stop(),/withdrawal_acknowledgement_invalid/);
  assert.deepEqual(await faultWorker.tick(),{paused:true,withdrawn:true});
  assert.throws(()=>faultWorker.start(),/worker_withdrawn_new_enrollment_required/);
  await assert.rejects(faultWorker.stop(),/synthetic_broker_unreachable/);
  assert.deepEqual(await faultWorker.tick(),{paused:true,withdrawn:true});
  assert.throws(()=>faultWorker.start(),/worker_withdrawn_new_enrollment_required/);
  assert.deepEqual(await faultWorker.stop(),syntheticAck);
  assert.deepEqual(await faultWorker.stop(),syntheticAck);
  assert.equal(withdrawalAttempts,3);
  assert.equal(unexpectedRequests,0);
}finally{
  globalThis.fetch=originalFetch;
}

const exchange=await startVoluntaryComputeExchange({
  host:'127.0.0.1',
  port:0,
  providerOfferTtlMs:60000,
  maxLeaseSeconds:600,
});

let worker=null;
let market=null;
try{
  let cancellationStarted=false;
  let cancellationObserved=false;
  const handlers=Object.assign(Object.create({inherited:async()=>({result:'forbidden'})}),{
    'evercraft.browser.sum.v1':async({input,signal})=>{
      if(input?.waitForStop===true){
        cancellationStarted=true;
        await new Promise(resolve=>{
          // Finite fallback prevents a regression from hanging the proof.
          const timer=setTimeout(resolve,2000);
          const aborted=()=>{clearTimeout(timer);cancellationObserved=true;resolve();};
          if(signal?.aborted)aborted();
          else signal?.addEventListener('abort',aborted,{once:true});
        });
        return {result:{sum:0}};
      }
      return {
        result:{sum:(input?.numbers||[]).reduce((a,b)=>a+Number(b),0)},
        checkpoint:{step:1,state:'done'},
      };
    },
  });
  worker=await createBrowserVoluntaryWorker({
    exchangeEndpoint:exchange.endpoint,
    providerId:'browser-worker-proof',
    enrollmentConsent:true,
    resources:{
      cpu_units:2,
      memory_mb:2048,
      storage_gb:1,
    },
    economics:{zero_cost:true,hourly_usd:0},
    handlers,
    decideProposal:async()=>({decision:'accept'}),
    pollMs:20,
    heartbeatMs:500,
    pauseWhenHidden:false,
  });
  // Registration must retain only the original own-property handler.
  assert.deepEqual(worker.workload_classes,['evercraft.browser.sum.v1']);
  handlers['evercraft.browser.sum.v1']=async()=>({result:{sum:-999}});
  handlers['added-after-enrollment']=async()=>({result:'forbidden'});
  assert.deepEqual(worker.workload_classes,['evercraft.browser.sum.v1']);
  const firstPoll=worker.tick();
  const overlappingPoll=worker.tick();
  assert.equal(firstPoll,overlappingPoll,'overlapping manual polls share a single flight');
  worker.start();
  assert.equal(worker.tick(),firstPoll,'loop and manual polling share a single flight');
  await firstPoll;

  market=createEvercraftVoluntaryMarketAdapter({
    endpoint:exchange.endpoint,
    controlHeaders:exchange.controlHeaders,
    proposalPollMs:20,
    proposalTimeoutMs:3000,
  });

  const negotiation=await negotiateCompute({
    demand:{
      demand_id:'browser-proof-demand',
      workload_class:'evercraft.browser.sum.v1',
      cpu_units:1,
      memory_mb:512,
      storage_gb:0,
      duration_seconds:300,
      max_hourly_usd:0,
      max_total_usd:0,
      negotiation_level:'lease',
      prefer_zero_cost:true,
    },
    adapters:[market],
    quoteAuthority:{
      schema:'evercraft.saban.compute-authority.v1',
      approved:true,
      demand_id:'browser-proof-demand',
      allowed_markets:['evercraft-voluntary'],
    },
    leaseAuthority:{
      schema:'evercraft.saban.compute-authority.v1',
      approved:true,
      demand_id:'browser-proof-demand',
      allowed_markets:['evercraft-voluntary'],
      max_total_usd:0,
    },
  });

  assert.ok(negotiation.lease);
  assert.equal(negotiation.selected_offer.provider_id,'browser-worker-proof');
  assert.equal(negotiation.selected_offer.economics.zero_cost,true);

  const job=await market.execute({
    lease:negotiation.lease,
    workload_class:'evercraft.browser.sum.v1',
    input:{numbers:[11,13,17]},
    idempotency_key:'browser-proof-sum',
    timeoutMs:3000,
  });

  assert.equal(job.state,'completed');
  assert.equal(job.result.sum,41);
  assert.equal(job.checkpoint.step,1);
  assert.ok(job.result_receipt?.startsWith('sha256:'));

  const controlHeaders=typeof exchange.controlHeaders==='function'?exchange.controlHeaders():exchange.controlHeaders;
  const queuedResponse=await fetch(`${exchange.endpoint}/v1/control/agreements/${encodeURIComponent(negotiation.lease.agreement_id)}/jobs`,{
    method:'POST',headers:{...controlHeaders,'content-type':'application/json'},
    body:JSON.stringify({workload_class:'evercraft.browser.sum.v1',input:{waitForStop:true},idempotency_key:'browser-proof-cancel'}),
  });
  assert.equal(queuedResponse.status,201);
  const queued=await queuedResponse.json();
  const deadline=Date.now()+3000;
  while(!cancellationStarted&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(cancellationStarted,true);
  const stopping=worker.stop();
  const overlappingStop=worker.stop();
  assert.equal(cancellationObserved,true,'local abort signal precedes remote withdrawal acknowledgement');
  const withdrawal=await stopping;
  assert.deepEqual(await overlappingStop,withdrawal);
  assert.equal(withdrawal.new_dispatch_blocked,true);
  assert.equal(withdrawal.remote_process_stop_verified,false);
  const cancelledResponse=await fetch(`${exchange.endpoint}/v1/control/jobs/${encodeURIComponent(queued.job_id)}`,{headers:controlHeaders});
  assert.equal(cancelledResponse.status,200);
  assert.equal((await cancelledResponse.json()).state,'cancelled');
  assert.deepEqual(await worker.tick(),{paused:true,withdrawn:true});

  const released=await market.release({lease:negotiation.lease});
  assert.ok(released.receipt_hash?.startsWith('sha256:'));

  console.log(JSON.stringify({
    ok:true,
    schema:'evercraft.saban.browser-voluntary-worker-proof.v1',
    browser_compatible_provider_registered:true,
    explicit_enrollment_consent_required:true,
    explicit_proposal_policy_required:true,
    explicit_advertised_capacity_required:true,
    host_supplied_handler_only:true,
    inherited_handler_not_advertised:true,
    post_registration_handler_replacement_ignored:true,
    manual_and_loop_poll_single_flight:true,
    cooperative_abort_precedes_remote_withdrawal:true,
    stopped_job_cancelled_by_exchange:true,
    overlapping_stop_receipts_match:true,
    invalid_ack_and_network_failure_keep_local_worker_withdrawn:true,
    withdrawal_retry_recovers_without_reenrollment:true,
    negotiated_through_same_exchange:true,
    bounded_job_executed:true,
    result:job.result,
    checkpoint:job.checkpoint,
    result_receipt:job.result_receipt,
    release_receipt:released.receipt_hash,
  },null,2));
}finally{
  if(worker) await worker.stop();
  if(market?.close) await market.close();
  await exchange.close();
}
