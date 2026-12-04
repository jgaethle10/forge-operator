#!/usr/bin/env node
// Client 001 reversible hosting rehearsal. No production listeners or DNS.
// Docker's --network none is an absolute boundary; all HTTP observations
// happen INSIDE the disposable Caddy container, never on the host network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {composeCandidate,syntheticTenantHost,sha256} from './client001-caddy-coexistence.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const sourceFile=path.join(root,'public/clients/on-the-go/review/index.html');
const installerFile=path.join(root,'scripts/install-fabric-owned-edge.sh');
const fragmentFile=path.join(root,'infra/evercraft-edge/client001-on-the-go/Caddyfile.example');
const fabricHost='fabric.systemiacommandcenters.invalid';
const imageName='caddy:2';
const previousMarker='EVERCRAFT_CLIENT001_SYNTHETIC_PRIOR_FIXTURE';
const maxStdout=3*1024*1024;

function replaceExactlyOnce(source,oldPart,newPart){
 const first=source.indexOf(oldPart);
 if(first<0||source.indexOf(oldPart,first+oldPart.length)!==-1)
  throw Error('sandbox_caddy_source_drift');
 return source.replace(oldPart,newPart);
}

export function composeIsolatedHttpRehearsal(installer,fragment){
 const match=installer.match(/sudo tee \/etc\/evercraft\/Caddyfile >\/dev\/null <<'EOF'\n([\s\S]*?)\nEOF/);
 if(!match)throw Error('canonical_installer_edge_config_not_found');
 const base=match[1]+'\n';
 // First compose the same single-tenant route the source-only audit approves.
 // The following are TEST-ONLY address/root substitutions. The source
 // fragment and real /etc/evercraft/Caddyfile are never changed.
 let candidate=composeCandidate(base,fragment,{singleHost:true});
 candidate=replaceExactlyOnce(candidate,'  admin off\n','  admin off\n  auto_https off\n');
 candidate=replaceExactlyOnce(candidate,'{$EVERCRAFT_PUBLIC_HOST} {',
  'http://{$EVERCRAFT_PUBLIC_HOST}:18080 {');
 candidate=replaceExactlyOnce(candidate,'{$CLIENT001_DOMAIN} {',
  'http://{$CLIENT001_DOMAIN}:18080 {');
 candidate=replaceExactlyOnce(candidate,'root * /srv/evercraft/client001/current',
  'root * /srv/rehearsal/current');
 // The production Fabric handler is still present, but disable its
 // access-file logging *in the sandbox only* for read-only container roots.
 candidate=replaceExactlyOnce(candidate,
  '  log {\n    output file /var/log/caddy/evercraft-fabric-access.log\n    format json\n  }\n','');
 const directives=candidate.split('\n').filter(line=>!line.trimStart().startsWith('#')).join('\n');
 if(directives.includes('www.{$CLIENT001_DOMAIN}'))throw Error('sandbox_unexpected_www_alias');
 if(directives.includes('/srv/evercraft/client001/current'))throw Error('sandbox_live_client_path_leak');
 if(!candidate.includes('reverse_proxy 127.0.0.1:8787'))throw Error('sandbox_fabric_handler_missing');
 return candidate;
}

export function stageSandboxRelease(releaseRoot,htmlBytes){
 const digest=sha256(htmlBytes);
 const folder=path.join(releaseRoot,digest);
 fs.mkdirSync(folder,{mode:0o755});
 const file=path.join(folder,'index.html');
 fs.writeFileSync(file,htmlBytes,{mode:0o644,flag:'wx'});
 if(sha256(fs.readFileSync(file))!==digest)throw Error('sandbox_release_digest_mismatch');
 return {digest,folder};
}

export function switchSandboxPointer(sandbox,releaseDigest){
 if(!/^[a-f0-9]{64}$/.test(releaseDigest))throw Error('invalid_sandbox_release_digest');
 const folder=path.join(sandbox,'releases',releaseDigest);
 const stat=fs.lstatSync(folder);
 if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('invalid_sandbox_release_dir');
 const temp=path.join(sandbox,'.current-switch-'+crypto.randomBytes(6).toString('hex'));
 fs.symlinkSync(path.join('releases',releaseDigest),temp);
 try{fs.renameSync(temp,path.join(sandbox,'current'))}
 finally{if(fs.existsSync(temp))fs.unlinkSync(temp)}
 return fs.realpathSync(path.join(sandbox,'current'))===folder;
}

function invokeDocker(args,{acceptFailure=false,timeout=30000,input=undefined}={}){
 const p=spawnSync('docker',args,{encoding:'utf8',timeout,maxBuffer:maxStdout,input});
 if(p.error)throw Error('docker_command_unavailable_or_timed_out');
 if(p.status!==0&&!acceptFailure)throw Error('docker_command_failed');
 return p;
}

