import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,chmodSync,rmSync,readFileSync,writeFileSync,symlinkSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {CirclesJournal} from '../systemia/circles/journal.mjs';
import {SealedCirclesStore} from '../systemia/circles/sealed-store.mjs';
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'circles-journal-'));chmodSync(dir,0o700);
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const key=randomBytes(32),allowed=new Set(['owner_001','member_002','outsider_003']);
 const make=(k=key)=>new CirclesJournal({store:new SealedCirclesStore({directory:dir,key:k}),authorize:({principal})=>allowed.has(principal)});
 return {dir,key,allowed,make};
}
function seed(j){
 const {circle_id:circleId}=j.execute('owner_001','createCircle',{name:'Synthetic private circle',region:'Synthetic region',professionPolicy:'open'});
 const {application_id}=j.execute('member_002','applyForSeat',{circleId,profession:'Builder'});
 j.execute('owner_001','reviewApplication',{applicationId:application_id,decision:'approve'});
 return circleId;
}
test('Restart preserves membership, consent, invitations and introductions',t=>{
 const {make,dir}=fixture(t),j=make(),circleId=seed(j);
 j.execute('member_002','setRosterVisibility',{circleId,visible:true});
 j.execute('member_002','setNetworkDiscovery',{circleId,enabled:true});
 const {invitation_id}=j.execute('owner_001','invite',{circleId,targetPrincipal:'outsider_003',profession:'Builder'});
 const {introduction_id}=j.execute('owner_001','requestIntroduction',{circleId,recipientPrincipal:'member_002',purpose:'Synthetic purpose'});
 const recovered=make();
 assert.equal(recovered.execute('owner_001','roster',{circleId}).counts.active,2);
 assert.equal(recovered.execute('owner_001','findMatches',{profession:'Builder'})[0].principal_ref,'member_002');
 recovered.execute('outsider_003','respondInvitation',{invitationId:invitation_id,accept:true});
 recovered.execute('member_002','respondIntroduction',{introductionId:introduction_id,accept:true});
 assert.equal(make().execute('owner_001','roster',{circleId}).counts.active,3);
 assert.equal(make().execute('member_002','myIntroductions',{circleId})[0].state,'accepted');
 assert.equal(readFileSync(join(dir,'membership.sealed')).includes(Buffer.from('Synthetic private circle')),false);
});
test('Fresh authorization is required even after previously authorized history',t=>{
 const {make,allowed}=fixture(t),j=make(),circleId=seed(j);
 allowed.delete('member_002');
 assert.throws(()=>make().execute('member_002','roster',{circleId}),/identity_authorization_required/);
 assert.equal(make().execute('owner_001','roster',{circleId}).counts.active,2);
});
test('Rejected commands and unknown fields leave encrypted bytes unchanged',t=>{
 const {make,dir}=fixture(t),j=make(),circleId=seed(j),file=join(dir,'membership.sealed'),before=readFileSync(file);
 assert.throws(()=>j.execute('outsider_003','setRosterVisibility',{circleId,visible:true}),/active_membership_required/);
 assert.throws(()=>j.execute('owner_001','roster',{circleId,actor:'member_002'}),/unexpected_field/);
 assert.throws(()=>j.execute('owner_001','publicReadiness',{}),/operation_invalid/);
 j.execute('owner_001','roster',{circleId});
 assert.deepEqual(readFileSync(file),before);
});
test('Tampering and wrong key fail closed',t=>{
 const {make,dir}=fixture(t),circleId=seed(make()),file=join(dir,'membership.sealed');
 assert.throws(()=>make(randomBytes(32)).execute('owner_001','roster',{circleId}));
 const b=readFileSync(file);b[b.length-1]^=1;writeFileSync(file,b);
 assert.throws(()=>make().execute('owner_001','roster',{circleId}));
 assert.deepEqual(readFileSync(file),b);
});
test('Concurrent or abandoned lock fails closed without removing the lock',t=>{
 const {make,dir}=fixture(t),circleId=seed(make()),lock=join(dir,'membership.lock');
 writeFileSync(lock,'synthetic lock',{mode:0o600});
 assert.throws(()=>make().execute('owner_001','roster',{circleId}),/journal_locked/);
 assert.equal(readFileSync(lock,'utf8'),'synthetic lock');
});
test('Unsafe file and directory modes, and symlink state, are refused',t=>{
 const {make,dir,key}=fixture(t),circleId=seed(make()),file=join(dir,'membership.sealed');
 chmodSync(file,0o644);
 assert.throws(()=>make().execute('owner_001','roster',{circleId}),/journal_file_invalid/);
 chmodSync(file,0o600);unlinkSync(file);
 const other=join(dir,'other');writeFileSync(other,'synthetic',{mode:0o600});symlinkSync(other,file);
 assert.throws(()=>make().execute('owner_001','roster',{circleId}));
 assert.equal(readFileSync(other,'utf8'),'synthetic');
 chmodSync(dir,0o755);
 assert.throws(()=>new SealedCirclesStore({directory:dir,key}),/private_directory_required/);
 chmodSync(dir,0o700);
});
test('Commit failure does not return a successful domain response',()=>{
 let state=null,fail=true;
 const store={transact(fn){const d=fn(state);if(Object.hasOwn(d,'next')){if(fail)throw Error('synthetic write failure');state=d.next;}return d.result;}};
 const j=new CirclesJournal({store,authorize:()=>true});
 assert.throws(()=>j.execute('owner_001','createCircle',{name:'Test',region:'Test'}),/synthetic write failure/);
 assert.equal(state,null);fail=false;
 const result=j.execute('owner_001','createCircle',{name:'Test',region:'Test'});
 assert.equal(state.events.length,1);
 assert.equal(j.execute('owner_001','roster',{circleId:result.circle_id}).counts.active,1);
});
