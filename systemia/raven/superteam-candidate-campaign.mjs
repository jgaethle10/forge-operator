// Owner-invoked campaign coordinator. No scheduling, production grants, or dispatch.
import {readFileSync,writeFileSync,mkdtempSync,statSync,realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readExamPlan,runExam} from './superteam-candidate-exam.mjs';
import {readTeamPlan,runTeamExam} from './superteam-candidate-team-exam.mjs';
import {readExchangePlan,runExchange} from './superteam-candidate-exchange.mjs';
import {readMemoryPlan,runMemoryExam,summarizeMemory,MEMORY_SURFACE_FORMS} from './superteam-candidate-memory-exam.mjs';
const sha=x=>'sha256:'+createHash('sha256').update(x).digest('hex');
const suites=Object.freeze({
 individual:{plan:()=>readExamPlan().rows,run:(model,out)=>runExam({model,outputParent:out}),count:112},
 ensemble:{plan:readTeamPlan,run:runTeamExam,count:96},
 exchange:{plan:readExchangePlan,run:runExchange,count:80},
 memory:{plan:readMemoryPlan,run:runMemoryExam,count:72}
});
export function memoryVariantPlan(){
 const plan=readMemoryPlan(),plan_sha256=sha(JSON.stringify(plan));
 const variants=MEMORY_SURFACE_FORMS.map(surface_form=>({surface_form,planned_calls:plan.length,plan_sha256,variant_plan_sha256:sha(JSON.stringify({surface_form,plan_sha256}))}));
 return {schema:'evercraft.superteam.memory-variant-plan.v1',variants,total_planned_calls:variants.reduce((sum,v)=>sum+v.planned_calls,0),inference_performed:false,execution_authorized:false,commissioning_evidence_eligible:false};
}
export function campaignPlan(){
 const rows=Object.entries(suites).map(([suite,s])=>{
  const plan=s.plan();
  if(plan.length!==s.count)throw Error('suite_plan_count_changed:'+suite);
  return {suite,planned_calls:plan.length,plan_sha256:sha(JSON.stringify(plan))};
 });
 return {schema:'evercraft.superteam.candidate-campaign-plan.v1',suites:rows,total_planned_calls:rows.reduce((n,x)=>n+x.planned_calls,0),execution_authorized:false,commissioning_evidence_eligible:false,inference_performed:false};
}
export function validatePrivateParent(dir){
 if(typeof dir!=='string'||!dir.trim())throw Error('explicit_private_output_parent_required');
 const real=realpathSync(dir),st=statSync(real);
 if(!st.isDirectory()||(st.mode&0o077)!==0||(typeof process.getuid==='function'&&st.uid!==process.getuid()))throw Error('output_parent_must_be_owner_private');
 return real;
}
export function validateSuiteSummary(suite,summary){
 if(!Object.hasOwn(suites,suite)||!summary||summary.execution_authorized!==false||summary.commissioning_evidence_eligible!==false||summary.paid_provider_calls!==0||typeof summary.run_id!=='string'||!summary.run_id)throw Error('invalid_suite_summary');
 if(suite==='memory'){
  if(summary.transport_mode==='mocked_fixture')throw Error('fixture_suite_not_admissible');
  if(summary.transport_mode!=='local_loopback_unattested'||summary.plan_sha256!==sha(JSON.stringify(readMemoryPlan())))throw Error('memory_suite_provenance_required');
 }
 const planned=suites[suite].count;
 const observed=suite==='ensemble'?summary.observed_calls:suite==='exchange'?summary.observed_attempts:summary.attempted;
 const recorded=suite==='exchange'?summary.recorded_rows:observed;
 if(!Number.isInteger(observed)||observed<0||observed>planned||recorded!==planned)throw Error('incomplete_suite_record');
 return {suite,planned_calls:planned,observed_attempts:observed,recorded_rows:recorded,held_calls:planned-observed,run_id:summary.run_id,summary_sha256:sha(JSON.stringify(summary))};
}
// Reconcile persisted evidence, not just the summary returned by the runner.
 // This verifies local consistency only, never host or provider attestation.
