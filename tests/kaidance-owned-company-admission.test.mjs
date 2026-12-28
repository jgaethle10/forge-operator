import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
 planOwnedCompanyHeartbeat,COMPANY_HEARTBEAT_OWNER_FLAG
} from '../systemia/compute/kaidance-company-resident-admission.mjs';

test('existing Systemia Core company heartbeat is off by default, no extra scheduler',()=>{
 const plan=planOwnedCompanyHeartbeat();
 assert.equal(plan.enabled,false);
 assert.deepEqual(plan.service_env,{});
 assert.deepEqual(plan.mission_sources,[]);
 assert.equal(plan.new_scheduler_created,false);
 assert.equal(plan.service_added,false);
});
test('explicit owner opt-in binds only existing private Core output and mission publisher path',()=>{
 const plan=planOwnedCompanyHeartbeat({
  enabled:true,workspaceRoot:'/private/organism/compute/services/systemia-core/workspace'
 });
 assert.equal(plan.enabled,true);
 assert.equal(plan.service_env.SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR,
  '/private/organism/compute/services/systemia-core/workspace/kaidance-company-heartbeat');
 assert.deepEqual(plan.mission_sources,[{
  source_key:'kaidance-company-heartbeat',
  path:'kaidance-company-heartbeat/mission-snapshot.json',
  required:false,
  stale_after_seconds:900
 }]);
 for(const key of ['new_scheduler_created','service_added','private_research_export_enabled',
  'autonomous_research_authorized','publication_authorized'])
  assert.equal(plan[key],false);
 assert.equal(COMPANY_HEARTBEAT_OWNER_FLAG,'SYSTEMIA_KAIDANCE_COMPANY_HEARTBEAT_ENABLED');
});
test('owner opt-in requires a trusted absolute workspace path, no path traversal',()=>{
 for(const root of ['',null,'relative/path','/tmp/../bad','/private\0x']){
  assert.throws(()=>planOwnedCompanyHeartbeat({enabled:true,workspaceRoot:root}));
 }
 assert.throws(()=>planOwnedCompanyHeartbeat({enabled:'true',workspaceRoot:'/private'}));
 assert.equal(planOwnedCompanyHeartbeat({enabled:false,workspaceRoot:''}).enabled,false);
});
test('existing organism and Core use one bool, one resident, one publisher, and no new clock',()=>{
 const organism=fs.readFileSync('systemia/compute/local-organism.mjs','utf8');
 const core=fs.readFileSync('systemia/compute/runtime-node.mjs','utf8');
 const config=JSON.parse(fs.readFileSync('systemia/core/resident-services.json','utf8'));
 const rows=config.services.filter(x=>x.service_key==='kaidance-company-heartbeat');
 assert.equal(rows.length,1);
 assert.equal(rows[0].mode,'cycle');
 assert.equal(rows[0].cadence_seconds,300);
 assert.equal(rows[0].optional_when_unconfigured,true);
 assert.equal(rows[0].env_args['--out'],'SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR');
 assert.match(organism,/companyHeartbeatEnabled:\s*process\.env\.SYSTEMIA_KAIDANCE_COMPANY_HEARTBEAT_ENABLED === 'true'/);
 assert.match(organism,/company_heartbeat_enabled:\s*companyHeartbeatEnabled === true/);
 assert.match(core,/enabled:\s*body\.input\?\.company_heartbeat_enabled === true/);
 assert.match(core,/\.\.\.companyHeartbeat\.mission_sources/);
 assert.match(core,/\.\.\.companyHeartbeat\.service_env/);
 assert.match(core,/company_heartbeat_private_directory_required/);
 assert.match(core,/new SystemiaCoreResidentSupervisor\(/);
 assert.doesNotMatch(fs.readFileSync('systemia/compute/kaidance-company-resident-admission.mjs','utf8'),
  /setInterval\(|setTimeout\(|systemctl|cron:|spawn\(/);
});

test('archive private flag is stripped from inherited environments and unrelated children',async()=>{
 const {residentChildEnv}=await import('../systemia/core/resident-supervisor.mjs');
 const os=await import('node:os');
 const env={KEEP:'yes',SYSTEMIA_KAIDANCE_GMAIL_ARCHIVE_ENABLED:'true',SYSTEMIA_GMAIL_ARCHIVE_ROOT:'/untrusted'};
 const archive={enabled:true,root:'/untrusted/override'};
 for(const service of ['portfolio-sentinel','mission-publisher','unknown'])
  assert.deepEqual(residentChildEnv(env,service,null,archive),{KEEP:'yes'});
 assert.deepEqual(residentChildEnv(env,'kaidance-company-heartbeat'),{KEEP:'yes'});
 assert.deepEqual(residentChildEnv({...env,GITHUB_ACTIONS:'true'},'kaidance-company-heartbeat',null,archive),{KEEP:'yes',GITHUB_ACTIONS:'true'});
 const result=residentChildEnv(env,'kaidance-company-heartbeat',null,archive);
 assert.deepEqual(result,os.hostname().toLowerCase()==='nextgen'?{
  KEEP:'yes',SYSTEMIA_KAIDANCE_GMAIL_ARCHIVE_ENABLED:'true',
  SYSTEMIA_GMAIL_ARCHIVE_ROOT:path.join(os.homedir(),'.local/state/evercraft-revenue-desk')
 }:{KEEP:'yes'});
 assert.equal(env.SYSTEMIA_GMAIL_ARCHIVE_ROOT,'/untrusted');
});
test('Core uses explicit local archive configuration and the company child uses the dedicated binding',()=>{
 const core=fs.readFileSync('systemia/compute/runtime-node.mjs','utf8');
 const runner=fs.readFileSync('systemia/organism/kaidance-company-heartbeat-runner.mjs','utf8');
 assert.match(core,/privateRevenueArchive: companyHeartbeat\.enabled && kaidanceDeploymentId === 'kaidance-local-resident'/);
 assert.match(core,/enabled: process\.env\.SYSTEMIA_KAIDANCE_GMAIL_ARCHIVE_ENABLED === 'true'/);
 assert.doesNotMatch(core,/body\.input\?\.gmail_archive/);
 assert.match(runner,/root:process\.env\.SYSTEMIA_GMAIL_ARCHIVE_ROOT\|\|''/);
});
