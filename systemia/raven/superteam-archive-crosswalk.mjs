// Read-only historical evidence crosswalk. No import, activation or instruction replay.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const bounded=(v,n=240)=>typeof v==='string'&&v.trim().length>0&&v.length<=n;
const norm=x=>x.trim().toLowerCase();
const unique=a=>new Set(a).size===a.length;
const load=name=>JSON.parse(readFileSync(new URL(name,import.meta.url),'utf8'));
const dnaNames=new Set(['sentinel','juniper']);
export function reconcileHistoricalProfiles({originalBytes,expectedSha256,registry=load('./superteam-recovery.json'),definitions=load('./superteam-modern-profiles.json')}={}){
 if(!Buffer.isBuffer(originalBytes)||originalBytes.length<1||originalBytes.length>2_000_000||
    typeof expectedSha256!=='string'||! /^[a-f0-9]{64}$/.test(expectedSha256)||sha(originalBytes)!==expectedSha256)
  throw Error('original archive digest mismatch or invalid size');
 const archive=JSON.parse(originalBytes.toString('utf8').replace(/^\uFEFF/,''));
 if(archive?.source_app!=='Raven Nexus'||!bounded(archive.appId)||!Array.isArray(archive.datasets)||
    archive.datasets.length>32||!archive.datasets.every(d=>d&&bounded(d.entity)&&Array.isArray(d.records)&&d.records.length<=2000)||
    !unique(archive.datasets.map(d=>d.entity)))throw Error('invalid historical archive envelope');
 const roles=archive.datasets.find(d=>d.entity==='AgentRoleProfile')?.records;
 const dna=archive.datasets.find(d=>d.entity==='AgentDNAProtocol')?.records;
 const rounds=archive.datasets.find(d=>d.entity==='AgentGrandRoundsProgram')?.records??[];
 if(!Array.isArray(roles)||!roles.length||!Array.isArray(dna)||
    !roles.every(x=>x&&bounded(x.id)&&bounded(x.profile_key)&&bounded(x.agent_name)&&Array.isArray(x.primary_role_archetypes)&&x.primary_role_archetypes.every(y=>bounded(y)))||
    !unique(roles.map(x=>x.id))||!unique(roles.map(x=>x.profile_key))||
    !dna.every(x=>x&&bounded(x.id)&&bounded(x.name))||!unique(dna.map(x=>x.id))||
    !rounds.every(x=>x&&bounded(x.id)&&bounded(x.agent_name))||!unique(rounds.map(x=>x.id)))throw Error('invalid historical records');
 const agents=registry?.agents,profiles=definitions?.profiles;
 if(!Array.isArray(agents)||!Array.isArray(profiles)||!agents.every(x=>x&&bounded(x.id))||
    !unique(agents.map(x=>x.id))||!profiles.every(x=>x&&bounded(x.agent_id)&&bounded(x.name)&&bounded(x.title)&&agents.some(a=>a.id===x.agent_id))||
    !unique(profiles.map(x=>x.agent_id)))throw Error('invalid modern roster');
 // Names are discovery hints only. Exact historical IDs and original revision
 // evidence are retained for private human review; never silently bind an alias.
 const rows=profiles.map(p=>{
  const matches=roles.filter(r=>norm(r.agent_name)===norm(p.name));
  return {candidate_agent_id:p.agent_id,modern_title:p.title,
    state:matches.length===1?'name_match_review_required':matches.length?'ambiguous_historical_name':'no_role_profile_in_this_archive',
    historical_records:matches.map(r=>({record_id:r.id,profile_key:r.profile_key,record_sha256:sha(JSON.stringify(r)),historical_role_archetypes:r.primary_role_archetypes})),
    grand_round_record_ids:rounds.filter(r=>norm(r.agent_name)===norm(p.name)).map(r=>r.id),
    immutable_identity_verified:false,role_equivalence_verified:false,execution_authorized:false};
 });
 const unmatched=roles.filter(r=>!profiles.some(p=>norm(p.name)===norm(r.agent_name))).map(r=>({
   record_id:r.id,profile_key:r.profile_key,record_sha256:sha(JSON.stringify(r)),historical_name:r.agent_name,
   state:'historical_only_classification_review_required',execution_authorized:false}));
 const embedded=dna.map(d=>({record_id:d.id,record_sha256:sha(JSON.stringify(d)),name:d.name,
   historically_declared_embedded:d.embedded_across_all_agents===true,counts_as_agent:d.counts_as_agent===true,
   recognized_name:dnaNames.has(norm(d.name)),runtime_verified:false}));
 return {schema:'evercraft.superteam.historical-profile-review.v1',archive_sha256:expectedSha256,
  source_app:archive.source_app,source_app_id:archive.appId,
  counts:{historical_role_records:roles.length,modern_profiles:profiles.length,
   single_name_matches:rows.filter(r=>r.state==='name_match_review_required').length,
   ambiguous_name_matches:rows.filter(r=>r.state==='ambiguous_historical_name').length,
   modern_without_role_record:rows.filter(r=>r.state==='no_role_profile_in_this_archive').length,
   historical_unmatched:unmatched.length,dna_records:dna.length,grand_round_records:rounds.length},
  rows,unmatched_historical:unmatched,embedded_dna:embedded,
  historic_roster_complete_verified:false,archive_origin_independently_verified:false,
  rights_privacy_verified:false,profile_replacement_authorized:false,execution_authorized:false};
}

