// Explicit local Core admission for the EXISTING company heartbeat.
// Only deterministic owner-private paths; no arbitrary path or model provider.
import fs from 'node:fs';
import path from 'node:path';
export function internalOpsCoreBindings({admission,workspaceRoot}={}){
 if(admission===undefined||admission===null)return {};
 if(!admission||typeof admission!=='object'||Array.isArray(admission)||
 Object.keys(admission).some(k=>!['enabled','local_ai'].includes(k))||
 admission.enabled!==true||typeof admission.local_ai!=='boolean')throw Error('internal_ops_admission_invalid');
 if(typeof workspaceRoot!=='string'||!path.isAbsolute(workspaceRoot))throw Error('internal_ops_workspace_invalid');
 const root=path.resolve(workspaceRoot);
 const rs=fs.lstatSync(root);
 if(!rs.isDirectory()||rs.isSymbolicLink()||rs.uid!==process.getuid()||fs.realpathSync(root)!==root)throw Error('internal_ops_workspace_unsafe');
 const target=path.join(root,'kaidance-company-heartbeat');
 fs.mkdirSync(target,{mode:0o700,recursive:true});
 const st=fs.lstatSync(target);
 if(!st.isDirectory()||st.isSymbolicLink()||st.uid!==process.getuid()||(st.mode&0o077)!==0||fs.realpathSync(target)!==target)throw Error('internal_ops_heartbeat_state_unsafe');
 return {SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR:target,
 SYSTEMIA_KAIDANCE_INTERNAL_OPS_ENABLED:'true',
 SYSTEMIA_KAIDANCE_INTERNAL_OPS_LOCAL_AI:admission.local_ai?'true':'false',
 SYSTEMIA_INTERNAL_OPS_ON_DEMAND_MODEL:admission.local_ai?'true':'false'};
}
