import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {checkTrustedVisualWriteAdmission,startLocalOrganism} from '../systemia/compute/local-organism.mjs';

function fixture(){
 const port=18787,instance='fixture-instance',receipt='sha256:'+'1'.repeat(64);
 return {port,record:{result:{local_url:'http://127.0.0.1:'+port,instance_id:instance},receipt:{receipt_hash:receipt}},
  route:{state:'public_route_unbound',local_health_ok:true,health:{instance_id:instance,deployment_receipt_ref:receipt,
   visual_writer_mode:'trusted_write',visual_writer_authority:'held',visual_write_admission:'admitted',
   visual_write_phase:'ready',visual_write_in_process_only:true,visual_desk_ingest_ready:false,visual_desk_ready:false}},
  capability:{state:()=>({status:'ready',canWrite:true,authority:'held',publicationAuthority:false}),materialize(){},commit(){}}};
}
test('full organism write admission requires exact healthy local resident and live in-process authority',()=>{
 const f=fixture();assert.equal(checkTrustedVisualWriteAdmission(f),true);
 for(const patch of [{visual_writer_mode:'standby'},{visual_writer_authority:'contended'},{visual_write_phase:'committed'},
  {visual_write_admission:'checkpoint_read_failed'},{visual_write_in_process_only:false},{visual_desk_ingest_ready:true},
  {visual_desk_ready:true},{instance_id:'different'},{deployment_receipt_ref:'wrong'}]){
  assert.equal(checkTrustedVisualWriteAdmission({...f,route:{...f.route,health:{...f.route.health,...patch}}}),false);
 }
});
test('public route, alternate port, absent or stale capability cannot satisfy full organism write admission',()=>{
 const f=fixture();
 for(const options of [{port:0},{port:8787},{port:18788},{record:{...f.record,public_route:{verified:true}}},
  {route:{...f.route,state:'public_route_verified'}},{route:{...f.route,local_health_ok:false}},{capability:null},
  {capability:{...f.capability,state:()=>({status:'managed_write_not_admitted'})}},
  {capability:{...f.capability,state:()=>{throw Error('fixture');}}}]){
  assert.equal(checkTrustedVisualWriteAdmission({...f,...options}),false);
 }
});
test('missing owner port or trust fails before organism state creation or worker startup',async()=>{
 const parent=fs.mkdtempSync(path.join(os.tmpdir(),'visual-organism-admission-'));
 try{
  const root=path.join(parent,'not-created'),options={root,releaseRef:'a'.repeat(40),fabricVisualWriterMode:'trusted_write'};
  await assert.rejects(startLocalOrganism(options),/visual_write_port_required/);
  await assert.rejects(startLocalOrganism({...options,fabricLoopbackPort:18787}),/visual_write_trust_required/);
  assert.equal(fs.existsSync(root),false);
 }finally{fs.rmSync(parent,{recursive:true,force:true});}
});
