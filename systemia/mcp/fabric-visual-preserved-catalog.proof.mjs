// Actual preserved catalog qualification; no live HTTP listener or production signer.
// The retained archive inventory, not the reconstructed snapshot, anchors custody.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {inspectVisualCustody} from './fabric-visual-custody-inventory.mjs';
import {openVisualRecovery,visualCustodyFingerprint} from './fabric-visual-recovery.mjs';
import {projectVisualCatalog,catalogGrantSigningBytes,openSignedCatalogDelivery} from './fabric-visual-signed-catalog-delivery.mjs';

const origin='https://fabric.systemiacommandcenters.com/visuals';
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const need=(ok,code)=>{if(!ok)throw Error(code);};
const sort=files=>files.map(({path,bytes,sha256})=>({path,bytes,sha256})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
function main(){
 const [archive,digest]=process.argv.slice(2);
 need(process.argv.length===4&&path.isAbsolute(archive||'')&&fs.realpathSync(archive)===archive&&/^[a-f0-9]{64}$/.test(digest||''),'explicit_verified_archive_required');
 const manifestPath=path.join(archive,'inventory.json');
 const st=fs.lstatSync(manifestPath);
 need(st.isFile()&&st.uid===process.getuid()&&st.nlink===1&&(st.mode&0o077)===0&&st.size<=2*1024*1024,'unsafe_inventory');
 const raw=fs.readFileSync(manifestPath);
 need(sha(raw)===digest,'inventory_digest_mismatch');
 const manifest=JSON.parse(raw);
 need(manifest.schema==='evercraft.visual-preservation-inventory.v1','inventory_schema_invalid');
 const workspace=fs.mkdtempSync(path.join(os.tmpdir(),'visual-real-catalog-'));
 try{
  const auth=path.join(workspace,'authority');fs.mkdirSync(auth,{mode:0o755});fs.chmodSync(auth,0o755);
  const lockPath=path.join(auth,'visual.lock');fs.writeFileSync(lockPath,'',{flag:'wx',mode:0o644});fs.chmodSync(lockPath,0o644);
  const lockOptions={lockPath,ownerUid:process.getuid()};
  const outside=()=>spawnSync('/usr/bin/flock',['-xn','-E','75',lockPath,'/bin/true'],{stdio:'ignore',timeout:5000}).status;
  const results={},projections={},fingerprints={};
  for(const role of ['standalone','managed']){
   const expected=manifest[role]?.files;
   need(Array.isArray(expected)&&expected.length===47&&expected.every(f=>Number.isSafeInteger(f.bytes)&&f.bytes>=0)&&expected.reduce((a,f)=>a+f.bytes,0)<=32*1024*1024,'archive_budget_mismatch');
   const stateDir=path.join(archive,role);
   const verify=()=>{
    const v=inspectVisualCustody({stateDir,origin});
    need(v.ok&&JSON.stringify(sort(v.files))===JSON.stringify(sort(expected)),'archive_custody_mismatch');
    return v;
   };
   const inventory=verify();
   const fingerprint=sha(JSON.stringify({schema:'evercraft.visual-custody-witness.v1',origin,files:sort(expected)}));
   need(visualCustodyFingerprint(inventory,origin)===fingerprint,'witness_mismatch');
   fingerprints[role]=fingerprint;
   const recovery=openVisualRecovery({stateDir,origin,expectedFingerprint:fingerprint,lockOptions});
   let projection;
   try{
    need(recovery.canRecover,'catalog_recovery_denied');
    projection=projectVisualCatalog(recovery.readIndex());
   }finally{recovery.close();}
   need(outside()===0,'projection_lock_not_released');
   const parsed=JSON.parse(projection);
   need(parsed.count===2&&parsed.entries.filter(x=>x.kind==='evidence_story').length===1&&parsed.entries.filter(x=>x.kind==='commercial_campaign').length===1&&parsed.publicationAuthority===false,'catalog_composition_mismatch');
   need(parsed.entries.every(e=>Object.keys(e).sort().join(',')==='kind,slug,title'),'projection_field_scope_mismatch');
   projections[role]=projection;
   const storeId='fixture-'+role,checkpoint={storeId,origin,sequence:1,fingerprint};
   const keys=crypto.generateKeyPairSync('ed25519');
   const publicKeyPem=keys.publicKey.export({type:'spki',format:'pem'});
   let now=1000;
   const body={schema:'evercraft.visual-catalog-delivery-grant.v1',storeId,origin,sequence:1,fingerprint,catalogSha256:sha(projection),notBeforeMs:500,expiresAtMs:2000};
   const sign=b=>({body:b,signature:crypto.sign(null,catalogGrantSigningBytes(b),keys.privateKey).toString('base64')});
   const options={stateDir,origin,storeId,checkpoint,publicKeyPem,lockOptions,clock:()=>now};
   const wrong=openSignedCatalogDelivery({...options,grant:sign({...body,catalogSha256:'0'.repeat(64)})});
   try{need(!wrong.canDeliver&&wrong.status==='catalog_authorization_mismatch','wrong_projection_admitted');}finally{wrong.close();}
   need(outside()===0,'denied_grant_retained_lock');
   const delivery=openSignedCatalogDelivery({...options,grant:sign(body)});
   try{
    need(delivery.canDeliver&&delivery.snapshotOnly&&delivery.publicationAuthority===false,'signed_catalog_not_admitted');
    need(outside()===75,'catalog_lock_not_held');
    function request(url,method='GET'){
     let status,headers,data;
     const handled=delivery.handle({url,method,headers:{}},{writeHead(s,h){status=s;headers=h;},end(b){data=b;}});
     return {handled,status,headers,data};
    }
    const get=request('/visuals/index.json');
    need(get.handled&&get.status===200&&Buffer.isBuffer(get.data)&&get.data.equals(projection)&&get.headers['x-content-type-options']==='nosniff','catalog_get_mismatch');
    const head=request('/visuals/index.json','HEAD');
    need(head.status===200&&head.data===undefined&&head.headers['content-length']===projection.length,'catalog_head_mismatch');
    let otherPathsUnhandled=0;
    for(const file of expected.filter(f=>f.path!=='index.json')){
     need(!request('/visuals/'+file.path).handled,'non_catalog_path_claimed');
     otherPathsUnhandled++;
    }
    need(request('/visuals/index.json','POST').status===405&&!request('/api/visuals/ingest','POST').handled,'mutation_scope_failed');
    now=2000;need(request('/visuals/index.json').status===503,'expired_catalog_grant_admitted');
    results[role]={archived_files:inventory.files.length,projected_entries:parsed.count,projected_bytes:projection.length,signed_get_head_match:true,wrong_projection_denied:true,other_archive_paths_unhandled:otherPathsUnhandled,expiry_denied:true,exclusive_lease_verified:true};
   }finally{delivery.close();}
   need(outside()===0,'catalog_lock_not_released');
   verify();
  }
  need(sha(fs.readFileSync(manifestPath))===digest,'archive_inventory_changed');
  console.log(JSON.stringify({schema:'evercraft.visual-preserved-catalog-proof.v1',status:'PASS',inventory_digest_matched:true,...results,
   projections_byte_identical:projections.standalone.equals(projections.managed),custody_fingerprints_distinct:fingerprints.standalone!==fingerprints.managed,
   archive_bytes_preserved:true,fixture_signer_only:true,network_listener_started:false,legacy_catalog_schema_parity:false,
   combined_delivery_verified:false,publication_authority:false,production_mutations:0,cutover_authorized:false},null,2));
 }finally{fs.rmSync(workspace,{recursive:true,force:true});}
}
try{main();}catch(e){const reason=String(e?.message||'');console.log(JSON.stringify({status:'HOLD',reason:/^[a-z_]+$/.test(reason)?reason:'preserved_catalog_proof_failed',production_mutations:0,cutover_authorized:false}));process.exitCode=2;}
