import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,chmod,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {admitMission} from './control-plane.mjs';
import {preserveOriginalAdmission} from './admission-custody.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
async function fixture(fn){
 const root=await mkdtemp(join(tmpdir(),'admission-original-'));
 await chmod(root,0o700);await mkdir(join(root,'originals'),{mode:0o700});
 const plan=admitMission({request:{mission_key:'fixture-mission',objective:'Custody proof',tasks:[{work_key:'one',title:'Review',work_type:'research'}]}});
 const originalBytes=Buffer.from(JSON.stringify(plan,null,2)+'\n');
 const opts={authorityRoot:root,relativeDirectory:'originals',repositoryRoot:process.cwd(),originalBytes};
 try{await fn({root,plan,opts,originalBytes});}finally{await rm(root,{recursive:true,force:true});}
}
test('preserves byte-exact original and idempotently reads back without goal or dispatch grant',async()=>{
 await fixture(async({root,opts,originalBytes})=>{
  const a=await preserveOriginalAdmission(opts),b=await preserveOriginalAdmission(opts);
  assert.equal(a.created,true);assert.equal(b.created,false);
  assert.equal(a.admission_sha256,sha(originalBytes));
  assert.deepEqual(await readFile(join(root,a.admission_relpath)),originalBytes);
  assert.equal(a.goal_binding_verified,false);assert.equal(a.execution_authorized,false);
 });
});
test('held original is retained without promotion; forged receipt is rejected',async()=>{
 await fixture(async({opts,plan})=>{
  const held=admitMission({request:{mission_key:'held',objective:'Hold proof',tasks:[{work_key:'one',title:'Unknown product',work_type:'research',product_key:'never-a-product'}]}});
  assert.equal(held.receipt.admitted,false);
  const a=await preserveOriginalAdmission({...opts,originalBytes:Buffer.from(JSON.stringify(held))});
  assert.equal(a.admitted,false);assert.equal(a.execution_authorized,false);
  plan.receipt.admitted=!plan.receipt.admitted;
  await assert.rejects(()=>preserveOriginalAdmission({...opts,originalBytes:Buffer.from(JSON.stringify(plan))}),/hash/);
 });
});
test('fails closed on existing divergent bytes, symlink, public mode or checkout overlap',async()=>{
 await fixture(async({root,opts,originalBytes})=>{
  const target=join(root,'originals',sha(originalBytes)+'.json');
  await writeFile(target,'x',{mode:0o600});
  await assert.rejects(()=>preserveOriginalAdmission(opts),/custody/);
  assert.equal(await readFile(target,'utf8'),'x');
  await rm(target);await symlink(join(root,'missing'),target);
  await assert.rejects(()=>preserveOriginalAdmission(opts));
  await rm(target);await chmod(join(root,'originals'),0o755);
  await assert.rejects(()=>preserveOriginalAdmission(opts),/private/);
  await assert.rejects(()=>preserveOriginalAdmission({...opts,repositoryRoot:root}),/overlaps/);
 });
});
