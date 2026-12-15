// Existing Clip resident may invoke this bounded sibling lane. No timer, new
// grant, account enrollment, or editorial approval is created here.
import fs from 'node:fs';
import path from 'node:path';
import {readJournalClipHandoff,journalStoryResourceRef} from '../evercraft-home/clip-journal-publish-adapter.mjs';
import {assertLiveJournalForFacebook,publishGeneralJournalFacebookFromHome} from '../evercraft-home/clip-journal-facebook-general.mjs';
const schema='evercraft.clip.general-journal-cycle.v1';
const slugValid=s=>typeof s==='string'&&s.length<=140&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);
const clean=v=>String(v??'').trim();
function privateRoot(repo,root){
 if(!path.isAbsolute(root||''))throw Error('claim_root_required');
 const p=path.resolve(root),r=fs.realpathSync(repo),s=fs.lstatSync(p);
 if(!s.isDirectory()||fs.realpathSync(p)!==p||(s.mode&0o777)!==0o700||
   (typeof process.getuid==='function'&&s.uid!==process.getuid())||
   p===r||p.startsWith(r+path.sep)||r.startsWith(p+path.sep))throw Error('claim_root_untrusted');
 return p;
}
function readIndex(repo){
 const file=path.join(repo,'public','journal','index.json');
 const st=fs.lstatSync(file);
 if(!st.isFile()||fs.realpathSync(file)!==file||st.size>2*1024*1024)throw Error('index_untrusted');
 const index=JSON.parse(fs.readFileSync(file,'utf8'));
 if(index.schema!=='evercraft.journal.index.v1'||!Array.isArray(index.stories)||index.stories.length>500)throw Error('index_invalid');
 if(index.live_edition!==true)return [];
 const rows=index.stories;
 if(new Set(rows.map(x=>x.slug)).size!==rows.length)throw Error('index_duplicate_slug');
 return rows;
}
function claimed(root,slug){
 try{fs.lstatSync(path.join(root,slug+'.json'));return true;}
 catch(e){if(e.code==='ENOENT')return false;throw e;}
}
export async function runGeneralJournalPublishCycle({
 repoRoot,stateRoot,subjectRef,credentialStateDir,expectedPageId,
 enabled=false,publisherEnabled=false,writePermissionVerified=false,
 authorizeStory=()=>({decision:'deny'}),publisher=publishGeneralJournalFacebookFromHome,
 now=()=>new Date().toISOString(),fetchImpl,resolveCredential,
}={}){
 const result={schema,state:'held',discovered:0,prior_claims:0,authorization_holds:0,
  source_holds:0,attempts:0,provider_confirmed:0,publication_authority_granted:false,
  automatic_retry_allowed:false,secret_material_returned:false};
 if(enabled!==true)return {...result,state:'disabled'};
 if(publisherEnabled!==true||writePermissionVerified!==true||!clean(subjectRef)||
  subjectRef==='system:cfb-clip-publisher'||!clean(credentialStateDir)||
  !/^[1-9][0-9]{5,19}$/.test(clean(expectedPageId)))return {...result,state:'held_configuration'};
 let repo,root,rows;
 try{repo=fs.realpathSync(repoRoot);root=privateRoot(repo,stateRoot);rows=readIndex(repo);}
 catch{return {...result,state:'held_source_or_state_root'};}
 result.discovered=rows.length;
 for(const row of rows){
  if(!slugValid(row?.slug)||typeof row.story_id!=='string'||!clean(row.story_id)||row.story_id.includes('cfb-power-rankings')||
     /^college-football-power-rankings-/.test(row.slug)){result.source_holds++;continue;}
  try{
   if(claimed(root,row.slug)){result.prior_claims++;continue;}
   const {handoff}=readJournalClipHandoff(repo,row.slug);
   if(handoff.story_id!==row.story_id||handoff.canonical_url!==row.canonical_url||handoff.title!==row.title||
     !handoff.derivatives?.some(d=>d.platform==='facebook'&&clean(d.copy)))throw Error('index_binding');
   assertLiveJournalForFacebook({repoRoot:repo,slug:row.slug,handoff,now:new Date(now())});
  }catch{result.source_holds++;continue;}
  const resource_ref=journalStoryResourceRef(row.slug);
  let decision;
  try{decision=await authorizeStory({subject_ref:subjectRef,product:'evercraft-home',scope:'home.clip.publish',resource_ref,at:now()});}
  catch{result.authorization_holds++;continue;}
  if(decision?.schema!=='evercraft.passport.authorization-decision.v1'||decision.decision!=='allow'||
     decision.subject_ref!==subjectRef||decision.product!=='evercraft-home'||
     decision.scope!=='home.clip.publish'||decision.resource_ref!==resource_ref||
     !clean(decision.grant_id)||decision.mutation_performed!==false){
   result.authorization_holds++;continue;
  }
  // Exactly one native publisher invocation per cycle, including failures.
  // The shared Home claim root guards concurrent and interrupted POSTs.
  result.attempts=1;result.story_slug=row.slug;
  try{
   const receipt=await publisher({repoRoot:repo,slug:row.slug,stateRoot:root,credentialStateDir,
    authorizationRef:'passport-grant:'+decision.grant_id,expectedPageId,
    publisherEnabled:true,writePermissionVerified:true,...(fetchImpl?{fetchImpl}:{}),
    ...(resolveCredential?{resolveCredential}:{})});
   if(receipt?.schema!=='evercraft.home.clip-journal-publish-receipt.v1'||receipt.slug!==row.slug||
      receipt.story_id!==row.story_id||receipt.destination!=='facebook-page')return {...result,state:'held_receipt_unverified'};
   if(receipt.state==='published'&&receipt.durable_claim_recorded===true&&clean(receipt.provider_remote_id)&&clean(receipt.provider_post_url)){
    return {...result,state:'provider_confirmed',provider_confirmed:1,provider_remote_id:receipt.provider_remote_id,provider_post_url:receipt.provider_post_url};
   }
   return {...result,state:'held_native_publisher',native_state:clean(receipt.state)||'unknown'};
  }catch{
   // Native publisher keeps an uncertain write claimed. A preflight failure
   // before the claim may be inspected again; never clear an existing claim.
   return {...result,state:'held_native_exception'};
  }
 }
 return {...result,state:rows.length?'no_eligible_story':'no_live_edition'};
}
