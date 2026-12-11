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
