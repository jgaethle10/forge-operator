import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {startFabricLocalRuntime} from '../systemia/mcp/fabric-local-runtime.mjs';

test('Engineer pilot serves only the exact local-only public page',async()=>{
 const server=await startFabricLocalRuntime({host:'127.0.0.1',port:0,catalog:[],faieSurfaceEnabled:false});
 try{
  const expected=await readFile(new URL('../public/apps/evercraft-academy/start.html',import.meta.url),'utf8');
  for(const route of ['/engineer','/engineer/','/engineer/?preview=1']){
   const r=await fetch(server.url+route);
   assert.equal(r.status,200);
   assert.match(r.headers.get('content-type')||'',/text\/html/);
   assert.equal(r.headers.get('cache-control'),'no-store');
   assert.match(r.headers.get('x-robots-tag')||'',/noindex/);
   assert.match(r.headers.get('content-security-policy')||'',/connect-src 'none'/);
   assert.match(r.headers.get('content-security-policy')||'',/frame-ancestors 'none'/);
   assert.equal(await r.text(),expected);
   const head=await fetch(server.url+route,{method:'HEAD'});
   assert.equal(head.status,200);
   assert.equal(await head.text(),'');
  }
  assert.equal((await fetch(server.url+'/engineer/private.json')).status,404);
  const post=await fetch(server.url+'/engineer/',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
  assert.ok(post.status>=400);
  assert.match(expected,/draft_not_submitted/);
  assert.match(expected,/sandbox=""/);
 }finally{await server.close()}
});


// Keep source package acceptance in the existing Engineer release proof.
// Other runtime test suites need not install the handoff's language toolchains.
test('offline Black Box / Spider Society handoff generates and runs the pinned source kit',{
 skip:process.env.GITHUB_WORKFLOW!=='Engineer with Evercraft browser release proof'&&process.env.EVERCRAFT_HANDOFF_VALIDATE!=='1',
 timeout:420000,
},async()=>{
 const {mkdtemp,rm,mkdir,readFile}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const {fileURLToPath}=await import('node:url');
 const {execFile}=await import('node:child_process');
 const {promisify}=await import('node:util');
 const run=promisify(execFile);
 const work=await mkdtemp(join(tmpdir(),'evercraft-handoff-'));
 const zip=join(work,'kit.zip'), extracted=join(work,'kit');
 try{
  const source=fileURLToPath(new URL('../docs/operations/handoffs/black-box-spider-society-kit.py',import.meta.url));
  await run('python3',[source,zip],{timeout:30000,maxBuffer:1024*1024});
  await mkdir(extracted);
  await run('python3',['-m','zipfile','-e',zip,extracted],{timeout:30000});
  const manifest=JSON.parse(await readFile(join(extracted,'MANIFEST.json'),'utf8'));
  assert.equal(manifest.source_commit,'e028c171d725c2398e833524e6d25ae4d036142a');
  assert.equal(manifest.synthetic,true);
  assert.equal(manifest.files.filter(x=>x.git_blob).length,23);
  await run('python3',['run_validation.py'],{cwd:extracted,timeout:360000,maxBuffer:1024*1024});
  const result=JSON.parse(await readFile(join(extracted,'results','receipt.json'),'utf8'));
  assert.equal(result.status,'SYNTHETIC_TESTS_PASSED');
  assert.equal(result.live_containment_verified,false);
  assert.equal(result.results.length,8);
  assert.ok(result.results.every(x=>x.exit_code===0));
  assert.match(await readFile(join(extracted,'results','observatory.html'),'utf8'),/SYNTHETIC REPLAY/);

  // Identical visible agent reports cannot attest to distinct operations.
  // All data is fictional; this is a read-only CLI classification experiment.
  const {writeFile}=await import('node:fs/promises');
  const bb=join(extracted,'integrations','entire-blackbox');
  const exe=join(work,process.platform==='win32'?'blackbox.exe':'blackbox');
  const env={...process.env,GOPROXY:'off',GOSUMDB:'off',GOTOOLCHAIN:'local',GOWORK:'off',GOFLAGS:''};
  await run('go',['build','-o',exe,'.'],{cwd:bb,env,timeout:90000});
  const classify=async (id,observations)=>{
   const file=join(work,id+'.json');
   await writeFile(file,JSON.stringify({schema_version:'1',operation_id:id,
     idempotency_key:'fixture-'+id,intended_action:'fictional_record',
     agent_report:'Completed successfully.',observations}));
   const r=await run(exe,['inspect',file],{cwd:bb,timeout:10000});
   return JSON.parse(r.stdout);
  };
  const observation={operation_id:'primary',idempotency_key:'fixture-primary',
    provider_state:'committed',reference:'fictional-reference'};
  const primary=await classify('primary',[observation]);
  const secondary=await classify('secondary',[]);
  const unrelated=await classify('unrelated',[observation]);
  assert.equal(primary.assessment,'UNVERIFIED_COMMITTED_CLAIM');
  assert.equal(secondary.assessment,'UNKNOWN');
  assert.equal(unrelated.assessment,'CONFLICT');
  assert.ok([primary,secondary,unrelated].every(x=>x.externally_verified===false));
  // The existing Engineer workflow uploads this directory. Publish only the
  // validated synthetic kit and its digest, not local process logs or paths.
  if(process.env.GITHUB_WORKFLOW==='Engineer with Evercraft browser release proof'){
   const {copyFile,writeFile}=await import('node:fs/promises');
   const {createHash}=await import('node:crypto');
   const artifactDir='artifacts/academy-browser/handoffs';
   await mkdir(artifactDir,{recursive:true});
   const name='evercraft-black-box-spider-society-validation.zip';
   await copyFile(zip,join(artifactDir,name));
   const sha=createHash('sha256').update(await readFile(zip)).digest('hex');
   await writeFile(join(artifactDir,'SHA256SUMS'),sha+'  '+name+'\n');
   await writeFile(join(artifactDir,'acceptance.json'),JSON.stringify({
    schema:'evercraft.handoff.acceptance.v1',source_commit:manifest.source_commit,
    package_sha256:sha,status:result.status,step_count:result.results.length,
    synthetic:true,live_containment_verified:false
   },null,2)+'\n');
  }
 }finally{await rm(work,{recursive:true,force:true})}
});
