// Draft FAIE ownership adapter; not yet wired into Fabric startup.
// Trusted local configuration only. All writers must cooperate on one stable inode.
// A standby does not construct a runtime, open SQLite, persist JSON or poll.
import {acquireCommercialWriter} from './commercial-writer-authority.mjs';
import {createFabricFaieSurface} from './fabric-faie-runtime.mjs';
export const FAIE_WRITER_LOCK='/var/lib/evercraft-release-authority/fabric-faie-writer.lock';

export function createFencedFaieSurface({lockOptions={},surfaceOptions={}}={}){
 if(surfaceOptions.runtime!=null)throw Error('faie_external_runtime_not_fenceable');
 const lease=acquireCommercialWriter({lockPath:FAIE_WRITER_LOCK,...lockOptions});
 if(!lease.acquired)return Object.freeze({
  state:lease.state,surface:null,close:async()=>{}
 });
 // Do not start an asynchronous collector until construction has completed.
 // On uncertain partial construction failure retain the lease until process death.
 // There is no safe automatic recovery from a partially constructed writer.
 const surface=createFabricFaieSurface({...surfaceOptions,startResident:false});
 let closePromise;
 let closing=false;
 const active=new Set();
 const fencedSurface=Object.freeze({
  health:()=>surface.health(),
  start(){
   if(closing)throw Error('faie_writer_closing');
   surface.runtime.start();
  },
  handle(req,res){
   if(closing)return Promise.resolve(false);
   const work=Promise.resolve().then(()=>surface.handle(req,res));
   active.add(work);
   work.then(()=>active.delete(work),()=>active.delete(work));
   return work;
  }
 });
 return Object.freeze({
  state:'held',surface:fencedSurface,
  close(){
   if(!closePromise){
    closing=true;
    closePromise=(async()=>{
     // Stop admissions, wait accepted requests, drain collector, close DB,
     // then release. A failed close retains authority until process death.
     await Promise.allSettled([...active]);
     await surface.close();
     lease.release();
    })();
   }
   return closePromise;
  }
 });
}
