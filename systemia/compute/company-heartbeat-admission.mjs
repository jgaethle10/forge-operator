// Owner-authorized company heartbeat binding for the existing Core supervisor.
import fs from 'node:fs';
import path from 'node:path';
export function resolveCompanyHeartbeatBindings({admission,workspaceRoot}={}){
 if(admission===undefined||admission===false)return {};
 if(admission!==true)throw Error('company_heartbeat_admission_invalid');
 if(!path.isAbsolute(workspaceRoot)||fs.realpathSync(workspaceRoot)!==path.resolve(workspaceRoot))throw Error('company_heartbeat_workspace_hold');
 const base=path.join(workspaceRoot,'company-private'),out=path.join(base,'kaidance-company-heartbeat');
 for(const dir of [base,out]){
  try{fs.mkdirSync(dir,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}
  const st=fs.lstatSync(dir);
  if(!st.isDirectory()||st.isSymbolicLink()||st.uid!==process.getuid()||(st.mode&0o077)!==0||fs.realpathSync(dir)!==dir)throw Error('company_heartbeat_private_root_hold');
 }
 return {SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR:out,SYSTEMIA_FOREST_GROWTH_ENABLED:'true'};
}
