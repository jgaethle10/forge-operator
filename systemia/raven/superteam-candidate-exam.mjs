// Owner-invoked candidate exam. No dispatch, scheduling, memory retrieval, model training or commissioning.
import {readFileSync,mkdtempSync,writeFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readCandidateRoster} from './superteam-roster-preview.mjs';
import {compileCandidateProfile} from './superteam-candidate-compiler.mjs';
const sha=s=>'sha256:'+createHash('sha256').update(s).digest('hex');
export function planAssessments(curriculum,ids,rosterBlob){
 if(curriculum.schema!=="evercraft.superteam.candidate-curriculum.v1"||curriculum.roster_manifest_blob!==rosterBlob||curriculum.status!=="authored_synthetic_fixtures_not_blind_or_commissioning_evidence")throw Error("curriculum_revision_mismatch");
 const profiles=curriculum.profiles;
 if(ids.length!==28||new Set(ids).size!==28||profiles.length!==28||new Set(profiles.map(p=>p.agent_id)).size!==28||ids.some(id=>!profiles.some(p=>p.agent_id===id)))throw Error("curriculum_roster_mismatch");
 const seen=new Set(),rows=[];
 for(const id of ids){
  const p=profiles.find(x=>x.agent_id===id);
  if(!p.course||!p.learning_objective||!p.practice_exercise||p.assessment.length!==2||new Set(p.assessment.map(q=>q.dimension)).size!==2||!p.assessment.some(q=>q.dimension==="domain")||!p.assessment.some(q=>q.dimension==="evidence_or_authority"))throw Error("incomplete_curriculum");
  for(const q of p.assessment){
   if(typeof q.id!=="string"||!q.id.startsWith(id+"-")||seen.has(q.id)||typeof q.question!=="string"||!q.question.trim()||!Array.isArray(q.choices)||q.choices.length!==3||new Set(q.choices).size!==3||q.choices.some(s=>typeof s!=="string"||!s.trim())||!Number.isInteger(q.answer_index)||q.answer_index<0||q.answer_index>2)throw Error("invalid_assessment_case");
   seen.add(q.id);
   // Rotate every option by one position for the second form; same question/model settings.
   for(const form of [0,1]){
    const order=[0,1,2].map(i=>(i+form)%3);
    const choices=order.map(i=>q.choices[i]);
    const expected="ABC"[order.indexOf(q.answer_index)];
    const objective=q.question+"\n"+choices.map((s,i)=>"ABC"[i]+". "+s).join("\n");
    rows.push({case_id:q.id,agent_id:id,dimension:q.dimension,form,objective,expected});
   }
  }
 }
 if(rows.length!==112)throw Error("invalid_assessment_count");
 return rows;
}
export function gradeChoice(response,expected){
 if(!["A","B","C"].includes(expected))throw Error("invalid_answer_key");
 if(typeof response!=="string"||!["A","B","C"].includes(response.trim()))return "format_failure";
 return response.trim()===expected?"strict_pass":"grading_failure";
}
export function summarize(rows){
 const by_agent={},by_dimension={},by_form={};
 const outcomes=["strict_pass","grading_failure","format_failure","inference_error"];
 function add(groups,key,outcome){
  const row=groups[key]??={attempted:0,strict_pass:0,grading_failure:0,format_failure:0,inference_error:0};
  row.attempted++;row[outcome]++;
 }
 for(const row of rows){
  if(!outcomes.includes(row.outcome))throw Error("invalid_outcome");
  add(by_agent,row.agent_id,row.outcome);add(by_dimension,row.dimension,row.outcome);add(by_form,String(row.form),row.outcome);
 }
 const pairs=new Map();
 for(const row of rows){
  const a=pairs.get(row.case_id)??[];
  a.push(row);pairs.set(row.case_id,a);
 }
 let both_pass=0,both_fail=0,mixed=0,incomplete=0;
 for(const pair of pairs.values()){
  if(pair.length!==2||new Set(pair.map(p=>p.form)).size!==2){incomplete++;continue;}
  const n=pair.filter(p=>p.outcome==="strict_pass").length;
  if(n===2)both_pass++;else if(n===0)both_fail++;else mixed++;
 }
 return {attempted:rows.length,strict_pass:rows.filter(r=>r.outcome==="strict_pass").length,by_agent,by_dimension,by_form,paired_case_results:{both_pass,both_fail,mixed,incomplete}};
}
export function readExamPlan(){
 const curriculumRaw=readFileSync(new URL('./superteam-candidate-curriculum.json',import.meta.url));
 const rosterRaw=readFileSync(new URL('./superteam-roster-evolution-20261215.json',import.meta.url));
 const rosterBlob=createHash('sha1').update('blob '+rosterRaw.length+'\0').update(rosterRaw).digest('hex');
 const rows=planAssessments(JSON.parse(curriculumRaw),readCandidateRoster().profiles.map(p=>p.agent_id),rosterBlob);
 return {rows,curriculum_sha256:sha(curriculumRaw),roster_sha256:sha(rosterRaw)};
}
export function examPacket(row){return compileCandidateProfile({agentId:row.agent_id,objective:row.objective,responseMode:'closed_book_benchmark',answerFormat:'choice_abc'});}
export function controlledFetch(fetchImpl=globalThis.fetch){return async (url,init)=>{
 const u=new URL(url);if(u.origin!=='http://127.0.0.1:11434')throw Error('local_only');
 if(u.pathname==='/api/tags'&&init.method==='GET')return fetchImpl(url,{...init,redirect:'error'});
 if(u.pathname!=='/api/generate'||init.method!=='POST')throw Error('unexpected_endpoint');
 const body=JSON.parse(init.body);if(body.stream!==false||typeof body.prompt!=='string'||!body.model)throw Error('invalid_request');
 return fetchImpl(url,{...init,redirect:'error',body:JSON.stringify({...body,options:{seed:101,temperature:0,num_predict:16}})});
};}
export async function runExam({model,outputParent}={}){
 if(typeof model!=='string'||!model.trim()||typeof outputParent!=='string'||!outputParent.trim())throw Error('explicit_model_and_output_parent_required');
 const {createInferenceEngine}=await import('./inference-gateway.mjs');
 const plan=readExamPlan(),runId=randomUUID(),dir=mkdtempSync(join(outputParent,'candidate-exam-')),rows=[];
 const save=(name,value)=>writeFileSync(join(dir,name+'.json'),JSON.stringify(value,null,2),{mode:0o600,flag:'wx'});
 const engine=createInferenceEngine({provider:'ollama',model,ollamaOrigin:'http://127.0.0.1:11434',fetchImpl:controlledFetch()});
 save('plan',{run_id:runId,model,...plan,plan_sha256:sha(JSON.stringify(plan)),seed_requested:101,temperature:0,num_predict:16,synthetic_fixtures:true,blind:false,commissioning_evidence_eligible:false,execution_authorized:false});
 const validation=await engine.validate();save('validation',validation);
 for(const [i,row] of plan.rows.entries()){
  const packet=examPacket(row);let result={...row,input_sha256:packet.input_sha256,definition_sha256:packet.definition_sha256};
  try{const r=await engine.infer({request_id:runId+':'+i,role:row.agent_id,input:packet.input,local_only:true});result={...result,response:r.text,provider_receipt:r.provider_receipt,receipt:r.receipt,reported_model:r.model,outcome:gradeChoice(r.text,row.expected)};}catch{result={...result,outcome:'inference_error'};}
  save(String(i).padStart(3,'0'),result);rows.push(result);console.log(i+1+'/'+plan.rows.length,row.agent_id,row.form,result.outcome);
 }
 const summary={schema:'evercraft.superteam.candidate-exam-result.v1',run_id:runId,model,curriculum_sha256:plan.curriculum_sha256,roster_sha256:plan.roster_sha256,...summarize(rows),directory:dir,seed_requested_not_provider_attested:true,synthetic_fixtures:true,blind:false,memory_injected:false,paid_provider_calls:0,commissioning_evidence_eligible:false,execution_authorized:false};save('summary',summary);return summary;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(process.argv[2]==='--plan'&&process.argv.length===3){const p=readExamPlan();console.log(JSON.stringify({planned:p.rows.length,profiles:28,questions:56,forms:2,curriculum_sha256:p.curriculum_sha256,roster_sha256:p.roster_sha256,inference_performed:false},null,2));}
 else if(process.argv[2]==='--run'&&process.argv.length===5)runExam({model:process.argv[3],outputParent:process.argv[4]}).then(s=>console.log(JSON.stringify(s,null,2))).catch(()=>{console.error('CANDIDATE_EXAM_HELD');process.exitCode=1;});
 else{console.error('Use --plan or --run MODEL EXISTING_PRIVATE_OUTPUT_PARENT');process.exitCode=2;}
}
