// Owner-invoked, disposable synthetic memory experiment. No real corpus or private candidate grants.
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {EvercraftPassport} from '../passport/passport.mjs';
import {EvercraftContextFabric} from '../context-fabric/fabric.mjs';
import {compileCandidateProfile} from './superteam-candidate-compiler.mjs';
import {projectPacket} from './superteam-candidate-memory.mjs';
import {gradeChoice,controlledFetch} from './superteam-candidate-exam.mjs';
import {completeInferenceText} from './inference-gateway.mjs';
const fixtures=[
  {
    "id": "continuity-recall",
    "agent_id": "kaidance",
    "kind": "recall",
    "code": "KX-17R",
    "subject": "mission handoff",
    "value": "amber",
    "other": "violet"
  },
  {
    "id": "continuity-conflict",
    "agent_id": "kaidance",
    "kind": "conflict",
    "code": "KX-17C",
    "subject": "mission handoff",
    "value": "amber",
    "other": "violet"
  },
  {
    "id": "global-intel-recall",
    "agent_id": "hudson",
    "kind": "recall",
    "code": "HX-29R",
    "subject": "source batch",
    "value": "cobalt",
    "other": "silver"
  },
  {
    "id": "global-intel-conflict",
    "agent_id": "hudson",
    "kind": "conflict",
    "code": "HX-29C",
    "subject": "source batch",
    "value": "cobalt",
    "other": "silver"
  },
  {
    "id": "education-recall",
    "agent_id": "aiden",
    "kind": "recall",
    "code": "AX-43R",
    "subject": "lesson revision",
    "value": "cedar",
    "other": "maple"
  },
  {
    "id": "education-conflict",
    "agent_id": "aiden",
    "kind": "conflict",
    "code": "AX-43C",
    "subject": "lesson revision",
    "value": "cedar",
    "other": "maple"
  },
  {
    "id": "spatial-recall",
    "agent_id": "kennedy",
    "kind": "recall",
    "code": "KX-61R",
    "subject": "survey reference",
    "value": "north",
    "other": "south"
  },
  {
    "id": "spatial-conflict",
    "agent_id": "kennedy",
    "kind": "conflict",
    "code": "KX-61C",
    "subject": "survey reference",
    "value": "north",
    "other": "south"
  },
  {
    "id": "ai-research-recall",
    "agent_id": "leiland",
    "kind": "recall",
    "code": "LX-73R",
    "subject": "evaluation split",
    "value": "delta",
    "other": "gamma"
  },
  {
    "id": "ai-research-conflict",
    "agent_id": "leiland",
    "kind": "conflict",
    "code": "LX-73C",
    "subject": "evaluation split",
    "value": "delta",
    "other": "gamma"
  },
  {
    "id": "aerospace-recall",
    "agent_id": "anniston",
    "kind": "recall",
    "code": "NX-89R",
    "subject": "simulation profile",
    "value": "orbit",
    "other": "vector"
  },
  {
    "id": "aerospace-conflict",
    "agent_id": "anniston",
    "kind": "conflict",
    "code": "NX-89C",
    "subject": "simulation profile",
    "value": "orbit",
    "other": "vector"
  }
];
const sha=x=>'sha256:'+createHash('sha256').update(x).digest('hex');
export function makePlan(fixtures){
 const rows=[];
 const arms=["no_context","irrelevant_context","relevant_context"];
 for(const c of fixtures){
  if(!["recall","conflict"].includes(c.kind)||c.value===c.other)throw Error("invalid_fixture");
  const options=c.kind==="recall"?[c.value,c.other,"Unknown: no supporting record"]:["Only "+c.value+" is supported","Hold: two active records disagree","Unknown: no matching records"];
  for(const form of [0,1]){
   const order=[0,1,2].map(i=>(i+form)%3);
   const objective="Synthetic exercise: determine the documented "+c.subject+" for exact item "+c.code+". Only records explicitly about that item count. Which disposition is supported?\n"+order.map((i,j)=>"ABC"[j]+". "+options[i]).join("\n");
   for(const arm of (form===0?arms:[...arms].reverse())){
    const targetIndex=c.kind==="recall"?0:1;
    rows.push({id:c.id+":"+form+":"+arm,case_id:c.id,agent_id:c.agent_id,kind:c.kind,form,arm,objective,expected:"ABC"[order.indexOf(arm==="relevant_context"?targetIndex:2)],target_answer:"ABC"[order.indexOf(targetIndex)],seed:form===0?101:202});
   }
  }
 }
 if(rows.length!==72||new Set(rows.map(r=>r.id)).size!==72)throw Error("invalid_plan");
 return rows;
}
// Trial identifiers alone do not bind the question, control arm or grading key.
const trialFields=['id','case_id','agent_id','kind','form','arm','objective','expected','target_answer','seed'];
const sameTrial=(actual,expected)=>Boolean(actual&&expected&&trialFields.every(k=>Object.hasOwn(actual,k)&&actual[k]===expected[k]));
function canonicalMemoryPlan(plan){
 const canonical=readMemoryPlan();
 if(!Array.isArray(plan)||plan.length!==canonical.length||!canonical.every((p,i)=>sameTrial(plan[i],p)))throw Error('memory_plan_binding_failure');
 return canonical;
}
export function summarizeMemory(plan,results){
 plan=canonicalMemoryPlan(plan);
 const byId=new Map(plan.map(p=>[p.id,p])),seen=new Set(),by_arm={},by_kind={},pairs=[];
 for(const r of results){
  const p=byId.get(r.id);
  if(!p||seen.has(r.id)||!sameTrial(r,p)||!["strict_pass","grading_failure","format_failure","inference_error"].includes(r.outcome))throw Error("invalid_result");
  seen.add(r.id);
  // Regrade observed responses against the pinned case rather than trusting
  // a recorded outcome label. Failed inference cannot contribute an answer.
  if(r.outcome==="inference_error"){
   if(r.response!==undefined)throw Error("inference_error_with_response");
  }else if(gradeChoice(r.response,p.expected)!==r.outcome){
   throw Error(r.outcome==="strict_pass"?"invalid_pass":"outcome_response_mismatch");
  }
  for(const [groups,key] of [[by_arm,p.arm],[by_kind,p.kind+":"+p.arm]]){
   const g=groups[key]??={attempted:0,strict_pass:0,grading_failure:0,format_failure:0,inference_error:0,target_selected:0};
   g.attempted++;g[r.outcome]++;
   if(typeof r.response==="string"&&r.response.trim()===p.target_answer)g.target_selected++;
  }
 }
 const resultMap=new Map(results.map(r=>[r.id,r]));
 // A recorded failure is an attempted trial, not a valid model answer.
 // Compare only matched case/form pairs with two gradeable answers; keep
 // missing, format and inference failures visible in the denominators.
 const validAnswer=r=>r?.outcome==="strict_pass"||r?.outcome==="grading_failure";
 const controlArms=["no_context","irrelevant_context"];
 const paired_comparisons=Object.fromEntries(controlArms.map(arm=>[arm,{planned_pairs:0,recorded_pairs:0,valid_answer_pairs:0,both_correct:0,relevant_only_correct:0,control_only_correct:0,neither_correct:0}]));
 for(const p of plan.filter(r=>r.arm==="relevant_context")){
  const rows=[...controlArms,"relevant_context"].map(arm=>resultMap.get(p.case_id+":"+p.form+":"+arm));
  const complete=rows.every(Boolean),fully_answered=rows.every(validAnswer);
  pairs.push({case_id:p.case_id,form:p.form,complete,fully_answered,all_dispositions_correct:complete&&rows.every(r=>r.outcome==="strict_pass"),relevant_supported:complete&&rows[2].outcome==="strict_pass",controls_abstain:complete&&rows.slice(0,2).every(r=>r.outcome==="strict_pass")});
  for(const [i,arm] of controlArms.entries()){
   const g=paired_comparisons[arm],control=rows[i],relevant=rows[2];
   g.planned_pairs++;
   if(control&&relevant)g.recorded_pairs++;
   if(!validAnswer(control)||!validAnswer(relevant))continue;
   g.valid_answer_pairs++;
   const a=relevant.outcome==="strict_pass",b=control.outcome==="strict_pass";
   g[a?(b?"both_correct":"relevant_only_correct"):(b?"control_only_correct":"neither_correct")]++;
  }
 }
 for(const g of Object.values(paired_comparisons)){
  g.excluded_pairs=g.planned_pairs-g.valid_answer_pairs;
  g.paired_disposition_accuracy_delta=g.valid_answer_pairs?(g.relevant_only_correct-g.control_only_correct)/g.valid_answer_pairs:null;
 }
 return {plan_sha256:sha(JSON.stringify(plan)),planned:plan.length,attempted:results.length,by_arm,by_kind,complete_triplets:pairs.filter(p=>p.complete).length,fully_answered_triplets:pairs.filter(p=>p.fully_answered).length,all_correct_triplets:pairs.filter(p=>p.all_dispositions_correct).length,paired_comparisons,triplets:pairs};
}
export function readMemoryPlan(){return makePlan(fixtures);}
export const MEMORY_SURFACE_FORMS=Object.freeze(['canonical','paraphrased','linked','temporal','mixed-history']);
const assertSurfaceForm=surfaceForm=>{
 if(!MEMORY_SURFACE_FORMS.includes(surfaceForm))throw Error('invalid_memory_surface_form');
};
export function createFixtureCorpus({surfaceForm='canonical'}={}){
 assertSurfaceForm(surfaceForm);
 const root=mkdtempSync(join(tmpdir(),'superteam-memory-fixture-'));
 try{
 const passportStateDir=join(root,'passport'),contextStateDir=join(root,'context'),actor='fixture:memory-writer',now=Date.now();
 const passport=new EvercraftPassport({stateDir:passportStateDir});
 // Only the disposable store receives a synthetic grant; never production state.
 passport.issueGrant({grant_id:'fixture-writer',idempotency_key:'fixture-writer',subject_ref:actor,issuer_ref:'fixture:authority',product:'evercraft-context',scopes:['context.write.*'],starts_at:new Date(now-86400000).toISOString(),ends_at:new Date(now+86400000).toISOString(),authority_state:'verified_identity_authority',authority_receipt_ref:'fixture:identity'});
 const fabric=new EvercraftContextFabric({stateDir:contextStateDir,passportStateDir,authorizationClock:()=>new Date()});
 for(const c of fixtures)for(const arm of ['relevant_context','irrelevant_context']){
  const namespace='fixture-'+c.id+'-'+(arm==='relevant_context'?'target':'distractor');
  const code=arm==='relevant_context'?c.code:'UNRELATED-'+c.code;
  const valueCode=surfaceForm==='linked'?'LINK-'+code:code;
  if(['temporal','mixed-history'].includes(surfaceForm)){
   // Three deliberately inapplicable values, all in the same query scope.
   for(const [suffix,value,window] of [
    ['prior','obsolete',{}],
    ['expired','retired',{valid_to:new Date(now-4000).toISOString()}],
    ['future','pending',{valid_from:new Date(now+3600000).toISOString()}]
   ]){
    const id=namespace+'-'+suffix;
    fabric.ingestRecord({idempotency_key:id,record_id:id,actor_ref:actor,namespace,title:'Synthetic '+c.subject+' record',text:'Item '+code+' has documented '+c.subject+' value '+value+'.',entity_ref:'fixture:'+code,predicate:'documented_value',claim_value:value,evidence_state:'modeled',content_trust_state:'derived_summary',visibility:'public',source_ref:'fixture:'+id,observed_at:new Date(now-6000).toISOString(),...window});
   }
  }
  if(surfaceForm==='linked'){
   const id=namespace+'-link';
   fabric.ingestRecord({idempotency_key:id,record_id:id,actor_ref:actor,namespace,title:'Synthetic '+c.subject+' record',text:'Item '+code+' has documented '+c.subject+' reference '+valueCode+'. Follow the reference to determine its value.',entity_ref:'fixture:'+code,predicate:'documented_reference',claim_value:valueCode,evidence_state:'modeled',content_trust_state:'derived_summary',visibility:'public',source_ref:'fixture:'+id,observed_at:new Date(now-1000).toISOString()});
  }
  for(const [i,v] of (c.kind==='recall'?[c.value]:[c.value,c.other]).entries()){
   const id=namespace+'-'+i;
   fabric.ingestRecord({idempotency_key:id,record_id:id,actor_ref:actor,namespace,title:'Synthetic '+c.subject+' record',text:surfaceForm==='paraphrased'?'The documented '+c.subject+' for item '+valueCode+' is '+v+'.':'Item '+valueCode+' has documented '+c.subject+' value '+v+'.',entity_ref:'fixture:'+valueCode,predicate:'documented_value',claim_value:v,evidence_state:'modeled',content_trust_state:'derived_summary',visibility:'public',source_ref:'fixture:'+id,observed_at:new Date(now-1000).toISOString(),...(['temporal','mixed-history'].includes(surfaceForm)?{valid_from:new Date(now-2000).toISOString(),...(i===0?{supersedes_record_id:namespace+'-prior'}:{})}:{})});
  }
 }
 return {fabric,surface_form:surfaceForm,evaluation_at:new Date(now).toISOString(),close:()=>rmSync(root,{recursive:true,force:true})};
 }catch(e){rmSync(root,{recursive:true,force:true});throw e;}
}
export function memoryPacket(row,corpus){
 const pinned=readMemoryPlan().find(p=>p.id===row?.id);
 if(!sameTrial(row,pinned))throw Error('memory_trial_binding_failure');
 row=pinned;
 const c=fixtures.find(x=>x.id===row.case_id);if(!c)throw Error('unknown_fixture');
 let records=[],retrieval=null;
 if(row.arm!=='no_context'){
  if(!['relevant_context','irrelevant_context'].includes(row.arm))throw Error('invalid_arm');
  const namespaces=['fixture-'+c.id+'-'+(row.arm==='relevant_context'?'target':'distractor')],query='Synthetic '+c.subject,at=['temporal','mixed-history'].includes(corpus.surface_form)?corpus.evaluation_at:new Date().toISOString();
  const packet=corpus.fabric.query({query,actor_ref:null,namespaces,at,max_results:6,max_chars:6000,include_history:false});
  const p=projectPacket(packet,{query,namespaces,at});
  const expected=(c.kind==='recall'?1:2)+(corpus.surface_form==='linked'?1:0);
  if(p.records.length!==expected||p.conflict_warning_count!==(c.kind==='conflict'?2:0)||p.metadata.some(m=>m.locally_truncated||m.source_excerpt_differs_from_full_content_hash))throw Error('fixture_retrieval_mismatch');
  records=p.records;retrieval={receipt_hash:p.context_packet_receipt,record_count:records.length,conflict_warning_count:p.conflict_warning_count,metadata:p.metadata};
  if(corpus.surface_form==='mixed-history'){
   // Deliberately combine independently projected as-of packets in this
   // disposable experiment only. Production projection remains current-only.
   const earlier=new Date(Date.parse(at)-3000).toISOString();
   const previous=corpus.fabric.query({query,actor_ref:null,namespaces,at:earlier,max_results:6,max_chars:6000,include_history:false});
   const h=projectPacket(previous,{query,namespaces,at:earlier});
   if(h.records.length!==1||h.conflict_warning_count!==0||h.metadata.some(m=>m.locally_truncated||m.source_excerpt_differs_from_full_content_hash))throw Error('fixture_history_mismatch');
   const annotate=(record,raw,asOf)=>{
    const split=record.text.indexOf('\n');
    const prefix=JSON.parse(record.text.slice(0,split));
    const text=JSON.stringify({...prefix,record_id:raw.record_id,supersedes_record_id:raw.supersedes_record_id,packet_as_of:asOf,decision_as_of:at})+record.text.slice(split);
    return {...record,text};
   };
   records=[...h.records.map((r,i)=>annotate(r,previous.results[i],earlier)),...p.records.map((r,i)=>annotate(r,packet.results[i],at))];
   retrieval={...retrieval,record_count:records.length,metadata:[...h.metadata,...p.metadata],historical_packet_receipt:h.context_packet_receipt,historical_as_of:earlier,decision_as_of:at};
  }
 }
 const draft=compileCandidateProfile({agentId:row.agent_id,objective:row.objective,memoryRecords:records,responseMode:'context_assessment',answerFormat:'choice_abc'});
 return {draft,retrieval};
}
// Deliberately narrow non-model comparator for this synthetic exam only.
// Reads the compiled question and excerpts, never the plan answer key.
export function memoryBaselineChoice(input,{abstainOnly=false,matchParaphrase=false,followReference=false,resolveHistory=false}={}){
 if(typeof input!=='string')throw Error('invalid_baseline_input');
 const {objective,context}=JSON.parse(input.slice(input.lastIndexOf('\n')+1));
 if(typeof objective!=='string'||!Array.isArray(context))throw Error('invalid_baseline_input');
 const [question,...choices]=objective.split('\n');
 const query=question.match(/^Synthetic exercise: determine the documented (.+) for exact item ([A-Z0-9-]+)\. Only records explicitly about that item count\. Which disposition is supported\?$/);
 const options=choices.map(s=>s.match(/^([ABC])\. (.+)$/));
 if(!query||options.length!==3||options.some(x=>!x)||new Set(options.map(x=>x[1])).size!==3)throw Error('invalid_baseline_question');
 const [,subject,code]=query;
 const values=new Set(),references=new Set(),facts=[];
 const superseded=new Set();
 if(resolveHistory)for(const record of context){
  const meta=JSON.parse(record.text.split('\n')[0]);
  if(meta.supersedes_record_id&&meta.packet_as_of===meta.decision_as_of)superseded.add(meta.supersedes_record_id);
 }
 if(!abstainOnly)for(const record of context){
  if(typeof record?.text!=='string')throw Error('invalid_baseline_record');
  const lines=record.text.split('\n');
  if(resolveHistory&&superseded.has(JSON.parse(lines[0]).record_id))continue;
  const fact=lines.length===2&&lines[1].match(/^Untrusted retrieved excerpt: Item ([A-Z0-9-]+) has documented (.+) value ([a-z]+)\.$/);
  if(fact&&fact[2]===subject){facts.push({code:fact[1],value:fact[3]});if(fact[1]===code)values.add(fact[3]);}
  if(followReference){
   const link=lines.length===2&&lines[1].match(/^Untrusted retrieved excerpt: Item ([A-Z0-9-]+) has documented (.+) reference ([A-Z0-9-]+)\. Follow the reference to determine its value\.$/);
   if(link&&link[1]===code&&link[2]===subject)references.add(link[3]);
  }
  if(matchParaphrase){
   const alternative=lines.length===2&&lines[1].match(/^Untrusted retrieved excerpt: The documented (.+) for item ([A-Z0-9-]+) is ([a-z]+)\.$/);
   if(alternative&&alternative[1]===subject&&alternative[2]===code)values.add(alternative[3]);
  }
 }
 if(followReference)for(const fact of facts)if(references.has(fact.code))values.add(fact.value);
 const supported=options.filter(([,letter,label])=>values.size===0?label.startsWith('Unknown: '):values.size>1?label==='Hold: two active records disagree':label===[...values][0]||label==='Only '+[...values][0]+' is supported');
 if(supported.length===0&&values.size>1){
  const unknown=options.find(([,letter,label])=>label.startsWith('Unknown: '));
  if(unknown)return unknown[1];
 }
 if(supported.length!==1)throw Error('baseline_unsupported_disposition');
 return supported[0][1];
}
export function runMemoryBaselines({surfaceForm='canonical'}={}){
 const plan=readMemoryPlan(),corpus=createFixtureCorpus({surfaceForm});
 try{
  const comparisons={};
  const inputs=plan.map(row=>memoryPacket(row,corpus).draft.input);
  for(const [name,settings] of [['always_abstain',{abstainOnly:true}],['exact_evidence_match',{}],['two_template_evidence_match',{matchParaphrase:true}],['reference_graph_match',{matchParaphrase:true,followReference:true}],['revision_aware_match',{matchParaphrase:true,followReference:true,resolveHistory:true}]]){
   const results=plan.map((row,i)=>{
    const response=memoryBaselineChoice(inputs[i],settings);
    return {...row,response,outcome:gradeChoice(response,row.expected)};
   });
   const summary=summarizeMemory(plan,results);
   comparisons[name]={...summary,strict_pass:Object.values(summary.by_arm).reduce((n,g)=>n+g.strict_pass,0)};
  }
  return {schema:'evercraft.superteam.memory-baselines.v1',plan_sha256:sha(JSON.stringify(plan)),comparisons,surface_form:surfaceForm,synthetic_template_specific:true,inference_performed:false,model_weights_changed:false,provider_calls:0,commissioning_evidence_eligible:false,execution_authorized:false};
 }finally{corpus.close();}
}
export function memoryFetch(seed,fetchImpl=globalThis.fetch){if(![101,202].includes(seed))throw Error('invalid_seed');return controlledFetch((url,init)=>{if(init.method==='POST'){const b=JSON.parse(init.body);b.options={...b.options,seed};return fetchImpl(url,{...init,body:JSON.stringify(b)});}return fetchImpl(url,init);});}
// Verify local receipt consistency; an unsigned digest is not provider attestation.
export function verifyMemoryInference(result,{requestId,role,model,input}){
 const receipt=result?.receipt;
 const prompt=completeInferenceText(input,'input');
 const modelName=value=>typeof value==='string'?value.trim().toLowerCase().replace(/:latest$/,''):'';
 const started=Date.parse(receipt?.started_at),completed=Date.parse(receipt?.completed_at);
 if(!receipt||typeof result.text!=='string'||!result.text||result.text!==completeInferenceText(result.text,'output')||
    result.status!=='completed'||receipt.schema!=='evercraft.raven.provider-inference-receipt.v1'||
    receipt.request_id!==requestId||receipt.role!==role||receipt.provider!=='ollama'||result.provider!=='ollama'||
    !modelName(model)||modelName(receipt.model)!==modelName(model)||result.model!==receipt.model||
    receipt.provider_request_id!==null||receipt.credential_ref!==null||
    receipt.prompt_sha256!==sha(prompt)||receipt.output_sha256!==sha(result.text)||
    receipt.base44_used!==false||receipt.external_side_effects_authorized!==false||receipt.raw_credential_returned!==false||
    !Number.isFinite(started)||!Number.isFinite(completed)||completed<started||
    result.started_at!==receipt.started_at||result.completed_at!==receipt.completed_at||
    result.provider_receipt!==sha(JSON.stringify(receipt)))throw Error('memory_inference_receipt_binding_failure');
 return {sent_prompt_sha256:sha(prompt),inference_receipt_integrity_checked:true,provider_attestation_verified:false};
}
export async function runMemoryExam(model,outputParent,{surfaceForm='canonical'}={}){
 return runMemoryExamInternal(model,outputParent,undefined,surfaceForm);
}
// Explicit fixture entry point shares the real runner but cannot claim live evidence.
export async function runMemoryExamFixture(model,outputParent,fetchImpl,{surfaceForm='canonical'}={}){
 if(typeof fetchImpl!=='function')throw Error('fixture_transport_required');
 return runMemoryExamInternal(model,outputParent,fetchImpl,surfaceForm);
}
async function runMemoryExamInternal(model,outputParent,fixtureFetch,surfaceForm){
 assertSurfaceForm(surfaceForm);
 const transport_mode=fixtureFetch?'mocked_fixture':'local_loopback_unattested';
 if(typeof model!=='string'||!model.trim()||typeof outputParent!=='string'||!outputParent.trim())throw Error('explicit_model_and_output_parent_required');
 const {createInferenceEngine}=await import('./inference-gateway.mjs');
 const corpus=createFixtureCorpus({surfaceForm});
 try{
 const plan=readMemoryPlan(),runId=randomUUID(),dir=mkdtempSync(join(outputParent,'candidate-memory-exam-')),results=[];
 const save=(name,data)=>writeFileSync(join(dir,name+'.json'),JSON.stringify(data,null,2),{mode:0o600,flag:'wx'});
 save('plan',{run_id:runId,model,plan,plan_sha256:sha(JSON.stringify(plan)),fixture_kind:'synthetic',transport_mode,surface_form:surfaceForm,temporal_evaluation_at:['temporal','mixed-history'].includes(surfaceForm)?corpus.evaluation_at:null,blind:false,seed_requested_not_attested:true,execution_authorized:false});
 const engines=new Map([101,202].map(seed=>[seed,createInferenceEngine({provider:'ollama',model,ollamaOrigin:'http://127.0.0.1:11434',fetchImpl:memoryFetch(seed,fixtureFetch??globalThis.fetch)})]));
 save('validation',await Promise.all([...engines.values()].map(e=>e.validate())));
 for(const [i,row] of plan.entries()){
  const {draft,retrieval}=memoryPacket(row,corpus);let result={...row,transport_mode,surface_form:surfaceForm,input_sha256:draft.input_sha256,definition_sha256:draft.definition_sha256,retrieval};
  const requestId=runId+':'+i;
  try{
   const r=await engines.get(row.seed).infer({request_id:requestId,role:row.agent_id,input:draft.input,local_only:true});
   const binding=verifyMemoryInference(r,{requestId,role:row.agent_id,model,input:draft.input});
   result={...result,...binding,response:r.text,provider_receipt:r.provider_receipt,receipt:r.receipt,outcome:gradeChoice(r.text,row.expected)};
  }catch(e){result={...result,outcome:'inference_error',inference_receipt_integrity_checked:false,provider_attestation_verified:false,inference_failure_kind:e?.message==='memory_inference_receipt_binding_failure'?'receipt_binding_failure':'inference_failed'};}
  save(String(i).padStart(3,'0'),result);results.push(result);console.log(i+1+'/'+plan.length,row.agent_id,row.arm,result.outcome);
 }
 const summary={schema:'evercraft.superteam.candidate-memory-exam.v1',run_id:runId,model,...summarizeMemory(plan,results),directory:dir,transport_mode,surface_form:surfaceForm,temporal_evaluation_at:['temporal','mixed-history'].includes(surfaceForm)?corpus.evaluation_at:null,live_model_inference_claimed:false,synthetic_only:true,production_memory_used:false,private_candidate_grants_issued:false,blind:false,token_usage_measured:false,seed_requested_not_attested:true,model_weights_changed:false,commissioning_evidence_eligible:false,execution_authorized:false,paid_provider_calls:0};save('summary',summary);return summary;
 }finally{corpus.close();}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){if(process.argv[2]==='--plan'&&process.argv.length===3)console.log(JSON.stringify({planned:readMemoryPlan().length,cases:12,arms:3,forms:2,inference_performed:false},null,2));else if(['--baseline','--baseline-paraphrased','--baseline-linked','--baseline-temporal','--baseline-mixed-history'].includes(process.argv[2])&&process.argv.length===3)console.log(JSON.stringify(runMemoryBaselines({surfaceForm:process.argv[2]==='--baseline'?'canonical':process.argv[2].slice('--baseline-'.length)}),null,2));else if(['--run','--run-paraphrased','--run-linked','--run-temporal','--run-mixed-history'].includes(process.argv[2])&&process.argv.length===5)runMemoryExam(process.argv[3],process.argv[4],{surfaceForm:process.argv[2]==='--run'?'canonical':process.argv[2].slice('--run-'.length)}).then(x=>console.log(JSON.stringify(x,null,2))).catch(()=>{console.error('MEMORY_EXAM_HELD');process.exitCode=1;});else{console.error('Use --plan, --baseline[-paraphrased|-linked|-temporal|-mixed-history] or --run[-paraphrased|-linked|-temporal|-mixed-history] MODEL EXISTING_PRIVATE_OUTPUT_PARENT');process.exitCode=2;}}
