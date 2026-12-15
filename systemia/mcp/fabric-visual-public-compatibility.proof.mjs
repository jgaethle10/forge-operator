// Offline compatibility qualification against the verified preserved archive.
// Direct adapter requests only; no HTTP listener, external fetch, or production
// signer. Raster eligibility is not publication authority or legacy parity.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {inspectVisualCustody} from './fabric-visual-custody-inventory.mjs';
import {visualCustodyFingerprint} from './fabric-visual-recovery.mjs';
import {openSignedRasterDelivery,rasterGrantSigningBytes} from './fabric-visual-signed-raster-delivery.mjs';

const origin='https://fabric.systemiacommandcenters.com/visuals';
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const need=(ok,code)=>{if(!ok)throw Error(code);};
const sort=files=>files.map(({path,bytes,sha256})=>({path,bytes,sha256})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
const raster=/^[a-z0-9-]{1,96}\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,159}\.(?:png|jpg|jpeg|webp)$/;
const types={'.html':'html','.svg':'svg','.json':'json','.png':'raster','.jpg':'raster','.jpeg':'raster','.webp':'raster'};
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
 const workspace=fs.mkdtempSync(path.join(os.tmpdir(),'visual-compatibility-'));
 try{
  const auth=path.join(workspace,'authority');fs.mkdirSync(auth,{mode:0o755});fs.chmodSync(auth,0o755);
  const lockPath=path.join(auth,'visual.lock');fs.writeFileSync(lockPath,'',{flag:'wx',mode:0o644});fs.chmodSync(lockPath,0o644);
  const results={};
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
   const counts={html:0,svg:0,json:0,raster:0,other:0};
   for(const f of expected)counts[types[path.extname(f.path)]||'other']++;
   const eligible=expected.filter(f=>raster.test(f.path));
   need(eligible.length<=256,'grant_budget_exceeded');
   let rasterPassed=0,rasterRejected=0,excludedDenied=0,expiryDenied=false,adapterExercised=false;
   if(eligible.length){
    const storeId='fixture-'+role;
    const checkpoint={storeId,origin,sequence:1,fingerprint};
    const keys=crypto.generateKeyPairSync('ed25519');
    const publicKeyPem=keys.publicKey.export({type:'spki',format:'pem'});
    let now=1000;
    const body={schema:'evercraft.visual-raster-delivery-grant.v1',storeId,origin,sequence:1,fingerprint,notBeforeMs:500,expiresAtMs:2000,
     assets:eligible.map(({path,sha256})=>({path,sha256}))};
    const grant={body,signature:crypto.sign(null,rasterGrantSigningBytes(body),keys.privateKey).toString('base64')};
    const delivery=openSignedRasterDelivery({stateDir,origin,storeId,checkpoint,publicKeyPem,grant,lockOptions:{lockPath,ownerUid:process.getuid()},clock:()=>now});
    try{
     need(delivery.canDeliver&&delivery.publicationAuthority===false,'fixture_delivery_not_admitted');
     adapterExercised=true;
     function request(url,method='GET'){
      let status,headers,data;
      need(delivery.handle({url,method,headers:{}},{writeHead(s,h){status=s;headers=h;},end(b){data=b;}}),'adapter_request_unhandled');
      return {status,headers,data};
     }
     for(const f of expected){
      const url='/visuals/'+f.path;
      const get=request(url);
      if(!raster.test(f.path)){need(get.status===404,'excluded_asset_served');excludedDenied++;continue;}
      if(get.status===503){rasterRejected++;continue;}
      need(get.status===200&&Buffer.isBuffer(get.data)&&get.data.length===f.bytes&&sha(get.data)===f.sha256,'raster_bytes_mismatch');
      const head=request(url,'HEAD');
      need(head.status===200&&head.data===undefined&&head.headers['content-length']===f.bytes,'raster_head_mismatch');
      rasterPassed++;
     }
     need(request('/visuals/').status===404&&request('/visuals/index.json').status===404,'legacy_root_unexpectedly_served');
     need(request('/visuals/'+eligible[0].path,'POST').status===405,'write_method_admitted');
     now=2000;
     expiryDenied=request('/visuals/'+eligible[0].path).status===503;
     need(expiryDenied,'expired_grant_admitted');
    }finally{delivery.close();}
   }
   verify();
   results[role]={archived_files:expected.length,media_counts:counts,raster_route_eligible:eligible.length,
    raster_get_head_byte_match:rasterPassed,raster_media_gate_rejected:rasterRejected,non_raster_or_path_excluded:expected.length-eligible.length,
    excluded_asset_denials_exercised:excludedDenied,adapter_exercised:adapterExercised,expiry_denial_exercised:expiryDenied};
  }
  need(sha(fs.readFileSync(manifestPath))===digest,'archive_inventory_changed');
  console.log(JSON.stringify({schema:'evercraft.visual-public-compatibility-proof.v1',status:'COMPATIBILITY_MEASURED',inventory_digest_matched:true,...results,
   legacy_landing_supported:false,legacy_story_html_supported:false,legacy_catalog_json_supported:false,legacy_svg_supported:false,
   legacy_ingest_parity_verified:false,public_surface_parity_verified:false,fixture_signer_only:true,network_listener_started:false,
   production_mutations:0,publication_authority:false,cutover_authorized:false},null,2));
 }finally{fs.rmSync(workspace,{recursive:true,force:true});}
}
try{main();}catch(e){const reason=String(e?.message||'');console.log(JSON.stringify({status:'HOLD',reason:/^[a-z_]+$/.test(reason)?reason:'compatibility_proof_failed',production_mutations:0,cutover_authorized:false}));process.exitCode=2;}
