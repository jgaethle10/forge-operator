// Explicit owner-local Systemia admission for Becoming; never a second clock.
// The existing Worlds/Saban supervisor service is the only execution parent.
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

export const BECOMING_OWNER_FLAG='SYSTEMIA_BECOMING_CONTINUITY_ENABLED';
export function planOwnedBecomingWorlds({
 admission=null,workspaceRoot='',stagingRoot=path.join(os.homedir(),
 '.local/share/evercraft/storage/engineering')
}={}){
 if(admission==null)return {enabled:false,service_env:{},mission_sources:[],
  service_added:false,new_scheduler_created:false,code_write_authorized:false};
 if(typeof admission!=='object'||Array.isArray(admission)||
  admission.enabled!==true)throw Error('becoming_explicit_owner_admission_required');
 const commit=admission.source_commit,stage=admission.source_dir;
 if(typeof commit!=='string'||!/^[a-f0-9]{40}$/.test(commit))
  throw Error('becoming_source_commit_invalid');
 if(typeof workspaceRoot!=='string'||!path.isAbsolute(workspaceRoot)||
  workspaceRoot.includes('\0'))throw Error('becoming_private_workspace_required');
 if(typeof stagingRoot!=='string'||!path.isAbsolute(stagingRoot)||
  stagingRoot.includes('\0'))throw Error('becoming_staging_root_invalid');
 const expected=path.join(path.resolve(stagingRoot),'becoming-worlds-pinned-'+commit.slice(0,12));
 if(typeof stage!=='string'||stage!==expected||stage.includes('\0'))
  throw Error('becoming_source_stage_not_exact_pin');
 // The user-owned pinned stage must already exist. A missing or redirected
 // source is not an authorization to fetch, follow symlinks, or create it.
 try{
  if(!fs.statSync(stage).isDirectory()||fs.lstatSync(stage).isSymbolicLink()||
     fs.realpathSync(stage)!==stage||
     !fs.realpathSync(path.dirname(stage)).startsWith(fs.realpathSync(stagingRoot)))
    throw Error('becoming_stage_unsafe');
 }catch{throw Error('becoming_stage_missing_or_untrusted')}
 const parentOut=path.join(workspaceRoot,'kaidance-worlds-saban-review');
 return {
  enabled:true,owner_admitted:true,source_pin:commit,
  service_env:{
   SYSTEMIA_KAIDANCE_SABAN_WORLD_REVIEW_OUT_DIR:parentOut,
   SYSTEMIA_BECOMING_CONTINUITY_ENABLED:'true',
   SYSTEMIA_BECOMING_STAGE_SOURCE_DIR:stage,
   SYSTEMIA_BECOMING_STAGE_COMMIT:commit
  },
  mission_sources:[{
   source_key:'kaidance-becoming-worlds-continuity',
   path:'kaidance-becoming-worlds-continuity/mission-snapshot.json',
   required:false,stale_after_seconds:900
  }],
  service_added:false,new_scheduler_created:false,code_write_authorized:false
 };
}
