function indexUniversityEvidence(archives){
 const records=new Map(),groups=new Map();
 for(const raw of archives){const [h,...rows]=raw.replace(/^\uFEFF/,"").trim().split(/\r?\n/).map(JSON.parse);if(h?.schema!=="evercraft.university-data-capture.v1")throw Error("Unsupported University archive");
 for(const x of rows){if(typeof x.entity!=="string"||typeof x.record?.id!=="string"||!x.record.id)throw Error("Invalid University row");const key=JSON.stringify([x.entity,x.record.id]),p=JSON.stringify(x);if(records.has(key)){if(records.get(key)!==p)throw Error("Conflicting University record");continue}records.set(key,p);if(!groups.has(x.entity))groups.set(x.entity,[]);groups.get(x.entity).push(x.record)}}
 const get=k=>groups.get(k)??[],profiles=new Map(),principals=new Set(),missions=new Map(),agents=new Map(),unlinked={missions:0,evaluations:0,transcripts:0,competencies:0};
 const eligible=r=>r.is_sample!==true;
 for(const p of get("UniversityLearnerProfile").filter(eligible)){if(typeof p.agent_app_id!=="string"||!p.agent_app_id||typeof p.agent_principal_id!=="string"||!p.agent_principal_id)continue;if(profiles.has(p.agent_app_id)||principals.has(p.agent_principal_id))throw Error("Ambiguous historical principal");profiles.set(p.agent_app_id,p);principals.add(p.agent_principal_id);agents.set(p.agent_app_id,{id:p.agent_app_id,missions:0,evaluations:0,transcripts:0,competencies:{revoked:0,provisional:0,other:0}})}
 for(const m of get("UniversityMissionRun").filter(eligible)){const p=profiles.get(m.agent_app_id);if(!p||p.agent_principal_id!==m.agent_principal_id){unlinked.missions++;continue}missions.set(m.id,m.agent_app_id);agents.get(m.agent_app_id).missions++}
 for(const [type,field] of [["UniversityMissionEvaluation","evaluations"],["UniversityTranscriptEvent","transcripts"]])for(const r of get(type).filter(eligible)){const id=missions.get(r.mission_run_id);if(!id){unlinked[field]++;continue}agents.get(id)[field]++}
 for(const r of get("UniversityCompetencyEvidence").filter(eligible)){const b=missions.get(r.baseline_mission_id),t=missions.get(r.retest_mission_id);if(!b||!t||b!==t){unlinked.competencies++;continue}const c=agents.get(b).competencies;c[["revoked","provisional"].includes(r.status)?r.status:"other"]++}
 return {schema:"evercraft.university-evidence-index.v1",records:records.size,agents:[...agents.values()].sort((a,b)=>a.id.localeCompare(b.id)),unlinked,authority:"historical_read_only",currentCompetencyVerified:false,executionAuthority:false};
}
export {indexUniversityEvidence};
