// Existing company heartbeat adapter. Owner opt-in, private synthetic development memory.
// No customer data, public output, dispatch, code edits, or independent scheduler.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const schema='evercraft.systemia.internal-ops.continuity.v1';
const hash=s=>createHash('sha256').update(s).digest('hex');
function privateDir(p){
 fs.mkdirSync(p,{recursive:true,mode:0o700});
 const st=fs.lstatSync(p);
 if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077)!==0||st.uid!==process.getuid())throw Error('private_directory_required');
}
function read(p){
 if(!fs.existsSync(p))return null;
 const st=fs.lstatSync(p);
 if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o077)!==0||st.uid!==process.getuid()||st.size>262144)throw Error('unsafe_memory');
 return JSON.parse(fs.readFileSync(p,'utf8'));
}
function write(p,obj){
 const tmp=p+'.'+randomBytes(6).toString('hex')+'.tmp';
 try{fs.writeFileSync(tmp,JSON.stringify(obj,null,2)+'\n',{flag:'wx',mode:0o600});fs.renameSync(tmp,p);}
 finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
}
function child(spawn,script,timeout){
 const p=spawn(process.execPath,[script],{timeout,maxBuffer:65536,encoding:'utf8',stdio:['ignore','pipe','pipe'],env:{PATH:process.env.PATH||'/usr/bin:/bin',HOME:process.env.HOME||'',NODE_NO_WARNINGS:'1',...(path.basename(script)==='owned-model-lease.mjs'?{SYSTEMIA_INTERNAL_OPS_ON_DEMAND_MODEL:'true'}:{}),...(['local-review.mjs','owned-model-lease.mjs'].includes(path.basename(script))&&process.env.SYSTEMIA_INTERNAL_OPS_MODEL_KEY_FILE?{SYSTEMIA_INTERNAL_OPS_MODEL_KEY_FILE:process.env.SYSTEMIA_INTERNAL_OPS_MODEL_KEY_FILE}:{})}});
 if(p.status!==0||p.error){
  const reason=String(p.stderr||'').trim();
  const safe=new Set(['lease_not_admitted','lease_memory_held','lease_busy','lease_port_occupied','lease_private_root_held','lease_model_integrity_held','lease_asset_held','lease_interrupted','lease_readiness_held','lease_auth_held','lease_cleanup_held','lease_held','model_key_not_admitted','model_route_denied','model_request_timeout','model_transport_held','model_auth_held','model_http_held','model_answer_incomplete','local_review_invalid','llama_model_missing','llama_model_validation_failed','llama_inference_failed','llama_output_missing']);
  throw Error(p.error?.code==='ETIMEDOUT'?'bounded_worker_timeout':safe.has(reason)?reason:'bounded_worker_held');
 }
 return JSON.parse(String(p.stdout).trim());
}
function publicSummary(m,state){
 return {state,source_fingerprint:m.fingerprint,simulator_status:m.proof?.status||'not_run',simulator_proof_this_tick:state!=='duplicate_tick'&&m.proof_tick===m.tick,
  ai_status:m.ai?.status||'not_run',ai_hold_reason:m.ai?.reason||null,ai_review_this_tick:state!=='duplicate_tick'&&m.ai_tick===m.tick,
  memory_records:m.history.length,private_customer_data_access:false,execution_authorized:false,publication_authorized:false};
}
export function runInternalOpsContinuity({enabled=false,allowAI=false,root,outDir,now=new Date(),spawn=spawnSync}={}){
 if(!enabled)return {state:'not_admitted',execution_authorized:false};
 try{
  const out=path.resolve(outDir),repo=path.resolve(root);
  if(path.basename(out)!=='kaidance-company-heartbeat'||out===repo||out.startsWith(repo+path.sep))throw Error('private_heartbeat_root_required');
  privateDir(out);const dir=path.join(out,'internal-ops');privateDir(dir);
  const file=path.join(dir,'memory.json'),previous=read(file);
  const tick=Math.floor(new Date(now).getTime()/300000);
  if(!Number.isSafeInteger(tick)||previous&&(previous.schema!==schema||!Number.isSafeInteger(previous.tick)||!Array.isArray(previous.history)||previous.tick>tick))throw Error('invalid_memory');
  if(previous?.tick===tick)return publicSummary(previous,'duplicate_tick');
  const base=path.join(repo,'systemia/internal-ops/decision-lab');
  const files=['index.html','source-proof.mjs','local-review.mjs','continuity.mjs','owned-model-lease.mjs'];
  const fingerprint=hash(files.map(f=>f+':'+hash(fs.readFileSync(path.join(base,f)))).join('\n'));
  const changed=previous?.fingerprint!==fingerprint;
  const m={schema,tick,fingerprint,proof:previous?.proof||null,proof_tick:previous?.proof_tick??null,
   ai:previous?.ai||null,ai_tick:previous?.ai_tick??null,history:previous?.history||[]};
  if(changed||m.proof_tick===null||tick-m.proof_tick>=12){
   m.proof_tick=tick;
   try{const p=child(spawn,path.join(base,'source-proof.mjs'),10000);
    if(p.status!=='passed'||p.source_sha256!==hash(fs.readFileSync(path.join(base,'index.html')))||!Array.isArray(p.checks)||p.checks.length!==6)throw Error('proof_invalid');
    m.proof={status:'passed',source_sha256:p.source_sha256,checks:p.checks};
   }catch{m.proof={status:'held'};}
  }
  if(!allowAI){m.ai={status:'not_admitted'};m.ai_tick=null;}
  else if(m.proof?.status==='passed'&&(changed||m.ai_tick===null||tick-m.ai_tick>=12)){
   m.ai_tick=tick;
   try{const leased=process.env.SYSTEMIA_INTERNAL_OPS_ON_DEMAND_MODEL==='true';
    const a=child(spawn,path.join(base,leased?'owned-model-lease.mjs':'local-review.mjs'),leased?165000:90000);
    if(a.schema!=='evercraft.systemia.internal-ops.local-review.v1'||a.synthetic_only!==true||a.provider!=='llama.cpp'||typeof a.advice!=='string'||a.advice.length>4000||hash(a.advice)!==a.advice_sha256||!/^sha256:[a-f0-9]{64}$/.test(a.receipt))throw Error('invalid_review');
    m.ai={status:'completed',model:a.model,receipt:a.receipt,advice:a.advice};
   }catch(e){const safe=new Set(['lease_not_admitted','lease_memory_held','lease_busy','lease_port_occupied','lease_private_root_held','lease_model_integrity_held','lease_asset_held','lease_interrupted','lease_readiness_held','lease_auth_held','lease_cleanup_held','lease_held','model_key_not_admitted','model_route_denied','model_request_timeout','model_transport_held','model_auth_held','model_http_held','model_answer_incomplete','local_review_invalid','llama_model_missing','llama_model_validation_failed','llama_inference_failed','llama_output_missing','invalid_review','bounded_worker_timeout','bounded_worker_held']);m.ai={status:'held',reason:safe.has(e?.message)?e.message:'local_review_held'};}
  }else if(m.proof?.status!=='passed'){m.ai={status:'held_simulator_proof'};}
  m.history=[...m.history,{tick,fingerprint,proof:m.proof?.status,ai:m.ai?.status,proof_attempted:m.proof_tick===tick,ai_attempted:m.ai_tick===tick}].slice(-288);
  write(file,m);
  return publicSummary(m,'reconciled');
 }catch{return {state:'held',reason:'internal_ops_private_continuity_held',execution_authorized:false,publication_authorized:false};}
}
