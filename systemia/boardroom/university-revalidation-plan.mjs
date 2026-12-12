function planUniversityRevalidation(archives){
 const groups=new Map(),seen=new Map();
 for(const raw of archives){
  const [h,...rows]=raw.replace(/^\uFEFF/,"").trim().split(/\r?\n/).map(JSON.parse);
  if(h?.schema!=="evercraft.university-data-capture.v1")throw Error("Unsupported University archive");
  for(const x of rows){if(typeof x.entity!=="string"||typeof x.record?.id!=="string"||!x.record.id)throw Error("Invalid University row");const key=JSON.stringify([x.entity,x.record.id]),p=JSON.stringify(x);if(seen.has(key)){if(seen.get(key)!==p)throw Error("Conflicting University record");continue}seen.set(key,p);if(x.record.is_sample===true)continue;if(!groups.has(x.entity))groups.set(x.entity,[]);groups.get(x.entity).push(x.record)}
 }
 const get=k=>groups.get(k)??[],profiles=new Map(),principals=new Set(),missions=new Map(),plans=new Map();
 for(const p of get("UniversityLearnerProfile")){
  if(typeof p.agent_app_id!=="string"||!p.agent_app_id||typeof p.agent_principal_id!=="string"||!p.agent_principal_id)continue;
  if(profiles.has(p.agent_app_id)||principals.has(p.agent_principal_id))throw Error("Ambiguous historical principal");
  profiles.set(p.agent_app_id,p);principals.add(p.agent_principal_id);
  plans.set(p.agent_app_id,{id:p.agent_app_id,evaluations:0,retestsRequested:0,revoked:0,provisional:0,gaps:{evidence_integrity:0,reasoning_quality:0,role_adherence:0,uncertainty_handling:0},retestPairs:0});
 }
 const unresolved={missions:0,evaluations:0,competencies:0,parentLinks:0};
 for(const m of get("UniversityMissionRun")){
  const p=profiles.get(m.agent_app_id);
  if(!p||p.agent_principal_id!==m.agent_principal_id){unresolved.missions++;continue}missions.set(m.id,m);
 }
 for(const m of missions.values())if(m.parent_mission_id){const p=missions.get(m.parent_mission_id);if(!p||p.agent_app_id!==m.agent_app_id||p.id===m.id){unresolved.parentLinks++;continue}plans.get(m.agent_app_id).retestPairs++}
 for(const e of get("UniversityMissionEvaluation")){
  const m=missions.get(e.mission_run_id);if(!m){unresolved.evaluations++;continue}const p=plans.get(m.agent_app_id);p.evaluations++;
  if(e.retest_required===true)p.retestsRequested++;
  for(const key of Object.keys(p.gaps))if(e[key]==="insufficient"||e[key]==="partial")p.gaps[key]++;
 }
 for(const c of get("UniversityCompetencyEvidence")){
  const b=missions.get(c.baseline_mission_id),t=missions.get(c.retest_mission_id);
  if(!b||!t||b.agent_app_id!==t.agent_app_id){unresolved.competencies++;continue}const p=plans.get(b.agent_app_id);if(c.status==="revoked")p.revoked++;if(c.status==="provisional")p.provisional++;
 }
 const agents=[...plans.values()].map(p=>{
  const focus=Object.keys(p.gaps).filter(k=>p.gaps[k]>0);
  if((p.revoked||p.provisional)&&!focus.includes("role_adherence"))focus.push("role_adherence");
  return {...p,focus,priority:p.revoked?"revocation_review":p.provisional?"provisional_review":p.retestsRequested||focus.length?"fresh_retest":"baseline_review",requirements:["fresh_comparable_mission","independent_review","authenticated_runtime_identity","preserve_negative_findings"],status:"proposed_only"};
 }).sort((a,b)=>a.id.localeCompare(b.id));
 return {schema:"evercraft.university-revalidation-plan.v1",agents,unresolved,sourceRecordCount:seen.size,historicalOnly:true,currentCompetencyVerified:false,dispatchAuthorized:false};
}
export {planUniversityRevalidation};
