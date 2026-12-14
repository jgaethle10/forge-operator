import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,chmodSync,rmSync,readFileSync,writeFileSync,symlinkSync,unlinkSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {SealedCirclesStore} from '../systemia/circles/sealed-store.mjs';
function fixture(t){const dir=mkdtempSync(join(tmpdir(),'circles-verify-'));chmodSync(dir,0o700);t.after(()=>rmSync(dir,{recursive:true,force:true}));const key=randomBytes(32);return {dir,key,file:join(dir,'membership.sealed'),make:(k=key)=>new SealedCirclesStore({directory:dir,key:k})};}
function seed(make){return make().transact(current=>{assert.equal(current,null);return {next:{text:'synthetic confidential',count:1},result:'saved'};});}
test('encrypted bytes, exact readback after reopening, file mode',t=>{const {make,file}=fixture(t);assert.equal(seed(make),'saved');assert.equal(make().transact(current=>({result:current.count})),1);assert.equal(readFileSync(file).includes(Buffer.from('synthetic confidential')),false);assert.equal(statSync(file).mode&0o777,0o600);});
test('read-only and thrown command preserve original bytes',t=>{const {make,file}=fixture(t);seed(make);const original=readFileSync(file);make().transact(current=>({result:current}));assert.throws(()=>make().transact(()=>{throw Error('reject');}),/reject/);assert.deepEqual(readFileSync(file),original);});
test('wrong key and tamper rejected',t=>{const {make,file}=fixture(t);seed(make);assert.throws(()=>make(randomBytes(32)).transact(current=>({result:current})));const b=readFileSync(file);b[b.length-1]^=1;writeFileSync(file,b);assert.throws(()=>make().transact(current=>({result:current})));assert.deepEqual(readFileSync(file),b);});
test('existing lock fails closed and is left in place',t=>{const {make,dir}=fixture(t);seed(make);const lock=join(dir,'membership.lock');writeFileSync(lock,'held',{mode:0o600});assert.throws(()=>make().transact(current=>({result:current})),/journal_locked/);assert.equal(readFileSync(lock,'utf8'),'held');});
test('unsafe file mode and symlink refused',t=>{const {make,file,dir}=fixture(t);seed(make);chmodSync(file,0o644);assert.throws(()=>make().transact(current=>({result:current})),/journal_file_invalid/);unlinkSync(file);const other=join(dir,'other');writeFileSync(other,'untouched',{mode:0o600});symlinkSync(other,file);assert.throws(()=>make().transact(current=>({result:current})));assert.equal(readFileSync(other,'utf8'),'untouched');});
test('unsafe directory and invalid key refused',t=>{const {make,dir}=fixture(t);assert.throws(()=>make(Buffer.alloc(31)),/journal_key_required/);chmodSync(dir,0o755);assert.throws(()=>make(),/private_directory_required/);chmodSync(dir,0o700);});
test('oversized update preserves previous state',t=>{const {make,file}=fixture(t);seed(make);const before=readFileSync(file);assert.throws(()=>make().transact(()=>({next:{text:'x'.repeat(8*1024*1024)},result:'bad'})),/journal_size_limit/);assert.deepEqual(readFileSync(file),before);});
