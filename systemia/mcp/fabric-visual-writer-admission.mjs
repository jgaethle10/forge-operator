// Draft Visual Desk storage admission. No rendering, publishing or provisioning.
// Existing populated roots require independent reconciliation before reuse.
import fs from 'node:fs';
import path from 'node:path';
import {acquireCommercialWriter} from './commercial-writer-authority.mjs';
export const VISUAL_WRITER_LOCK='/var/lib/evercraft-release-authority/fabric-visual-writer.lock';

function inspectRoot(root,uid){
 try{
  if(typeof root!=='string'||!path.isAbsolute(root)||path.resolve(root)!==root||
    root===path.parse(root).root||fs.realpathSync(root)!==root)return 'unsafe_root';
  const st=fs.lstatSync(root);
  if(!st.isDirectory()||st.uid!==uid||(st.mode&0o7777)!==0o700)return 'unsafe_root';
  return fs.readdirSync(root).length===0?'empty_root':'existing_state_hold';
 }catch{return 'unavailable_root';}
}

export function acquireVisualWriterAdmission({stateDir,lockOptions={},stateOwnerUid=process.getuid()}={}){
 const lease=acquireCommercialWriter({lockPath:VISUAL_WRITER_LOCK,...lockOptions});
 if(!lease.acquired)return Object.freeze({authority:lease.state,admission:'standby',canInitialize:false,close(){}});
 const admission=inspectRoot(stateDir,stateOwnerUid);
 // A lease is not a custody proof. Never permit rebuilding a populated root.
 if(admission!=='empty_root'){
  lease.release();
  return Object.freeze({authority:'released',admission,canInitialize:false,close(){}});
 }
 let closed=false;
 return Object.freeze({
  authority:'held',admission,canInitialize:true,
  // Recheck immediately before initialization; caller must retain ownership
  // throughout rendering, HTTP intake and shutdown. No auto-promotion.
  assertEmpty(){
   if(closed||inspectRoot(stateDir,stateOwnerUid)!=='empty_root')throw Error('visual_initialization_not_admitted');
  },
  close(){if(!closed){closed=true;lease.release();}}
 });
}