export function verifyMemoryArtifacts(summary,parent){
 const root=validatePrivateParent(parent),dir=validatePrivateParent(summary.directory);
 if(dirname(dir)!==root)throw Error('memory_artifact_directory_mismatch');
 const read=name=>JSON.parse(readFileSync(join(dir,name+'.json'),'utf8'));
 const plan=readMemoryPlan(),planHash=sha(JSON.stringify(plan)),stored=read('plan');
 if(!['mocked_fixture','local_loopback_unattested'].includes(summary.transport_mode)||
    stored.transport_mode!==summary.transport_mode||!MEMORY_SURFACE_FORMS.includes(summary.surface_form)||stored.surface_form!==summary.surface_form||stored.temporal_evaluation_at!==summary.temporal_evaluation_at||(['temporal','mixed-history'].includes(summary.surface_form)?!Number.isFinite(Date.parse(summary.temporal_evaluation_at)):summary.temporal_evaluation_at!==null)||stored.run_id!==summary.run_id||stored.model!==summary.model||
    stored.execution_authorized!==false||stored.fixture_kind!=='synthetic'||
    stored.plan_sha256!==planHash||sha(JSON.stringify(stored.plan))!==planHash||
    summary.plan_sha256!==planHash||JSON.stringify(read('summary'))!==JSON.stringify(summary))throw Error('memory_artifact_binding_failure');
 const rows=plan.map((p,i)=>{
  const row=read(String(i).padStart(3,'0'));
  if(row.id!==p.id||row.transport_mode!==summary.transport_mode||row.surface_form!==summary.surface_form||row.provider_attestation_verified!==false||
     row.inference_receipt_integrity_checked!==(row.outcome!=='inference_error'))throw Error('memory_artifact_binding_failure');
  if(row.outcome==='inference_error'){
   if(row.response!==undefined||row.receipt!==undefined||row.provider_receipt!==undefined)throw Error('memory_artifact_binding_failure');
  }else if(!row.receipt||typeof row.response!=='string'||row.receipt.request_id!==summary.run_id+':'+i||
     row.receipt.role!==p.agent_id||row.receipt.provider!=='ollama'||
     row.receipt.prompt_sha256!==row.sent_prompt_sha256||row.receipt.output_sha256!==sha(row.response)||
     row.provider_receipt!==sha(JSON.stringify(row.receipt)))throw Error('memory_artifact_binding_failure');
  return row;
 });
 const recomputed=summarizeMemory(plan,rows);
 if(Object.keys(recomputed).some(k=>JSON.stringify(recomputed[k])!==JSON.stringify(summary[k])))throw Error('memory_artifact_summary_mismatch');
 return {recorded_rows:rows.length,receipt_consistent_rows:rows.filter(r=>r.inference_receipt_integrity_checked).length,surface_form:summary.surface_form,artifact_readback_verified:true,provider_attestation_verified:false};
}
export function selectCampaignVariant(suite,surfaceForm='canonical'){
 if(!Object.hasOwn(suites,suite))throw Error('invalid_suite');
 if(suite!=='memory'){
  if(surfaceForm!=='canonical')throw Error('memory_variant_requires_memory_suite');
  return null;
 }
 const selected=memoryVariantPlan().variants.find(v=>v.surface_form===surfaceForm);
 if(!selected)throw Error('invalid_memory_surface_form');
 return selected;
}
export async function runCampaignSuite({suite,model,outputParent,surfaceForm='canonical'}={}){
 if(!Object.hasOwn(suites,suite)||typeof model!=='string'||!model.trim())throw Error('explicit_suite_and_model_required');
 const selectedVariant=selectCampaignVariant(suite,surfaceForm);
 const parent=validatePrivateParent(outputParent);
 const campaign=campaignPlan(),dir=mkdtempSync(join(parent,'candidate-campaign-'+suite+'-'));
 const save=(name,x)=>writeFileSync(join(dir,name+'.json'),JSON.stringify(x,null,2)+'\n',{mode:0o600,flag:'wx'});
 save('campaign-plan',{...campaign,selected_suite:suite,model,...(selectedVariant?{selected_memory_variant:selectedVariant}:{})});
 // Preserve the planned receipt and any partial per-call records if the suite fails.
 const summary=await (selectedVariant?runMemoryExam(model,dir,{surfaceForm:selectedVariant.surface_form}):suites[suite].run(model,dir));
 if(selectedVariant&&summary.surface_form!==selectedVariant.surface_form)throw Error('memory_variant_result_mismatch');
 const completion=validateSuiteSummary(suite,summary);
 const artifactEvidence=suite==='memory'?verifyMemoryArtifacts(summary,dir):{};
 const receipt={schema:'evercraft.superteam.candidate-campaign-receipt.v1',...completion,...artifactEvidence,...(selectedVariant?{selected_memory_variant:selectedVariant}:{}),model,source_plan:campaign.suites.find(x=>x.suite===suite),execution_authorized:false,commissioning_evidence_eligible:false,paid_provider_calls:0};
 save('completion',{...receipt,receipt_hash:sha(JSON.stringify(receipt))});
 return {receipt,directory:dir};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(process.argv[2]==='--plan'&&process.argv.length===3)console.log(JSON.stringify(campaignPlan(),null,2));
 else if(process.argv[2]==='--memory-plan'&&process.argv.length===3)console.log(JSON.stringify(memoryVariantPlan(),null,2));
 else if(process.argv[2]==='--run'&&[6,7].includes(process.argv.length))runCampaignSuite({suite:process.argv[3],model:process.argv[4],outputParent:process.argv[5],surfaceForm:process.argv[6]??'canonical'}).then(x=>console.log(JSON.stringify(x,null,2))).catch(()=>{console.error('CANDIDATE_CAMPAIGN_HELD; inspect private output for partial records');process.exitCode=1;});
 else{console.error('Use --plan, --memory-plan or --run individual|ensemble|exchange|memory MODEL EXISTING_OWNER_PRIVATE_OUTPUT_PARENT [MEMORY_SURFACE_FORM]');process.exitCode=2;}
}
