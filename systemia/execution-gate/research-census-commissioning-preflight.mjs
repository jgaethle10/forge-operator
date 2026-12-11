#!/usr/bin/env node
// Read-only owner-local preflight. No scanner execution, transfer, enrollment,
// service changes, credential output, or authorization. Uses existing observers.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {observeReleaseAdmission} from '../compute/local-organism-release-admission.mjs';
import {observeReceiverAuthBoundary} from '../wing-courier/receiver-auth-canary.mjs';
const hash=b=>'sha256:'+createHash('sha256').update(b).digest('hex');
const sha40=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const allowedWings=new Set(['systemia-research','nextgen-research']);
function readFixed(file,max,{privateOnly=false}={}){
 if(fs.realpathSync(file)!==file)throw Error('unsafe_path');
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const a=fs.fstatSync(fd);
  if(!a.isFile()||a.uid!==process.getuid()||a.nlink!==1||a.size>max||(a.mode&0o022)||(privateOnly&&(a.mode&0o077)))throw Error('unsafe_file');
  const b=Buffer.alloc(max+1);let n=0;
  while(n<b.length){const k=fs.readSync(fd,b,n,b.length-n,null);if(!k)break;n+=k;}
  const z=fs.fstatSync(fd);
  if(n>max||n!==a.size||z.size!==a.size||z.mtimeMs!==a.mtimeMs||z.ctimeMs!==a.ctimeMs)throw Error('unstable_file');
  return b.subarray(0,n);
 }finally{fs.closeSync(fd)}
}
export async function observeCensusCommissioning({home=os.userInfo().homedir,wing,expectedRelease,notBefore,authorizeNetworkCheck=false,
 releaseObserver=observeReleaseAdmission,receiverObserver=observeReceiverAuthBoundary}={}){
 const report={schema:'evercraft.research-census.commissioning-preflight.v1',observed_at:new Date().toISOString(),
  wing:allowedWings.has(wing)?wing:null,release_status:'not_observed',scanner_status:'not_observed',scanner_sha256:null,
  research_config_status:'not_observed',receiver_status:'not_observed',
  scanner_reviewed:false,physical_allocation_verified:false,roundtrip_verified:false,execution_authorized:false,host_changed:false};
 if(process.platform!=='linux'||!allowedWings.has(wing)||!path.isAbsolute(home)||!sha40(expectedRelease)||
  !Number.isFinite(notBefore)||notBefore<=0||notBefore>Date.now())return {...report,status:'invalid_preflight'};
 try{
  const r=releaseObserver({expected:expectedRelease,notBefore,home});
  report.release_status=r?.status==='release_binding_observed'?'release_binding_observed':'held';
 }catch{report.release_status='held';}
 // Fixed known owner-local scanner copy. Never use path supplied by request,
 // invoke the file, return its contents, or conflate digest with source review.
 if(wing==='nextgen-research'){
  try{
   const b=readFixed(path.join(home,'evercraft-research-census.py'),1024*1024);
   if(!b.length)throw Error('empty_scanner');
   report.scanner_sha256=hash(b);report.scanner_status='source_digest_observed_review_pending';
  }catch{report.scanner_status='held_missing_or_unsafe';}
 }
 const configPath=path.join(home,'.config/evercraft/research-courier.json');
 try{
  const c=JSON.parse(readFixed(configPath,16384,{privateOnly:true}).toString('utf8'));
  const expectedPeer=wing==='nextgen-research'?'systemia-research':'nextgen-research';
  const allowed=['wing','baseUrl','receiveTokenFile','receiverPrivateKeyFile','receiverSigningKeyFile','destinationDir','senderVerifyPublicKeys'];
  if(c.wing!==wing||Object.keys(c).some(k=>!allowed.includes(k))||
   c.destinationDir!==path.join(home,'.local/share/evercraft/research-courier/custody')||
   Object.keys(c.senderVerifyPublicKeys||{}).length!==1||!Object.hasOwn(c.senderVerifyPublicKeys,expectedPeer))throw Error('scope');
  report.research_config_status='shape_observed';
  const r=await receiverObserver({configPath,wingExpected:wing,authorizeNetworkCheck});
  report.research_config_status='preflight_validated';
  report.receiver_status=r?.authenticatedRouteReady===true&&r.anonymousAccessDenied===true&&r.receiverTokenAccepted===true?'authenticated_read_only_boundary_pass':
   authorizeNetworkCheck?'held':'network_check_not_requested';
 }catch{report.research_config_status='held_missing_or_unsafe';report.receiver_status='held';}
 return {...report,status:'observation_only_not_commissioned'};
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 const a=process.argv.slice(2),valid=(a.length===6||a.length===7)&&a[0]==='--wing'&&a[2]==='--expected-release'&&a[4]==='--not-before'&&
  (a.length===6||a[6]==='--authorize-owned-network-check');
 if(!valid){console.log(JSON.stringify({status:'invalid_preflight',execution_authorized:false}));process.exitCode=2;}
 else observeCensusCommissioning({wing:a[1],expectedRelease:a[3],notBefore:Date.parse(a[5]),authorizeNetworkCheck:a.length===7})
  .then(r=>{console.log(JSON.stringify(r));process.exitCode=r.status==='invalid_preflight'?2:0;})
  .catch(()=>{console.log(JSON.stringify({status:'held',execution_authorized:false}));process.exitCode=2;});
}
