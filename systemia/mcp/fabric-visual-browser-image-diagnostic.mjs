// Actual combined snapshot delivery qualification; no live listener or production signer.
// The retained archive inventory, not the reconstructed snapshot, anchors custody.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import http from 'node:http';
import {openVisualBrowser} from './fabric-visual-browser-probe.mjs';
import {inspectVisualCustody} from './fabric-visual-custody-inventory.mjs';
import {openVisualRecovery,visualCustodyFingerprint} from './fabric-visual-recovery.mjs';
import {projectVisualCatalog,catalogGrantSigningBytes} from './fabric-visual-signed-catalog-delivery.mjs';
import {rasterGrantSigningBytes} from './fabric-visual-signed-raster-delivery.mjs';
import {openPresentedVisualDelivery} from './fabric-visual-combined-delivery.mjs';
import {projectVisualPresentation,visualPresentationDigest,presentationGrantSigningBytes} from './fabric-visual-presentation.mjs';

const origin='https://fabric.systemiacommandcenters.com/visuals';
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const need=(ok,code)=>{if(!ok)throw Error(code);};
const sort=files=>files.map(({path,bytes,sha256})=>({path,bytes,sha256})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
async function main(){
 const attack=JSON.parse('{"schema":"evercraft.visual-catalog-projection.v1","count":1,"entries":[{"slug":"fixture","kind":"evidence_story","title":"fixture","unused":"ignored"}],"publicationAuthority":false}');
 attack.entries[0].title='<script>alert(1)</script> & "test"';
 const escaped=projectVisualPresentation(Buffer.from(JSON.stringify(attack)),[]);
 const escapedPage=escaped.get('/visuals/fixture/').toString();
 need(!escapedPage.includes('<script>')&&escapedPage.includes('&lt;script&gt;')&&escapedPage.includes('&amp;')&&escapedPage.includes('&quot;test&quot;'),'markup_escaping_failed');
 const [archive,digest,binary]=process.argv.slice(2);
 need(process.getuid()!==0&&Object.keys(os.networkInterfaces()).every(n=>n==='lo')&&Object.values(os.networkInterfaces()).flat().some(n=>n.address==='127.0.0.1'&&n.internal),'isolated_nonroot_loopback_required');
 need(process.argv.length===5&&path.isAbsolute(archive||'')&&fs.realpathSync(archive)===archive&&/^[a-f0-9]{64}$/.test(digest||''),'explicit_verified_archive_required');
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
   const eligible=expected.filter(f=>/^[a-z0-9-]{1,96}\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,159}\.(?:png|jpg|jpeg|webp)$/.test(f.path));
   need(eligible.length===1,'unexpected_raster_count');
   const rb={schema:'evercraft.visual-raster-delivery-grant.v1',storeId,origin,sequence:1,fingerprint,notBeforeMs:500,expiresAtMs:1500,assets:eligible.map(({path,sha256})=>({path,sha256}))};
   const signRaster=b=>({body:b,signature:crypto.sign(null,rasterGrantSigningBytes(b),keys.privateKey).toString('base64')});
   const pages=projectVisualPresentation(projection,rb.assets);
   need(pages.size===7,'presentation_route_count_mismatch');
   const pb={schema:'evercraft.visual-presentation-grant.v1',storeId,origin,sequence:1,fingerprint,presentationSha256:visualPresentationDigest(pages),notBeforeMs:500,expiresAtMs:1400};
   const signPresentation=b=>({body:b,signature:crypto.sign(null,presentationGrantSigningBytes(b),keys.privateKey).toString('base64')});
   const options={stateDir,origin,storeId,checkpoint,publicKeyPem,lockOptions,clock:()=>now,catalogGrant:sign(body),rasterGrant:signRaster(rb),presentationGrant:signPresentation(pb)};
   const open=overrides=>openPresentedVisualDelivery({...options,...overrides});
   function mustDeny(overrides,status){
    const s=open(overrides);try{need(!s.canDeliver&&s.status===status,'partial_or_wrong_admission');}finally{s.close();}
    need(outside()===0,'denied_grant_retained_lock');
   }
   mustDeny({catalogGrant:sign({...body,catalogSha256:'0'.repeat(64)})},'catalog_authorization_mismatch');
   mustDeny({rasterGrant:signRaster({...rb,assets:[{...rb.assets[0],sha256:'0'.repeat(64)}]})},'asset_authorization_mismatch');
   mustDeny({rasterGrant:undefined},'grant_invalid');
   mustDeny({catalogGrant:undefined},'grant_invalid');
   mustDeny({rasterGrant:signRaster({...rb,sequence:2})},'grant_scope_mismatch');
   const signature=options.rasterGrant.signature;
   mustDeny({rasterGrant:{...options.rasterGrant,signature:(signature[0]==='A'?'B':'A')+signature.slice(1)}},'signature_invalid');
   mustDeny({presentationGrant:undefined},'grant_invalid');
   mustDeny({presentationGrant:signPresentation({...pb,presentationSha256:'0'.repeat(64)})},'presentation_authorization_mismatch');
   mustDeny({presentationGrant:signPresentation({...pb,sequence:2})},'grant_scope_mismatch');
   const psig=options.presentationGrant.signature;
   mustDeny({presentationGrant:{...options.presentationGrant,signature:(psig[0]==='A'?'B':'A')+psig.slice(1)}},'signature_invalid');
   const delivery=open({});
   try{
    need(delivery.canDeliver&&delivery.snapshotOnly&&delivery.presentationAdmitted&&delivery.publicationAuthority===false,'combined_delivery_not_admitted');
    need(outside()===75,'combined_lock_not_held');
    const contender=open({});
    try{need(!contender.canDeliver&&contender.status==='standby','competing_session_admitted');}finally{contender.close();}
    function request(url,method='GET',headers={}){
     let status,responseHeaders,data;
     const handled=delivery.handle({url,method,headers},{writeHead(s,h){status=s;responseHeaders=h;},end(b){data=b;}});
     return {handled,status,headers:responseHeaders,data};
    }
    const get=request('/visuals/index.json');
    need(get.handled&&get.status===200&&Buffer.isBuffer(get.data)&&get.data.equals(projection),'catalog_get_mismatch');
    const head=request('/visuals/index.json','HEAD');
    need(head.status===200&&head.data===undefined&&head.headers['content-length']===projection.length,'catalog_head_mismatch');
    const asset=eligible[0],url='/visuals/'+asset.path;
    const image=request(url),imageHead=request(url,'HEAD');
    need(image.status===200&&Buffer.isBuffer(image.data)&&sha(image.data)===asset.sha256&&image.data.length===asset.bytes,'raster_get_mismatch');
    need(imageHead.status===200&&imageHead.data===undefined&&imageHead.headers['content-length']===asset.bytes,'raster_head_mismatch');
    get.data.fill(0);image.data.fill(0);
    need(request('/visuals/index.json').data.equals(projection)&&sha(request(url).data)===asset.sha256,'snapshot_buffer_exposed');
    let presentationRoutes=0;
    for(const [route,bytes] of pages){
     const page=request(route),head=request(route,'HEAD');
     need(page.status===200&&page.data.equals(bytes)&&page.headers['content-type']==='text/html; charset=utf-8','presentation_get_mismatch');
     need(head.status===200&&head.data===undefined&&head.headers['content-length']===bytes.length,'presentation_head_mismatch');
     need(page.headers['content-security-policy'].includes("default-src 'none'")&&page.headers['content-security-policy'].includes('sandbox')&&!page.headers['content-security-policy'].includes('allow-scripts'),'presentation_policy_mismatch');
     page.data.fill(0);need(request(route).data.equals(bytes),'presentation_buffer_exposed');
     presentationRoutes++;
    }
    let otherPathsDenied=0;
    for(const file of expected.filter(f=>f.path!=='index.json'&&f.path!==asset.path&&!pages.has('/visuals/'+f.path))){
     const denied=request('/visuals/'+file.path);need(denied.handled&&denied.status===404,'excluded_path_served');
     otherPathsDenied++;
    }
    need(request('/visuals/?x=1').status===404&&request('/visuals/index.json?x=1').status===404&&request('/api/visuals/ingest','POST').status===405,'route_scope_failed');
    need(request(url,'GET',{range:'bytes=0-1'}).status===416&&request('/visuals/index.json','GET',{'if-none-match':'x'}).status===400,'request_restriction_failed');
    // Diagnostic-only response variants, isolated loopback listener, no
    // modification to the delivery implementation or archived assets.
    let browser,server,variant='baseline';
    const observations={};
    let requests=0,lastStatus=null;
    try{
     server=http.createServer((req,res)=>{
      const original=res.writeHead;
      res.writeHead=function(status,headers){
       if(req.method==='GET'&&req.url===url){requests++;lastStatus=status;}
       if(status===200&&headers&&typeof headers==='object'){
        headers={...headers};
        if(req.url===url&&variant==='raster_corp_cross_origin')headers['cross-origin-resource-policy']='cross-origin';
        if(pages.has(req.url)&&variant==='html_sandbox_same_origin')headers['content-security-policy']=headers['content-security-policy'].replace('; sandbox;','; sandbox allow-same-origin;');
       }
       return original.call(this,status,headers);
      };
      if(!delivery.handle(req,res)){res.writeHead(404,{'content-length':0});res.end();}
     });
     await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
     const base='http://127.0.0.1:'+server.address().port;
     browser=await openVisualBrowser({binary,profile:path.join(workspace,'browser-'+role)});
     const owner=parsed.entries.find(e=>asset.path.startsWith(e.slug+'/'));
     need(owner,'image_catalog_binding_missing');
     const route='/visuals/'+owner.slug+'/';
     const classify=()=>{
      const failures=browser.networkFailures(base+url);
      return failures.map(f=>({
       blocked_reason:typeof f.blockedReason==='string'&&/^[a-zA-Z0-9_-]{1,96}$/.test(f.blockedReason)?f.blockedReason:null,
       error:typeof f.errorText==='string'&&/^net::ERR_[A-Z0-9_]{1,96}$/.test(f.errorText)?f.errorText:null
      }));
     };
     // First decode the authorized raster as a top-level image document.
     browser.clearNetworkObservations();requests=0;lastStatus=null;
     let direct=false;
     try{
      await browser.navigate(base+url);
      await browser.waitFor("document.images.length===1 && document.images[0].complete");
      direct=await browser.evaluate("document.images[0].naturalWidth>0 && document.images[0].naturalHeight>0");
     }catch{}
     observations.direct={decoded:direct===true,requests,http_status:lastStatus,network_failures:classify()};
     for(const mode of ['baseline','raster_corp_cross_origin','html_sandbox_same_origin']){
      variant=mode;browser.clearNetworkObservations();requests=0;lastStatus=null;
      await browser.navigate(base+'/visuals/');
      await browser.evaluate("Array.from(document.querySelectorAll('main li a')).find(a=>a.getAttribute('href')==="+JSON.stringify(route)+").click()");
      await browser.waitFor('location.href === '+JSON.stringify(base+route)+' && document.readyState === "complete"');
      await browser.waitFor("Array.from(document.images).every(i=>i.complete)");
      const info=await browser.evaluate("({imageCount:document.images.length,decoded:Array.from(document.images).every(i=>i.complete&&i.naturalWidth>0&&i.naturalHeight>0),activeMarkup:document.querySelectorAll('script,iframe,form,object,embed').length})");
      need(info.imageCount===1&&info.activeMarkup===0,'diagnostic_page_scope_failed');
      observations[mode]={decoded:info.decoded===true,requests,http_status:lastStatus,network_failures:classify()};
     }
    }finally{
     try{if(browser)await browser.close();}finally{if(server?.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}}
    }
    now=1400;
    need(request(url).status===503&&request('/visuals/index.json').status===503&&request('/visuals/').status===503,'shared_earliest_expiry_failed');
    now=1000;
    need(request(url).status===503&&request('/visuals/index.json').status===503&&request('/visuals/').status===503,'shared_expiry_not_latched');
    delivery.close();
    need(request(url).status===503&&request('/visuals/index.json').status===503&&request('/visuals/').status===503,'close_revocation_failed');
    results[role]={archived_files:inventory.files.length,projected_entries:parsed.count,projected_bytes:projection.length,
     signed_catalog_get_head_match:true,signed_raster_get_head_match:true,generated_html_get_head_routes:presentationRoutes,excluded_paths_denied:otherPathsDenied,browser_image_diagnostics:observations,
     all_or_nothing_admission_verified:true,shared_earliest_expiry_latched:true,exclusive_lease_verified:true,close_revocation_verified:true};
   }finally{delivery.close();}
   need(outside()===0,'combined_lock_not_released');
   verify();
  }
  need(sha(fs.readFileSync(manifestPath))===digest,'archive_inventory_changed');
  console.log(JSON.stringify({schema:'evercraft.visual-browser-image-diagnostic.v1',status:'DIAGNOSTIC_MEASURED',inventory_digest_matched:true,...results,
   projections_byte_identical:projections.standalone.equals(projections.managed),custody_fingerprints_distinct:fingerprints.standalone!==fingerprints.managed,
   archive_bytes_preserved:true,fixture_signer_only:true,isolated_loopback_listener_started:true,production_listener_started:false,legacy_catalog_schema_parity:false,
   combined_delivery_verified:true,generated_presentation_verified:true,markup_escaping_fixture_verified:true,browser_rendering_verified:false,diagnostic_policy_variants_only:true,legacy_html_svg_parity:false,publication_authority:false,production_mutations:0,cutover_authorized:false},null,2));
 }finally{fs.rmSync(workspace,{recursive:true,force:true});}
}
try{await main();}catch(e){const reason=String(e?.message||'');console.log(JSON.stringify({status:'HOLD',reason:/^[a-z_]+$/.test(reason)?reason:'browser_image_diagnostic_failed',production_mutations:0,cutover_authorized:false}));process.exitCode=2;}
