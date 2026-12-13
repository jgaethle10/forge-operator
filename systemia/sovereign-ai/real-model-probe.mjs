import { randomBytes, createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { evaluate } from './preflight.mjs';
import { startRavenInferenceGateway } from '../raven/inference-gateway.mjs';
import assert from 'node:assert/strict';

// Operator must independently establish a disposable host and OS-level egress denial.
// This probe is deliberately not an installer or network-isolation attestation.
const [confirmation, model, digest, ...extra] = process.argv.slice(2);
const origin = 'http://127.0.0.1:11434';
const config = evaluate({platform:process.platform,architecture:process.arch,nodeVersion:process.version,provider:'ollama',model,origin});
if (confirmation !== '--confirm-disposable-offline-lab' || extra.length ||
    !config.passed || !/^(?:sha256:)?[0-9a-f]{64}$/.test(digest ?? '') ||
    /(?:cloud|remote)(?:$|[-:])/i.test(model)) {
  console.error('Usage: node real-model-probe.mjs --confirm-disposable-offline-lab MODEL EXACT_SHA256_DIGEST');
  process.exit(2);
}
const expectedDigest = digest.replace(/^sha256:/,'');
const allowed = new Map([[origin+'/api/tags','GET'],[origin+'/api/generate','POST']]);
let inferenceCalls=0;
async function boundedFetch(url, init={}) {
  const method = init.method ?? 'GET';
  if (allowed.get(url) !== method) throw new Error('lab_provider_route_denied');
  if (method==='POST' && ++inferenceCalls !== 1) throw new Error('lab_prompt_budget_exhausted');
  const signals = [AbortSignal.timeout(120000)];
  if(init.signal) signals.push(init.signal);
  return fetch(url,{...init,redirect:'error',signal:AbortSignal.any(signals)});
}
const token=randomBytes(32).toString('hex');
let gateway;
async function post(route,body,authorize=true) {
  const headers={'content-type':'application/json'};
  if(authorize) headers.authorization='Bearer '+token;
  const response=await fetch(gateway.url+route,{method:'POST',headers,body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(125000)});
  return {status:response.status,body:await response.json()};
}
async function verifyDigest() {
  const r=await boundedFetch(origin+'/api/tags');
  assert.equal(r.status,200);
  const body=await r.json();
  const matches=(Array.isArray(body.models)?body.models:[]).filter(row=>row.name===model||row.model===model);
  assert.equal(matches.length,1);
  assert.equal(String(matches[0].digest??'').replace(/^sha256:/,''),expectedDigest);
}
try {
  await verifyDigest();
  gateway=await startRavenInferenceGateway({host:'127.0.0.1',port:0,controlToken:token,provider:'ollama',model,ollamaOrigin:origin,fetchImpl:boundedFetch});
  const validate={schema:'evercraft.raven.inference-validation.request.v1'};
  assert.equal((await post('/v1/validate',validate,false)).status,401);
  const validation=await post('/v1/validate',validate);
  assert.equal(validation.status,200);assert.equal(validation.body.prompt_sent,false);
  const prompt='Reply with a short greeting for an isolated software acceptance experiment.';
  const start=performance.now();
  const result=await post('/v1/infer',{schema:'evercraft.raven.inference.request.v1',request_id:'sovereign-lab-'+randomBytes(8).toString('hex'),role:'qa',input:prompt,constraints:{internal_analysis_only:true,no_external_actions:true,no_credential_return:true,local_only:true}});
  const elapsedMs=Math.round(performance.now()-start);
  assert.equal(result.status,200);assert.equal(result.body.status,'completed');
  assert.equal(result.body.provider,'ollama');assert.equal(result.body.model,model);
  assert.equal(result.body.external_side_effects_authorized,false);
  assert.ok(typeof result.body.text==='string'&&result.body.text.length>0);
  assert.match(result.body.provider_receipt,/^sha256:[0-9a-f]{64}$/);
  assert.equal(inferenceCalls,1);
  await verifyDigest();
  console.log(JSON.stringify({schema:'evercraft.sovereign-ai.real-model-probe.r0',status:'passed',model,expectedDigest,elapsedMs,outputChars:result.body.text.length,outputSha256:createHash('sha256').update(result.body.text).digest('hex'),providerReceipt:result.body.provider_receipt,modelRequests:inferenceCalls,osEgressDenial:'operator_attestation_only',limitations:['model identity relies on local backend inventory','no physical isolation attestation','single request, not throughput benchmark','no factual correctness claim']},null,2));
} catch {
  console.error('Real-model probe blocked or failed; no acceptance claim.');
  process.exitCode=1;
} finally { if(gateway) await gateway.close(); }
