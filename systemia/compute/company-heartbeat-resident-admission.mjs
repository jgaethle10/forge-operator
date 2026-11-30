// Optional source-only Company/Kennedy bridge into the EXISTING Yard-managed
// Systemia Core resident. Explicit owner admission; never creates a scheduler.
import path from 'node:path';

export function planCompanyHeartbeatResidentAdmission({
  enabled=false,kennedyQualityEnabled=false,workspaceRoot=''
}={}){
  if(enabled!==true){
    return {enabled:false,environment:{},mission_source:null,
      kennedy_quality_enabled:false,no_additional_resident:true};
  }
  if(typeof workspaceRoot!=='string'||!path.isAbsolute(workspaceRoot)||
     path.resolve(workspaceRoot)!==workspaceRoot||
     workspaceRoot==='/'||workspaceRoot.includes('\0'))
    throw Error('company_heartbeat_private_absolute_workspace_required');
  const out=path.join(workspaceRoot,'kaidance-company-heartbeat');
  const environment={SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR:out};
  if(kennedyQualityEnabled===true){
    // Producer still needs independent rights/provenance validation. The
    // explicit path does not create, fabricate or populate any evidence.
    environment.SYSTEMIA_KENNEDY_QUALITY_RECEIPT_FILE=
      path.join(workspaceRoot,'kennedy-quality','latest.json');
  }
  return {
    enabled:true,environment,
    kennedy_quality_enabled:kennedyQualityEnabled===true,
    mission_source:{
      source_key:'kaidance-company-heartbeat',
      path:'kaidance-company-heartbeat/mission-snapshot.json',
      required:false,stale_after_seconds:900
    },
    no_additional_resident:true
  };
}
