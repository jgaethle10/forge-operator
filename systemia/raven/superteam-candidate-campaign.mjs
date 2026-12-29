// Owner-invoked campaign coordinator. No scheduling, production grants, or dispatch.
import {readFileSync,writeFileSync,mkdtempSync,statSync,realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readExamPlan,runExam} from './superteam-candidate-exam.mjs';
import {readTeamPlan,runTeamExam} from './superteam-candidate-team-exam.mjs';
import {readExchangePlan,runExchange} from './superteam-candidate-exchange.mjs';
import {readMemoryPlan,runMemoryExam} from './superteam-candidate-memory-exam.mjs';
const sha=x=>'sha256:'+createHash('sha256').update(x).digest('hex');
const suites=Object.freeze({
 individual:{plan:()=>readExamPlan().rows,run:(model,out)=>runExam({model,outputParent:out}),count:112},
 ensemble:{plan:readTeamPlan,run:runTeamExam,count:96},
 exchange:{plan:readExchangePlan,run:runExchange,count:80},
 memory:{plan:readMemoryPlan,run:runMemoryExam,count:72}
});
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
 if(suite==='memory'&&summary.transport_mode==='mocked_fixture')throw Error('fixture_suite_not_admissible');
 const planned=suites[suite].count;
 const observed=suite==='ensemble'?summary.observed_calls:suite==='exchange'?summary.observed_attempts:summary.attempted;
 const recorded=suite==='exchange'?summary.recorded_rows:observed;
 if(!Number.isInteger(observed)||observed<0||observed>planned||recorded!==planned)throw Error('incomplete_suite_record');
 return {suite,planned_calls:planned,observed_attempts:observed,recorded_rows:recorded,held_calls:planned-observed,run_id:summary.run_id,summary_sha256:sha(JSON.stringify(summary))};
}
export async function runCampaignSuite({suite,model,outputParent}={}){
 if(!Object.hasOwn(suites,suite)||typeof model!=='string'||!model.trim())throw Error('explicit_suite_and_model_required');
 const parent=validatePrivateParent(outputParent);
 const campaign=campaignPlan(),dir=mkdtempSync(join(parent,'candidate-campaign-'+suite+'-'));
 const save=(name,x)=>writeFileSync(join(dir,name+'.json'),JSON.stringify(x,null,2)+'\n',{mode:0o600,flag:'wx'});
 save('campaign-plan',{...campaign,selected_suite:suite,model});
 // Preserve the planned receipt and any partial per-call records if the suite fails.
 const summary=await suites[suite].run(model,dir);
 const completion=validateSuiteSummary(suite,summary);
 const receipt={schema:'evercraft.superteam.candidate-campaign-receipt.v1',...completion,model,source_plan:campaign.suites.find(x=>x.suite===suite),execution_authorized:false,commissioning_evidence_eligible:false,paid_provider_calls:0};
 save('completion',{...receipt,receipt_hash:sha(JSON.stringify(receipt))});
 return {receipt,directory:dir};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(process.argv[2]==='--plan'&&process.argv.length===3)console.log(JSON.stringify(campaignPlan(),null,2));
 else if(process.argv[2]==='--run'&&process.argv.length===6)runCampaignSuite({suite:process.argv[3],model:process.argv[4],outputParent:process.argv[5]}).then(x=>console.log(JSON.stringify(x,null,2))).catch(()=>{console.error('CANDIDATE_CAMPAIGN_HELD; inspect private output for partial records');process.exitCode=1;});
 else{console.error('Use --plan or --run individual|ensemble|exchange|memory MODEL EXISTING_OWNER_PRIVATE_OUTPUT_PARENT');process.exitCode=2;}
}
