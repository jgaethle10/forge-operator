// Owner-requested, deterministic placement of Medical Discovery beneath
// the EXISTING Systemia Core supervisor. No scheduler or service is created.
import fs from 'node:fs';
import path from 'node:path';

const PRIVATE_ROOT='.private-medical-discovery';
const COMPANY='kaidance-company-heartbeat';
const MEDICAL='kaidance-medical-discovery';

function privateDir(dir,{create=false,allowWorkspace=false}={}){
 if(create && !fs.existsSync(dir))fs.mkdirSync(dir,{mode:0o700});
 const stat=fs.lstatSync(dir);
 if(stat.isSymbolicLink()||!stat.isDirectory()||
   typeof process.getuid!=='function'||stat.uid!==process.getuid()||
   (!allowWorkspace && (stat.mode&0o077)!==0))
  throw Error('medical_core_private_directory_required');
 return dir;
}

export function prepareMedicalCoreBindings({admission=null,workspaceRoot}={}){
 if(admission===null||admission===undefined)
  return {status:'not_admitted',env:{},missionSources:[]};
 if(admission?.enabled!==true||Object.keys(admission).some(k=>k!=='enabled'))
  throw Error('medical_core_explicit_admission_required');
 if(typeof workspaceRoot!=='string'||!path.isAbsolute(workspaceRoot))
  throw Error('medical_core_absolute_workspace_required');
 // The existing Core workspace can be 0750; all medical descendants are 0700.
 const workspace=path.resolve(workspaceRoot);
 privateDir(workspace,{allowWorkspace:true});
 const parent=privateDir(path.join(workspace,PRIVATE_ROOT),{create:true});
 const companyDir=privateDir(path.join(parent,COMPANY),{create:true});
 const medicalDir=privateDir(path.join(parent,MEDICAL),{create:true});
 if(fs.realpathSync(parent)!==parent||
   fs.realpathSync(companyDir)!==companyDir||
   fs.realpathSync(medicalDir)!==medicalDir)
  throw Error('medical_core_private_realpath_required');
 return {
  status:'admitted_private_paths_only',
  env:{
   SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR:companyDir,
   SYSTEMIA_MEDICAL_DISCOVERY_OUT_DIR:medicalDir,
   SYSTEMIA_MEDICAL_DISCOVERY_ENABLED:'true'
  },
  // Optional existing mission publisher sources; a missing file is SKIPPED,
  // not a synthetic medical claim or proof of a live owned resident.
  missionSources:[
   {source_key:'kaidance-company-heartbeat',
    path:PRIVATE_ROOT+'/'+COMPANY+'/mission-snapshot.json',
    required:false,stale_after_seconds:900},
   {source_key:'kaidance-medical-discovery',
    path:PRIVATE_ROOT+'/'+MEDICAL+'/mission-snapshot.json',
    required:false,stale_after_seconds:900}
  ]
 };
}
