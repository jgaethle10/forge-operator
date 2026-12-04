// Bind the existing KAIDANCE company cycle to the existing admitted Core.
// No independent scheduler, mission admission, field publication or R&D worker.
import path from 'node:path';

export const COMPANY_HEARTBEAT_OWNER_FLAG = 'SYSTEMIA_KAIDANCE_COMPANY_HEARTBEAT_ENABLED';

export function planOwnedCompanyHeartbeat({enabled=false, workspaceRoot='', privateResearchRoot=''}={}) {
  if(typeof enabled!=='boolean') throw Error('company_heartbeat_owner_opt_in_invalid');
  if(!enabled) return {
    enabled:false,service_env:{},mission_sources:[],
    service_added:false,new_scheduler_created:false
  };
  if(typeof workspaceRoot!=='string'||!path.isAbsolute(workspaceRoot)||
     workspaceRoot.includes('\0')||workspaceRoot.split(path.sep).includes('..'))
    throw Error('company_heartbeat_workspace_invalid');
  const outDir=path.join(workspaceRoot,'kaidance-company-heartbeat');
  if(typeof privateResearchRoot!=='string'||(privateResearchRoot&&
    (!path.isAbsolute(privateResearchRoot)||path.normalize(privateResearchRoot)!==privateResearchRoot||
     privateResearchRoot.includes('\0')||privateResearchRoot===workspaceRoot||
     privateResearchRoot.startsWith(workspaceRoot+path.sep))))
    throw Error('private_research_owner_root_invalid');
  // Only the trusted owner runtime environment can supply this binding.
  // No path from mission content, caller input, or public configuration.
  const rdEnv=privateResearchRoot?{
    SYSTEMIA_KAIDANCE_RD_CONTINUITY_ENABLED:'true',
    SYSTEMIA_KAIDANCE_RD_PRIVATE_STATE_ROOT:privateResearchRoot,
  }:{};
  return {
    enabled:true,
    out_dir:outDir,
    service_env:{SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR:outDir,...rdEnv},
    ...(privateResearchRoot?{private_research_reader_enabled:true}:{}),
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