// Exact recovered snapshot review, not reconstruction of original database bytes.
// Explicit kind keeps institutional doctrine separate from agent qualifications.
export function reviewHistoricalLearning({snapshotBytes,expectedSha256,kind,definitions=load('./superteam-modern-profiles.json')}={}){
 if(!Buffer.isBuffer(snapshotBytes)||snapshotBytes.length<1||snapshotBytes.length>2_000_000||
    typeof expectedSha256!=='string'||!/^[a-f0-9]{64}$/.test(expectedSha256)||sha(snapshotBytes)!==expectedSha256)
  throw Error('learning snapshot digest or size invalid');
 if(!['education','leadership'].includes(kind))throw Error('unknown snapshot kind');
 const text=new TextDecoder('utf-8',{fatal:true}).decode(snapshotBytes);
 const lines=text.split(/\r?\n/),begin=lines.indexOf('BEGIN_RECORDS_JSONL'),end=lines.indexOf('END_RECORDS_JSONL');
 if(begin<1||end<=begin+1||lines.lastIndexOf('BEGIN_RECORDS_JSONL')!==begin||
    lines.lastIndexOf('END_RECORDS_JSONL')!==end||lines.slice(end+1).some(x=>x.trim())||end-begin>3001||
    (kind==='education'?!lines[0].startsWith('EVERCRAFT PRIVATE AGENT EDUCATION RECOVERY | '):
     !lines[0].startsWith('EVERCRAFT CANON | SOURCE RECOVERY | ')))throw Error('invalid snapshot framing');
 const profiles=definitions?.profiles;
 if(!Array.isArray(profiles)||profiles.length>2000||!profiles.every(p=>p&&bounded(p.agent_id)&&bounded(p.name))||
    !unique(profiles.map(p=>p.agent_id)))throw Error('invalid modern profiles');
 const seen=new Set(),records=[];
 for(const line of lines.slice(begin+1,end)){
  const envelope=JSON.parse(line);
  const entity=kind==='leadership'?'LeadershipCanon':envelope?.source_entity;
  const r=kind==='leadership'?envelope:envelope?.record;
  if(!r||!bounded(r.id)||!['AgentEducationRecord','CompetencyRecord','LeadershipCanon'].includes(entity)||
     (kind==='education'&&entity==='LeadershipCanon')||
     (kind==='leadership'&&Object.hasOwn(r,'record')))throw Error('invalid learning record');
  const key=entity+':'+r.id;
  if(seen.has(key))throw Error('duplicate learning record');
  seen.add(key);
  const name=entity==='AgentEducationRecord'?r.agent_name:entity==='CompetencyRecord'?r.learner_name:null;
  if(entity!=='LeadershipCanon'&&!bounded(name))throw Error('missing historical learner name');
  if(entity==='CompetencyRecord'&&r.learner_type!=='evercraft_agent'&&r.learner_type!=='agent')
   throw Error('non-agent competency held');
  const matches=name===null?[]:profiles.filter(p=>norm(p.name)===norm(name));
  const state=entity==='LeadershipCanon'?'institutional_doctrine_review_required':
    matches.length===1?'name_match_review_required':matches.length>1?'ambiguous_modern_name':'unmatched_historical_name';
  const optional=v=>v===null||v===undefined?null:bounded(v,240)?v:null;
  records.push({source_entity:entity,record_id:r.id,record_sha256:sha(JSON.stringify(r)),source_line_sha256:sha(line),
    historical_learner_name:name,source_learner_id:optional(r.learner_id),source_mission_id:optional(r.mission_id??r.source_mission_id),
    candidate_agent_ids:matches.map(p=>p.agent_id),state,
    historical_status:optional(r.review_status??r.status),historical_backfill:r.historical_backfill===true,
    historical_competency_level:entity==='CompetencyRecord'?optional(r.level):null,
    historical_retest_by:entity==='CompetencyRecord'?optional(r.expires_or_retest_by):null,
    competency_limitations_present:entity==='CompetencyRecord'&&Array.isArray(r.limitations)&&r.limitations.length>0,
    identity_verified:false,competency_currently_verified:false,execution_authorized:false});
 }
 const counts={};for(const r of records)counts[r.source_entity]=(counts[r.source_entity]??0)+1;
 return {schema:'evercraft.superteam.historical-learning-review.v1',snapshot_kind:kind,snapshot_sha256:expectedSha256,
  record_counts:counts,records,matched_candidate_count:new Set(records.filter(r=>r.state==='name_match_review_required').flatMap(r=>r.candidate_agent_ids)).size,
  independent_source_origin_verified:false,database_original_bytes_verified:false,rights_privacy_verified:false,
  commissioning_evidence_eligible:false,execution_authorized:false};
}

