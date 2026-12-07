// Bind the existing KAIDANCE company cycle to the existing admitted Core.
// No independent scheduler, mission admission, field publication or R&D worker.
import path from 'node:path';

export const COMPANY_HEARTBEAT_OWNER_FLAG = 'SYSTEMIA_KAIDANCE_COMPANY_HEARTBEAT_ENABLED';

export function planOwnedCompanyHeartbeat({enabled=false, internalOpsEnabled=false, workspaceRoot=''}={}) {
  if(typeof internalOpsEnabled!=='boolean'||internalOpsEnabled&&!enabled) throw Error('internal_ops_owner_opt_in_invalid');
  if(typeof enabled!=='boolean') throw Error('company_heartbeat_owner_opt_in_invalid');
  if(!enabled) return {
    enabled:false,service_env:{},mission_sources:[],
    service_added:false,new_scheduler_created:false
  };
  if(typeof workspaceRoot!=='string'||!path.isAbsolute(workspaceRoot)||
     workspaceRoot.includes('\0')||workspaceRoot.split(path.sep).includes('..'))
    throw Error('company_heartbeat_workspace_invalid');
  const outDir=path.join(workspaceRoot,'kaidance-company-heartbeat');
  return {
    enabled:true,
    out_dir:outDir,
    service_env:{SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR:outDir,...(internalOpsEnabled?{SYSTEMIA_KAIDANCE_INTERNAL_OPS_ENABLED:'true',SYSTEMIA_KAIDANCE_INTERNAL_OPS_LOCAL_AI:'false',SYSTEMIA_INTERNAL_OPS_ON_DEMAND_MODEL:'false'}:{})},
    mission_sources:[{
      source_key:'kaidance-company-heartbeat',
      path:'kaidance-company-heartbeat/mission-snapshot.json',
      required:false,
      stale_after_seconds:900,
    }],
    service_added:false,new_scheduler_created:false,
    private_research_export_enabled:false,
    autonomous_research_authorized:false,
    publication_authorized:false,
  };
}
