// Owner-invoked historical evaluation, NOT a durable research-goal dispatcher.
// No goal store, publishing adapter, scheduler, or production trust mutation.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {assessGravityDraftEvidence,gravityExtractiveReviewPrompt} from './gravity-draft-quality.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
const fail=s=>{throw Error(s)};
function dir(p){
 if(!path.isAbsolute(p)||path.resolve(p)!==p||fs.realpathSync(p)!==p)fail('private_directory_required');
 const s=fs.lstatSync(p);
 if(!s.isDirectory()||s.uid!==process.getuid()||(s.mode&0o077))fail('private_directory_required');
 return p;
}
function read(p,max){
 dir(path.dirname(p));
 const fd=fs.openSync(p,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{const s=fs.fstatSync(fd);if(!s.isFile()||s.nlink!==1||s.uid!==process.getuid()||(s.mode&0o077)||s.size>max)fail('private_input_required');
 const b=fs.readFileSync(fd);if(b.length>max)fail('input_over_budget');return b.toString('utf8');}finally{fs.closeSync(fd);}
}
function save(p,v){
 const fd=fs.openSync(p,'wx',0o600);
 try{fs.writeFileSync(fd,JSON.stringify(v)+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
 const d=fs.openSync(path.dirname(p),'r');try{fs.fsyncSync(d);}finally{fs.closeSync(d);}
}
async function json(response){
 if(!response.ok||!response.body?.getReader)fail('gateway_unavailable');
 const reader=response.body.getReader();const chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>256*1024)fail('gateway_response_over_budget');chunks.push(Buffer.from(value));}return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
 finally{await reader.cancel().catch(()=>{});}
}
export function resolveGravityBenchmarkToken(){
 const found=new Set();
 for(const name of fs.readdirSync('/proc')){
  if(!/^\d+$/.test(name))continue;
  try{
   const p='/proc/'+name;
   if(fs.statSync(p).uid!==process.getuid())continue;
   const args=fs.readFileSync(p+'/cmdline','utf8').split('\0');
   if(!args.some(a=>a.endsWith('inference-gateway-runner.mjs')))continue;
   const i=args.indexOf('--control-token-file');
   if(i>=0&&args[i+1])found.add(args[i+1]);
   else for(const e of fs.readFileSync(p+'/environ','utf8').split('\0'))if(e.startsWith('RAVEN_INFERENCE_GATEWAY_TOKEN_FILE='))found.add(e.slice('RAVEN_INFERENCE_GATEWAY_TOKEN_FILE='.length));
  }catch{}
 }
 if(found.size!==1)fail('unique_gateway_binding_required');
 return [...found][0];
}
export async function runGravityHistoricalBenchmark({root,tokenFile,authorizeOne=false,expectedBaselineSha,fetchImpl=globalThis.fetch}={}){
 if(authorizeOne!==true||!/^[a-f0-9]{64}$/.test(expectedBaselineSha||''))fail('explicit_one_experiment_and_baseline_digest_required');
 dir(root);const review=dir(path.join(root,'review')),radar=dir(path.join(root,'radar'));
 const names=fs.readdirSync(review).filter(n=>/^[a-f0-9]{64}\.draft\.json$/.test(n));
 if(names.length!==1)fail('unique_baseline_draft_required');
 const draft=JSON.parse(read(path.join(review,names[0]),512*1024));
 const stem=hash(draft.attempt_key||'');
 const intent=JSON.parse(read(path.join(review,stem+'.intent.json'),16384));
 const research=JSON.parse(read(path.join(radar,'editorial-research-packets.json'),512*1024));
 const packets=research.packets.filter(p=>'gravity-'+p.packet_id===draft.goal_key);
 if(packets.length!==1)fail('unique_baseline_packet_required');
 const packet=packets[0],packetSha=hash(JSON.stringify(packet));
 if(names[0]!==stem+'.draft.json'||draft.schema!=='evercraft.gravity.local-review-draft.v1'||intent.schema!=='evercraft.gravity.local-review-intent.v1'||
    draft.packet_sha256!==packetSha||intent.packet_sha256!==packetSha||intent.goal_key!==draft.goal_key||intent.attempt_key!==draft.attempt_key||
    intent.request_id!=='gravity:'+stem||draft.request_id!==intent.request_id||intent.prompt_sha256!==draft.prompt_sha256||
    draft.output_sha256!==expectedBaselineSha||typeof draft.untrusted_model_draft!=='string'||hash(draft.untrusted_model_draft)!==expectedBaselineSha||
    draft.model!=='qwen2.5:1.5b'||!/^sha256:[a-f0-9]{64}$/.test(draft.provider_receipt||'')||
    draft.independent_claim_verification!==false||draft.publication_authority!==false||packet.publication_authority!==false||
    packet.excerpts.length!==8)fail('historical_baseline_binding_invalid');
 const input=gravityExtractiveReviewPrompt(packet);
 if(input.length>40000)fail('prompt_over_budget');
 const key=hash(JSON.stringify([packetSha,expectedBaselineSha,'structured-extractive-v1']));
 const token=read(tokenFile,4096).trim();
 if(!/^[A-Za-z0-9._~-]{32,512}$/.test(token))fail('private_token_required');
 const out=path.join(root,'quality-benchmark');
 try{fs.mkdirSync(out,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}dir(out);
 const requestId='gravity-benchmark:'+key;
 const request=async(route,body)=>json(await fetchImpl('http://127.0.0.1:4322'+route,{
  method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(body?120000:5000),
  headers:{authorization:'Bearer '+token,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}));
 const health=await request('/health');
 if(health.ok!==true||health.service!=='raven-inference-gateway'||health.provider!=='ollama'||health.model!==draft.model||health.loopback_only!==true||health.local_only_constraint_supported!==true||health.external_side_effects_authorized!==false)fail('local_gateway_not_admitted');
 const meta={schema:'evercraft.gravity.historical-benchmark.v1',experiment_key:key,request_id:requestId,baseline_output_sha256:expectedBaselineSha,baseline_provider_receipt:draft.provider_receipt,packet_sha256:packetSha,excerpt_count:8,model:draft.model,model_weight_identity_verified:false,prompt_sha256:hash(input),independent_claim_verification:false,publication_authority:false,goal_store_mutated:false};
 // Exclusive durable intent: even a timeout cannot justify retrying this arm.
 save(path.join(out,key+'.intent.json'),meta);
 const result=await request('/v1/infer',{schema:'evercraft.raven.inference.request.v1',request_id:requestId,role:'towi-gravity-source-review',input,constraints:{internal_analysis_only:true,no_external_actions:true,no_credential_return:true,local_only:true}});
 if(result.status!=='completed'||result.provider!=='ollama'||result.model!==draft.model||result.base44_used!==false||result.external_side_effects_authorized!==false||!/^sha256:[a-f0-9]{64}$/.test(result.provider_receipt||'')||typeof result.text!=='string'||!result.text.trim()||result.text.length>50000)fail('benchmark_result_not_admitted');
 const quality=assessGravityDraftEvidence(packet,result.text);
 const receipt={...meta,provider_receipt:result.provider_receipt,output_sha256:hash(result.text),output_characters:result.text.length,quality,baseline_under_new_contract:assessGravityDraftEvidence(packet,draft.untrusted_model_draft),semantic_accuracy_measured:false,automatic_replay_allowed:false};
 save(path.join(out,key+'.result.json'),{...receipt,untrusted_model_draft:result.text});
 return receipt;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [root,digest,permit]=process.argv.slice(2);
 if(permit!=='--authorize-one-local-experiment'||process.argv.length!==5)fail('usage: root baseline-output-sha256 --authorize-one-local-experiment');
 try{const receipt=await runGravityHistoricalBenchmark({root,expectedBaselineSha:digest,authorizeOne:true,tokenFile:resolveGravityBenchmarkToken()});console.log(JSON.stringify(receipt,null,2));}
 catch(e){console.error('BENCHMARK_HOLD:',e.code==='EEXIST'?'intent_or_result_already_exists':e.message);process.exitCode=1;}
}