export function decodeRawHttp(raw){
 const boundary=raw.indexOf('\r\n\r\n');
 if(boundary<0)return {status:null,body:''};
 const head=raw.slice(0,boundary);
 const status=Number((/^HTTP\/1\.[01] (\d{3})/m.exec(head)||[])[1])||null;
 let body=raw.slice(boundary+4);
 if(/transfer-encoding:\s*chunked/i.test(head)){
  let offset=0,decoded='';
  for(let part=0;part<10000;part++){
   const end=body.indexOf('\r\n',offset);
   if(end<0)throw Error('sandbox_http_chunk_header_missing');
   const n=Number.parseInt(body.slice(offset,end).split(';',1)[0],16);
   if(!Number.isInteger(n)||n<0)throw Error('sandbox_http_chunk_invalid');
   if(n===0)break;
   decoded+=body.slice(end+2,end+2+n);
   offset=end+2+n+2;
  }
  body=decoded;
 }
 return {status,body};
}

function probe(container,host,route){
 // Send exactly ONE Host header, never a wget custom-header override:
 // the latter can inject duplicates and make hostname isolation vacuous.
 const wire='GET '+route+' HTTP/1.1\r\nHost: '+host+
  ':18080\r\nAccept-Encoding: identity\r\nConnection: close\r\n\r\n';
 const result=invokeDocker(['exec','-i',container,'nc','-w','3',
  '127.0.0.1','18080'],{acceptFailure:true,timeout:12000,input:wire});
 const parsed=decodeRawHttp(result.stdout);
 return {...parsed,exit:result.status};
}

const nap=ms=>new Promise(resolve=>setTimeout(resolve,ms));