// Review bounded historical trace/receipt batches; retain no payload prose,
// creator metadata, or instruction text in the resulting index.
export function reviewHistoricalWork({batches,definitions=load('./superteam-modern-profiles.json')}={}){
 const profiles=definitions?.profiles;
 if(!Array.isArray(profiles)||profiles.length>2000||
    !profiles.every(p=>p&&bounded(p.agent_id)&&bounded(p.name))||!unique(profiles.map(p=>p.agent_id))||
    !Array.isArray(batches)||!batches.length||batches.length>32)throw Error('invalid work review inputs');
 const entitySet=['AgentWorkTrace','AgentMemoryExecutionReceipt'];
 const index=new Map(),snapshots=[],seenSources=new Set();
 const scalar=x=>bounded(x)?x:null;
 for(const b of batches){
  if(!b||!entitySet.includes(b.entity)||!Buffer.isBuffer(b.snapshotBytes)||
     b.snapshotBytes.length<1||b.snapshotBytes.length>2_000_000||
     typeof b.expectedSha256!=='string'||! /^[a-f0-9]{64}$/.test(b.expectedSha256)||
     sha(b.snapshotBytes)!==b.expectedSha256)throw Error('invalid work snapshot digest or size');
  const batchKey=b.entity+':'+b.expectedSha256;
  if(seenSources.has(batchKey))throw Error('duplicate snapshot');
  seenSources.add(batchKey);
  const raw=new TextDecoder('utf-8',{fatal:true}).decode(b.snapshotBytes);
  let records;
  if(b.entity==='AgentMemoryExecutionReceipt'){
   const v=JSON.parse(raw);
   if(v?.source_app!=='Raven Nexus'||v.entity!==b.entity||!Array.isArray(v.records))throw Error('invalid memory receipt envelope');
   records=v.records;
  }else{
   records=raw.trim().split(/\r?\n/).map(line=>JSON.parse(line));
  }
  if(!records.length||records.length>2000)throw Error('invalid record count');
  const local=new Set();
  for(const x of records){
   const key=b.entity+':'+x?.id;
   const sourceKey=b.entity==='AgentWorkTrace'?x?.trace_id:x?.receipt_id;
   if(!x||!bounded(x.id)||!bounded(sourceKey)||!bounded(x.agent_name)||!bounded(x.dispatch_order_id)||local.has(key))
    throw Error('invalid or duplicate record within snapshot');
   local.add(key);
   const digest=sha(JSON.stringify(x)),matches=profiles.filter(p=>norm(p.name)===norm(x.agent_name));
   const entry=index.get(key)??{source_entity:b.entity,record_id:x.id,versions:[]};
   const existing=entry.versions.find(v=>v.record_sha256===digest);
   if(existing){existing.snapshot_sha256_refs.push(b.expectedSha256);continue;}
   entry.versions.push({record_sha256:digest,snapshot_sha256_refs:[b.expectedSha256],
    source_event_id:sourceKey,dispatch_order_id:x.dispatch_order_id,historical_agent_name:x.agent_name,
    candidate_agent_ids:matches.map(p=>p.agent_id),
    identity_state:matches.length===1?'name_match_review_required':matches.length?'ambiguous_modern_name':'unmatched_historical_name',
    historical_phase:scalar(x.phase),historical_status:scalar(x.status),
    historical_preflight_status:scalar(x.preflight_status),historical_writeback_status:scalar(x.writeback_status),
    historical_canary_pass:x.canary_pass===true,source_is_sample:x.is_sample===true,
    evidence_ref_count:Array.isArray(x.evidence_refs)?x.evidence_refs.length:0});
   index.set(key,entry);
  }
  snapshots.push({entity:b.entity,snapshot_sha256:b.expectedSha256,record_count:records.length});
 }
 const rows=[...index.values()].map(x=>({...x,state:x.versions.length>1?'conflicting_record_versions_review_required':'historical_record_review_required',
  immutable_identity_verified:false,execution_verified:false,memory_writeback_verified:false,execution_authorized:false}));
 return {schema:'evercraft.superteam.historical-work-review.v1',snapshots,rows,
  input_record_count:snapshots.reduce((s,x)=>s+x.record_count,0),distinct_entity_record_count:rows.length,
  conflicting_record_count:rows.filter(x=>x.versions.length>1).length,
  identical_repeat_count:rows.reduce((s,x)=>s+x.versions.reduce((n,v)=>n+v.snapshot_sha256_refs.length-1,0),0),
  source_origin_independently_verified:false,coverage_verified:false,commissioning_evidence_eligible:false,execution_authorized:false};
}
