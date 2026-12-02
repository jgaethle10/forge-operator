// Medical Discovery admission piggybacks on the existing single company
// heartbeat owned by Systemia Core. No timer, process, or second heartbeat.
import fs from 'node:fs';
import path from 'node:path';

const COMPANY='kaidance-company-heartbeat';
const MEDICAL='kaidance-medical-discovery';

function ownedPrivateDir(dir,{create=false,workspace=false}={}) {
  if(create&&!fs.existsSync(dir))fs.mkdirSync(dir,{mode:0o700});
  const stat=fs.lstatSync(dir);
  if(stat.isSymbolicLink()||!stat.isDirectory()||
    typeof process.getuid!=='function'||stat.uid!==process.getuid()||
    (!workspace&&(stat.mode&0o077)!==0)||
    (workspace&&![0o700,0o750].includes(stat.mode&0o777)))
    throw Error('medical_core_private_directory_required');
  if(fs.realpathSync(dir)!==dir)throw Error('medical_core_private_realpath_required');
  return dir;
}

export function prepareMedicalCoreBindings({
  admission=null,workspaceRoot,companyHeartbeat=null
}={}) {
  if(admission===null||admission===undefined)
    return {status:'not_admitted',env:{},missionSources:[],
      service_added:false,new_scheduler_created:false};
  if(admission?.enabled!==true||Object.keys(admission).some(k=>k!=='enabled'))
    throw Error('medical_core_explicit_admission_required');
  if(typeof workspaceRoot!=='string'||!path.isAbsolute(workspaceRoot))
    throw Error('medical_core_absolute_workspace_required');
  const workspace=path.resolve(workspaceRoot);
  ownedPrivateDir(workspace,{workspace:true});
  // The main-line company owner admission must already have been granted
  // by planOwnedCompanyHeartbeat. Medical Discovery can never grant it.
  const expectedCompany=path.join(workspace,COMPANY);
  if(companyHeartbeat?.enabled!==true||
    companyHeartbeat.out_dir!==expectedCompany||
    companyHeartbeat.service_env?.SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR!==expectedCompany||
    companyHeartbeat.new_scheduler_created!==false)
    throw Error('medical_core_existing_heartbeat_required');
  ownedPrivateDir(expectedCompany);
  // Exact private sibling: preserve the original company's output location,
  // do not mint a second company directory or alter its existing state.
  const medicalDir=ownedPrivateDir(path.join(workspace,MEDICAL),{create:true});
  return {
    status:'admitted_private_paths_only',
    env:{
      SYSTEMIA_MEDICAL_DISCOVERY_OUT_DIR:medicalDir,
      SYSTEMIA_MEDICAL_DISCOVERY_ENABLED:'true'
    },
    missionSources:[{
      source_key:'kaidance-medical-discovery',
      path:MEDICAL+'/mission-snapshot.json',
      required:false,stale_after_seconds:900
    }],
    existing_company_heartbeat:expectedCompany,
    service_added:false,new_scheduler_created:false,
    research_history_handoff_required:true,
    publication_authorized:false
  };
}
