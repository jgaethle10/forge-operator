import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {checkTrustedVisualPresentationAdmission,startLocalOrganism} from '../systemia/compute/local-organism.mjs';
function fixture(){
 const port=18787,instance='fixture-instance',receipt='sha256:'+'1'.repeat(64);
 return {port,record:{result:{local_url:'http://127.0.0.1:'+port,instance_id:instance},receipt:{receipt_hash:receipt}},
 route:{state:'public_route_unbound',local_health_ok:true,health:{instance_id:instance,deployment_receipt_ref:receipt,
 visual_writer_mode:'signed_presented',visual_writer_authority:'held',visual_signed_delivery_admission:'presented_delivery_admitted',
 visual_signed_delivery_session_admitted:true,visual_signed_presentation_session_admitted:true,
 visual_signed_delivery_scope:'loopback_only_no_publication',visual_desk_ingest_ready:false,visual_desk_ready:false,visual_write_in_process_only:false}}};
}
test('presentation admission requires bound healthy loopback resident and explicit read-only signed mode',()=>{
 const f=fixture();assert.equal(checkTrustedVisualPresentationAdmission(f),true);
 for(const patch of [{visual_writer_mode:'standby'},{visual_writer_authority:'contended'},{visual_signed_delivery_admission:'standby'},
 {visual_signed_delivery_session_admitted:false},{visual_signed_presentation_session_admitted:false},{visual_signed_delivery_scope:'public'},
 {visual_desk_ingest_ready:true},{visual_desk_ready:true},{visual_write_in_process_only:true},{instance_id:'wrong'},{deployment_receipt_ref:'wrong'}]){
 assert.equal(checkTrustedVisualPresentationAdmission({...f,route:{...f.route,health:{...f.route.health,...patch}}}),false);
 }
});
test('presentation admission rejects public route, alternate port and unverified identity',()=>{
 const f=fixture();
 for(const patch of [{port:0},{port:8787},{port:18788},{record:{...f.record,public_route:{verified:true}}},
 {route:{...f.route,state:'public_route_verified'}},{route:{...f.route,local_health_ok:false}},{record:{}}]){
 assert.equal(checkTrustedVisualPresentationAdmission({...f,...patch}),false);
 }
});
test('missing presentation port or owner-local trust prevents organism initialization',async()=>{
 const parent=fs.mkdtempSync(path.join(os.tmpdir(),'visual-presented-organism-'));
 try{
 const root=path.join(parent,'not-created'),options={root,releaseRef:'a'.repeat(40),fabricVisualWriterMode:'signed_presented'};
 await assert.rejects(startLocalOrganism(options),/visual_presented_port_required/);
 await assert.rejects(startLocalOrganism({...options,fabricLoopbackPort:18787}),/visual_presented_trust_required/);
 assert.equal(fs.existsSync(root),false);
 }finally{fs.rmSync(parent,{recursive:true,force:true});}
});

test('explicit gallery requirement cannot be satisfied by ordinary presentation health',()=>{
 const f=fixture();
 assert.equal(checkTrustedVisualPresentationAdmission({...f,galleryRequired:true}),false);
 f.route.health.visual_signed_derivative_gallery_session_admitted=false;
 assert.equal(checkTrustedVisualPresentationAdmission({...f,galleryRequired:true}),false);
 f.route.health.visual_signed_derivative_gallery_session_admitted=true;
 assert.equal(checkTrustedVisualPresentationAdmission({...f,galleryRequired:true}),true);
 f.route.health.deployment_receipt_ref='wrong';
 assert.equal(checkTrustedVisualPresentationAdmission({...f,galleryRequired:true}),false);
});
test('explicit incomplete gallery trust is rejected before organism initialization',async()=>{
 const parent=fs.mkdtempSync(path.join(os.tmpdir(),'visual-gallery-organism-'));
 try{
  const root=path.join(parent,'not-created');
  await assert.rejects(startLocalOrganism({root,releaseRef:'a'.repeat(40),fabricVisualWriterMode:'signed_presented',fabricLoopbackPort:18787,fabricVisualPresentedTrust:{derivativeGalleryTrust:{}}}),/visual_gallery_trust_required/);
  assert.equal(fs.existsSync(root),false);
 }finally{fs.rmSync(parent,{recursive:true,force:true});}
});
