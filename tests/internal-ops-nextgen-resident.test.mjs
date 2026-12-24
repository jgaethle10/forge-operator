import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {residentChildEnv} from '../systemia/core/resident-supervisor.mjs';
import {runCompanyHeartbeat} from '../systemia/organism/kaidance-company-heartbeat-runner.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
test('Internal Ops is owner-local, nextgen-only, restricted to the existing company child, and inert in CI',()=>{
 const flag='SYSTEMIA_KAIDANCE_INTERNAL_OPS_ENABLED';
 const ai='SYSTEMIA_KAIDANCE_INTERNAL_OPS_LOCAL_AI';
 const lease='SYSTEMIA_INTERNAL_OPS_ON_DEMAND_MODEL';
 const key='SYSTEMIA_INTERNAL_OPS_MODEL_KEY_FILE';
 const injected={[flag]:'true',[ai]:'true',[lease]:'true',[key]:'/untrusted/key'};
 const ordinary=residentChildEnv(injected,'kaidance-company-heartbeat');
 for(const k of [flag,ai,lease,key])assert.equal(ordinary[k],undefined);
 const owner={enabled:true};
 const unrelated=residentChildEnv(injected,'unrelated-service',null,null,owner);
 const ci=residentChildEnv({...injected,GITHUB_ACTIONS:'true'},'kaidance-company-heartbeat',null,null,owner);
 for(const k of [flag,ai,lease,key]){assert.equal(unrelated[k],undefined);assert.equal(ci[k],undefined);}
 const admitted=residentChildEnv(injected,'kaidance-company-heartbeat',null,null,owner);
 assert.equal(admitted[flag],os.hostname().toLowerCase()==='nextgen'?'true':undefined);
 for(const k of [ai,lease,key])assert.equal(admitted[k],undefined);
});
test('Consolidated runner records private simulator memory on consecutive existing ticks with inference held',()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'internal-ops-v6-'));
 try{
  const now=new Date('2026-12-04T07:00:00Z');
  const disabledOut=path.join(tmp,'disabled','kaidance-company-heartbeat');
  const disabled=runCompanyHeartbeat({root,outDir:disabledOut,now});
  assert.equal(disabled.report.internal_ops.state,'not_admitted');
  assert.equal(fs.existsSync(path.join(disabledOut,'internal-ops')),false);
  const outDir=path.join(tmp,'enabled','kaidance-company-heartbeat');
  const args={root,outDir,now,internalOpsEnabled:true};
  const first=runCompanyHeartbeat(args);
  const one=first.report.internal_ops;
  assert.equal(one.state,'reconciled');
  assert.equal(one.simulator_status,'passed');
  assert.equal(one.ai_status,'not_admitted');
  assert.equal(one.memory_records,1);
  assert.equal(runCompanyHeartbeat(args).duplicate,true);
  const second=runCompanyHeartbeat({...args,now:new Date(+now+300000)});
  assert.equal(second.report.internal_ops.memory_records,2);
  assert.equal(second.report.internal_ops.simulator_proof_this_tick,false);
  const file=path.join(outDir,'internal-ops','memory.json');
  assert.equal(fs.statSync(file).mode&0o777,0o600);
  const m=JSON.parse(fs.readFileSync(file,'utf8'));
  assert.equal(m.history.length,2);
  assert.ok(m.history.every(h=>h.ai_attempted===false));
  assert.equal(second.report.internal_ops.execution_authorized,false);
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
