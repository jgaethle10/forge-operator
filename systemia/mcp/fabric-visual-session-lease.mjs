// Shared process-local capability for continuous Visual writer ownership.
// A caller cannot borrow ownership by passing a boolean or fabricated lease.
// This is cooperative fencing, not protection against untrusted same-process code.
import {acquireCommercialWriter} from './commercial-writer-authority.mjs';
import {VISUAL_WRITER_LOCK} from './fabric-visual-writer-admission.mjs';
const sessions=new WeakMap();
const denied=state=>({acquired:false,state,release(){}});
export function acquireVisualSessionLease({stateDir,origin,lockOptions={}}={}){
 const lease=acquireCommercialWriter({lockPath:VISUAL_WRITER_LOCK,...lockOptions});
 if(!lease.acquired)return Object.freeze({acquired:false,state:lease.state,close(){}});
 const record={stateDir,origin,active:true,busy:false};
 const token=Object.freeze({acquired:true,state:'held',close(){
  if(!record.active)return;
  if(record.busy)throw Error('visual_session_operation_active');
  lease.release();record.active=false;
 }});
 sessions.set(token,record);
 return token;
}
export function acquireVisualOperationLease({stateDir,origin,lockOptions={},sessionLease}={}){
 if(sessionLease===undefined)return acquireCommercialWriter({lockPath:VISUAL_WRITER_LOCK,...lockOptions});
 const record=sessions.get(sessionLease);
 if(!record?.active||record.stateDir!==stateDir||record.origin!==origin)return denied('session_lease_invalid');
 if(record.busy)return denied('session_lease_busy');
 record.busy=true;let released=false;
 return {acquired:true,state:'held',release(){if(!released){released=true;record.busy=false;}}};
}