export async function rehearse(){
 const receipt={schema:'evercraft.client001.nextgen-reversible-hosting.v1',
  state:'HOLD_PUBLIC_PROMOTION',scope:'disposable_nextgen_or_ci_docker_network_none',
  result:'HOLD_SANDBOX_INCOMPLETE',source_sha256:null,
  static_bytes_verified:false,old_fixture_served:false,
  candidate_served:false,rollback_restored_prior_fixture:false,
  tenant_host_isolated:false,unmatched_hosts_return_404:false,
  healthz_verified:false,robots_noindex_verified:false,
  unknown_path_404:false,existing_fabric_config_preserved_in_source:true,
  real_fabric_upstream_tested:false,
  public_hostname_tested:false,real_tls_tested:false,
  real_prior_client_release_tested:false,external_browser_tested:false,
  production_current_modified:false,production_caddy_modified:false,
  services_restarted:false,dns_modified:false,public_deploy_performed:false,
  customer_release_authorized:false};
 let sandbox=null,container=null;
 try{
  if(process.argv.length!==2)throw Error('usage_no_options');
  if(!fs.lstatSync(sourceFile).isFile())throw Error('canonical_source_missing');
  if(!fs.lstatSync(installerFile).isFile())throw Error('canonical_installer_missing');
  if(!fs.lstatSync(fragmentFile).isFile())throw Error('canonical_fragment_missing');
  const image=invokeDocker(['image','inspect',imageName],{acceptFailure:true});
  if(image.status!==0)throw Error('local_caddy_image_missing_no_automatic_download');
  const config=composeIsolatedHttpRehearsal(
   fs.readFileSync(installerFile,'utf8'),fs.readFileSync(fragmentFile,'utf8'));
  const currentHtml=fs.readFileSync(sourceFile);
  sandbox=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-client001-offline-'));
  // Only disposable synthetic test artifacts live here. The Docker Caddy
  // process has no DAC-bypass privileges; allow its sandbox mount traversal.
  fs.chmodSync(sandbox,0o755);
  const releaseRoot=path.join(sandbox,'releases');
  fs.mkdirSync(releaseRoot,{mode:0o755});
  const previousHtml=Buffer.from('<!doctype html><html><body>'+previousMarker+'</body></html>\n');
  const previous=stageSandboxRelease(releaseRoot,previousHtml);
  const latest=stageSandboxRelease(releaseRoot,currentHtml);
  if(previous.digest===latest.digest)throw Error('identical_release_fixtures');
  receipt.source_sha256=latest.digest;
  if(!switchSandboxPointer(sandbox,previous.digest))
   throw Error('initial_sandbox_pointer_failed');
  fs.writeFileSync(path.join(sandbox,'Caddyfile'),config,{mode:0o644,flag:'wx'});

  const name='evercraft-client001-offline-'+crypto.randomBytes(6).toString('hex');
  invokeDocker(['run','--rm','-d','--pull','never','--network','none',
   '--name',name,'--read-only','--cap-drop','ALL',
   '--security-opt','no-new-privileges',
   '--add-host',syntheticTenantHost+':127.0.0.1',
   '--add-host','www.'+syntheticTenantHost+':127.0.0.1',
   '--add-host','unrelated.invalid:127.0.0.1',
   '--tmpfs','/tmp:rw,nosuid,nodev,size=16m',
   '--tmpfs','/data:rw,nosuid,nodev,size=16m',
   '--tmpfs','/config:rw,nosuid,nodev,size=16m',
   '--env','EVERCRAFT_PUBLIC_HOST='+fabricHost,
   '--env','EVERCRAFT_ACME_EMAIL=ops@example.invalid',
   '--env','CLIENT001_DOMAIN='+syntheticTenantHost,
   '--mount','type=bind,source='+sandbox+',target=/srv/rehearsal,readonly',
   '--mount','type=bind,source='+path.join(sandbox,'Caddyfile')+
    ',target=/etc/caddy/Caddyfile,readonly',
   imageName,'caddy','run','--config','/etc/caddy/Caddyfile','--adapter','caddyfile']);
  container=name;
  let prior;
  for(let attempt=0;attempt<20;attempt++){
   prior=probe(container,syntheticTenantHost,'/');
   if(prior.status===200)break;
   await nap(200);
  }
  if(prior?.status!==200)throw Error('sandbox_prior_http_'+String(prior?.status??'none')+'_exit_'+String(prior?.exit??'none'));
  receipt.old_fixture_served=prior.body===previousHtml.toString('utf8');
  if(!receipt.old_fixture_served)throw Error('unexpected_prior_fixture_bytes');

  if(!switchSandboxPointer(sandbox,latest.digest))
   throw Error('candidate_pointer_switch_failed');
  const latestResponse=probe(container,syntheticTenantHost,'/');
  receipt.candidate_served=latestResponse.status===200;
  receipt.static_bytes_verified=sha256(latestResponse.body)===latest.digest;
  if(!receipt.candidate_served||!receipt.static_bytes_verified)
   throw Error('exact_candidate_bytes_not_served');

  const health=probe(container,syntheticTenantHost,'/healthz');
  receipt.healthz_verified=health.status===200&&
   health.body.includes('"service":"client001-static-edge"')&&
   health.body.includes('"payments":false');
  const robots=probe(container,syntheticTenantHost,'/robots.txt');
  receipt.robots_noindex_verified=robots.status===200&&
   /User-agent:\s*\*/.test(robots.body)&&/Disallow:\s*\//.test(robots.body);
  const missing=probe(container,syntheticTenantHost,'/not-a-client-route');
  receipt.unknown_path_404=missing.status===404;
  const alien=probe(container,'unrelated.invalid','/');
  const www=probe(container,'www.'+syntheticTenantHost,'/');
  // Caddy can return HTTP 200 with an empty body when no site matches.
  // A status alone is not proof of tenant content leakage. Require the
  // canonical page, earlier fixture AND identifying business copy to be
  // absent. Record strict 404 as a separate future public-edge gate.
  const absentClientBody=r=>r.status!==null&&
   sha256(r.body)!==latest.digest&&sha256(r.body)!==previous.digest&&
   !r.body.includes('On The Go Mobile Quick Lube');
  receipt.tenant_host_isolated=absentClientBody(alien)&&absentClientBody(www);
  receipt.unmatched_hosts_return_404=alien.status===404&&www.status===404;
  if(!receipt.healthz_verified||!receipt.robots_noindex_verified||
     !receipt.unknown_path_404||!receipt.tenant_host_isolated)
   throw Error('tenant_policy_h'+Number(receipt.healthz_verified)+
    '_r'+Number(receipt.robots_noindex_verified)+
    '_m'+Number(receipt.unknown_path_404)+
    '_i'+Number(receipt.tenant_host_isolated)+
    '_u'+String(alien.status??'none')+
    '_w'+String(www.status??'none')+
    '_uc'+Number(sha256(alien.body)===latest.digest)+
    '_wc'+Number(sha256(www.body)===latest.digest));

  if(!switchSandboxPointer(sandbox,previous.digest))
   throw Error('sandbox_rollback_pointer_failed');
  const restored=probe(container,syntheticTenantHost,'/');
  receipt.rollback_restored_prior_fixture=restored.status===200&&
   restored.body===previousHtml.toString('utf8')&&
   sha256(restored.body)===previous.digest;
  if(!receipt.rollback_restored_prior_fixture)
   throw Error('rollback_not_observed_at_http_layer');
  receipt.result='PASS_SANDBOX_ROLLBACK';
 }catch(e){
  receipt.result='HOLD_SANDBOX_INCOMPLETE';
  // No raw Caddyfile, site body, environment or Docker daemon diagnostics.
  receipt.reason=(String(e.message||'unknown').match(/^[a-z0-9_]+$/i)||
    ['sandbox_rehearsal_failure'])[0];
 }finally{
  if(container)invokeDocker(['rm','-f',container],{acceptFailure:true,timeout:10000});
  if(sandbox)fs.rmSync(sandbox,{force:true,recursive:true,maxRetries:2});
 }
 return receipt;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const result=await rehearse();
 process.stdout.write(JSON.stringify(result,null,2)+'\n');
 if(result.result!=='PASS_SANDBOX_ROLLBACK'){
  process.stderr.write('CLIENT001_SANDBOX_HOLD_REASON='+result.reason+'\n');
  process.exitCode=1;
 }
}
