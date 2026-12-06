// Synthetic-only attribution binding candidate. No identity, acceptance or settlement authority.
import {createHash} from 'node:crypto';
import {evaluateContributionScenario} from './contribution-scenario.mjs';
const token=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const hold=reason=>({schema:'evercraft.contribution.bound-scenario.v1',state:'held',reason,simulation:true,payout_authorized:false});
export function fixtureContributionId({project,contributor,artifact_sha256}={}){
 if(!token(project)||!token(contributor)||!digest(artifact_sha256))throw Error('invalid_fixture_identity');
 return 'contrib-'+hash(['evercraft.fixture.contribution.v1',project,contributor,artifact_sha256]);
}
export function evaluateBoundContributionScenario(input){
 if(!exact(input,['mode','release','contributions','agreements','events'])||input.mode!=='synthetic_fixture_only')return hold('simulation_only');
 const {release,contributions,agreements,events}=input;
 if(!exact(release,['project','id','manifest_sha256','state','included'])||!token(release.project)||!token(release.id)||!digest(release.manifest_sha256)||release.state!=='fixture_release_reviewed'||!Array.isArray(release.included)||release.included.length<1||release.included.length>100||!Array.isArray(contributions)||contributions.length<1||contributions.length>100||!Array.isArray(agreements)||agreements.length<1||agreements.length>100||!Array.isArray(events)||events.length>10000)return hold('invalid_scope');
 const accepted=new Map(),reviews=new Set();
 for(const c of contributions){
   if(!exact(c,['id','project','contributor','artifact_sha256','review_ref','state'])||c.project!==release.project||!token(c.contributor)||!digest(c.artifact_sha256)||!token(c.review_ref)||c.state!=='fixture_human_accepted')return hold('unaccepted_contribution');
   if(c.id!==fixtureContributionId(c)||accepted.has(c.id)||reviews.has(c.review_ref))return hold('identity_or_review_collision');
   accepted.set(c.id,c);reviews.add(c.review_ref);
 }
 const included=new Set();
 for(const i of release.included){
   if(!exact(i,['contribution','artifact_sha256'])||!accepted.has(i.contribution)||included.has(i.contribution)||i.artifact_sha256!==accepted.get(i.contribution).artifact_sha256)return hold('release_artifact_mismatch');
   included.add(i.contribution);
 }
 if(accepted.size!==included.size)return hold('unlinked_accepted_contribution');
 const agreementIds=new Set(),covered=new Set();
 for(const a of agreements){
   if(!a||!included.has(a.contribution)||a.contributor!==accepted.get(a.contribution).contributor||a.release!==release.id||covered.has(a.contribution)||agreementIds.has(a.id))return hold('agreement_attribution_mismatch');
   agreementIds.add(a.id);covered.add(a.contribution);
 }
 if(covered.size!==included.size)return hold('missing_contribution_terms');
 // Bind each fictional sale/refund to the reviewed release manifest, not merely a product name.
 const mapped=[];
 for(const e of events){
   if(!exact(e,['id','kind','line','release','release_manifest_sha256','currency','date','amount_cents'])||e.release!==release.id||e.release_manifest_sha256!==release.manifest_sha256)return hold('settlement_release_mismatch');
   const {release_manifest_sha256,...event}=e;mapped.push(event);
 }
 const result=evaluateContributionScenario({mode:'synthetic_fixture_only',release:release.id,agreements,events:mapped});
 if(result.state!=='calculated_fixture')return hold(result.reason);
 // Sort bindings before hashing, so reordered reviewed inputs have the same attribution fingerprint.
 const bindings=[...included].sort().map(id=>{
   const c=accepted.get(id),a=agreements.find(x=>x.contribution===id);
   return [id,c.contributor,c.artifact_sha256,c.review_ref,a.id,a.from,a.through,a.bps,a.state];
 });
 const fingerprint=hash(['evercraft.fixture.release-attribution.v1',release.project,release.id,release.manifest_sha256,bindings]);
 return {schema:'evercraft.contribution.bound-scenario.v1',state:'calculated_fixture',simulation:true,payout_authorized:false,release:release.id,release_manifest_sha256:release.manifest_sha256,attribution_sha256:fingerprint,linked_contributions:included.size,result};
}
