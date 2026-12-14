import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {EvercraftCirclesKernel} from '../systemia/circles/kernel.mjs';

const principals=new Set(['owner_001','member_002','member_003','member_004','outsider_005']);
function fixture(){
 const calls=[];
 let i=0;
 const kernel=new EvercraftCirclesKernel({
  authorize:({principal,scope,resource})=>{
   calls.push({principal,scope,resource});
   return principals.has(principal);
  },
  now:()=>new Date('2026-11-05T20:00:00.000Z').toISOString(),
  newId:()=>String(++i).padStart(4,'0'),
 });
 return {kernel,calls};
}
function seed(){
 const {kernel,calls}=fixture();
 const {circle_id:circleId}=kernel.createCircle('owner_001',{
  name:'Yakima Founding Circle',region:'Yakima, WA',kind:'home',profession:'Organizer'});
 const owner=kernel.roster('owner_001',{circleId});
 assert.equal(owner.counts.active,1);
 return {kernel,calls,circleId};
}

test('Missing trusted identity verifier denies ALL member operations',()=>{
 const k=new EvercraftCirclesKernel();
 assert.throws(()=>k.createCircle('owner_001',{name:'X',region:'Yakima'}),/identity_authorization_required/);
 assert.throws(()=>k.roster('owner_001',{circleId:'anything'}),/identity_authorization_required/);
 assert.throws(()=>k.applyForSeat('owner_001',{circleId:'anything',profession:'Plumbing'}),/identity_authorization_required/);
 assert.deepEqual(k.publicReadiness(),{
  schema:'evercraft.circles.domain-readiness.v1',
  domain_engine:'source_only',private_membership_api_live:false,
  payment_ready:false,founding_enrollment_live:false
 });
});
test('Applicant cannot self-approve; organizer can approve with one category seat',()=>{
 const {kernel:k,circleId}=seed();
 const app=k.applyForSeat('member_002',{circleId,profession:'Plumbing',reason:'Local contractor'});
 assert.equal(app.member,false);assert.equal(app.paid,false);
 assert.throws(()=>k.reviewApplication('member_002',{applicationId:app.application_id,decision:'approve'}),/active_membership_required/);
 assert.deepEqual(k.reviewApplication('owner_001',{applicationId:app.application_id,decision:'approve'}),
  {application_id:app.application_id,state:'approved'});
 const second=k.applyForSeat('member_003',{circleId,profession:'PLUMBING'});
 assert.throws(()=>k.reviewApplication('owner_001',{applicationId:second.application_id,decision:'approve'}),/category_seat_taken/);
 assert.equal(k.roster('owner_001',{circleId}).counts.active,2);
});
test('Invitations must be accepted by the named recipient before joining',()=>{
 const {kernel:k,circleId}=seed();
 const offer=k.invite('owner_001',{circleId,targetPrincipal:'member_002',profession:'Electrician'});
 assert.equal(offer.membership_created,false);
 assert.equal(k.roster('owner_001',{circleId}).counts.active,1);
 assert.throws(()=>k.respondInvitation('outsider_005',{invitationId:offer.invitation_id,accept:true}),/invitation_not_yours/);
 const accepted=k.respondInvitation('member_002',{invitationId:offer.invitation_id,accept:true});
 assert.equal(accepted.state,'accepted');
 assert.equal(k.roster('owner_001',{circleId}).counts.active,2);
 assert.throws(()=>k.respondInvitation('member_002',{invitationId:offer.invitation_id,accept:true}),/invitation_already_resolved/);
});
test('Roster visibility is opt-in; one member cannot read a different circle',()=>{
 const {kernel:k,circleId}=seed();
 const app=k.applyForSeat('member_002',{circleId,profession:'HVAC'});
 k.reviewApplication('owner_001',{applicationId:app.application_id,decision:'approve'});
 assert.deepEqual(k.roster('member_002',{circleId}).members.map(x=>x.principal_ref),['member_002']);
 k.setRosterVisibility('owner_001',{circleId,visible:true});
 assert.deepEqual(k.roster('member_002',{circleId}).members.map(x=>x.principal_ref),['owner_001','member_002']);
 const other=k.createCircle('member_003',{name:'Spokane Home',region:'Spokane, WA'});
 assert.throws(()=>k.roster('member_002',{circleId:other.circle_id}),/active_membership_required/);
 assert.throws(()=>k.requestIntroduction('member_002',{circleId:other.circle_id,recipientPrincipal:'member_003',purpose:'Hello'}),/active_membership_required/);
});
test('Introductions cannot leak to unrelated members and require recipient consent',()=>{
 const {kernel:k,circleId}=seed();
 const a=k.applyForSeat('member_002',{circleId,profession:'Electrician'});
 const b=k.applyForSeat('member_003',{circleId,profession:'Roofer'});
 const c=k.applyForSeat('member_004',{circleId,profession:'Builder'});
 for(const x of [a,b,c])k.reviewApplication('owner_001',{applicationId:x.application_id,decision:'approve'});
 const intent=k.requestIntroduction('member_002',{circleId,recipientPrincipal:'member_003',purpose:'Would you discuss a possible project?'});
 assert.equal(intent.contact_shared,false);
 assert.equal(k.myIntroductions('member_004',{circleId}).length,0);
 assert.equal(k.myIntroductions('member_002',{circleId}).length,1);
 assert.throws(()=>k.respondIntroduction('member_004',{introductionId:intent.introduction_id,accept:true}),/introduction_not_yours/);
 assert.equal(k.respondIntroduction('member_003',{introductionId:intent.introduction_id,accept:false}).state,'declined');
 assert.throws(()=>k.respondIntroduction('member_003',{introductionId:intent.introduction_id,accept:true}),/introduction_already_resolved/);
 assert.equal(k.myIntroductions('owner_001',{circleId}).length,0);
});
test('Production-public metadata cannot imply a live paid product',()=>{
 const source=readFileSync(new URL('../systemia/circles/kernel.mjs',import.meta.url),'utf8');
 assert.doesNotMatch(source,/\bfetch\s*\(|\bXMLHttpRequest\b|https?:\/\/|base44\.app|Stripe\(|\blocalStorage\b/);
 assert.match(source,/identity_authorization_required/);
 assert.match(source,/payment_ready:false/);
});

test('Open profession circles permit multiple approved and invited same-category members',()=>{
 const {kernel:k}=fixture();
 const circle=k.createCircle('owner_001',{name:'Yakima open circle',region:'Yakima, WA',professionPolicy:'open'});
 assert.equal(circle.profession_policy,'open');
 const circleId=circle.circle_id;
 const a=k.applyForSeat('member_002',{circleId,profession:'Plumbing'});
 const b=k.applyForSeat('member_003',{circleId,profession:'PLUMBING'});
 assert.throws(()=>k.reviewApplication('member_002',{applicationId:a.application_id,decision:'approve'}),/active_membership_required/);
 k.reviewApplication('owner_001',{applicationId:a.application_id,decision:'approve'});
 k.reviewApplication('owner_001',{applicationId:b.application_id,decision:'approve'});
 const invitation=k.invite('owner_001',{circleId,targetPrincipal:'member_004',profession:'plumbing'});
 assert.throws(()=>k.respondInvitation('outsider_005',{invitationId:invitation.invitation_id,accept:true}),/invitation_not_yours/);
 k.respondInvitation('member_004',{invitationId:invitation.invitation_id,accept:true});
 assert.equal(k.roster('owner_001',{circleId}).counts.active,4);
 assert.equal(k.roster('member_002',{circleId}).members.length,1);
 assert.throws(()=>k.roster('outsider_005',{circleId}),/active_membership_required/);
});
test('Profession policy defaults to exclusive and rejects unknown values',()=>{
 const {kernel:k}=fixture();
 assert.equal(k.createCircle('owner_001',{name:'Default',region:'Yakima'}).profession_policy,'exclusive');
 assert.throws(()=>k.createCircle('owner_001',{name:'Invalid',region:'Yakima',professionPolicy:'anything'}),/profession_policy_invalid/);
});

test('Consent-scoped matching follows real active shared and warm paths across circle layers',()=>{
 const {kernel:k}=fixture();
 const home=k.createCircle('owner_001',{name:'Home',region:'Yakima',profession:'Organizer'}).circle_id;
 const add=(owner,circleId,actor,profession)=>{
  const a=k.applyForSeat(actor,{circleId,profession});
  k.reviewApplication(owner,{applicationId:a.application_id,decision:'approve'});
 };
 const opt=(actor,circleId)=>{
  k.setRosterVisibility(actor,{circleId,visible:true});
  k.setNetworkDiscovery(actor,{circleId,enabled:true});
 };
 add('owner_001',home,'member_002','Builder');
 add('owner_001',home,'member_003','Plumber');
 k.setRosterVisibility('member_003',{circleId:home,visible:true});
 const regional=k.createCircle('member_002',{name:'Regional',region:'PNW',kind:'regional',profession:'Builder'});
 assert.equal(regional.profession_policy,'open');
 add('member_002',regional.circle_id,'member_004','Plumber');
 const international=k.createCircle('member_002',{name:'International',region:'Global',kind:'international',profession:'Builder'}).circle_id;
 add('member_002',international,'member_004','Plumber');
 const disconnected=k.createCircle('outsider_005',{name:'Unrelated',region:'Elsewhere',kind:'international',profession:'Plumber'}).circle_id;
 opt('outsider_005',disconnected);
 assert.throws(()=>k.setNetworkDiscovery('member_002',{circleId:home,enabled:true}),/roster_visibility_required/);
 assert.deepEqual(k.findMatches('owner_001',{profession:'plumber'}).map(x=>x.principal_ref),['member_003']);
 for(const id of [home,regional.circle_id,international])opt('member_002',id);
 opt('member_004',regional.circle_id);
 opt('member_004',international);
 const matches=k.findMatches('owner_001',{profession:' PLUMBER '});
 assert.deepEqual(matches.map(x=>x.principal_ref),['member_003','member_004']);
 assert.equal(matches[1].path,'warm');
 assert.equal(matches[1].bridge_ref,'member_002');
 assert.equal(matches[1].contact_shared,false);
 assert.equal(k.findMatches('owner_001',{profession:'plumber',scope:'international'})[0].principal_ref,'member_004');
 assert.deepEqual(k.findMatches('owner_001',{profession:'plumber',limit:1}).map(x=>x.principal_ref),['member_003']);
 assert.throws(()=>k.findMatches('owner_001',{profession:'plumber',limit:21}),/match_limit_invalid/);
 assert.throws(()=>k.findMatches('owner_001',{profession:'plumber',scope:'invalid'}),/circle_kind_invalid/);
 k.setRosterVisibility('member_002',{circleId:home,visible:false});
 assert.deepEqual(k.findMatches('owner_001',{profession:'plumber'}).map(x=>x.principal_ref),['member_003']);
 k.setRosterVisibility('member_002',{circleId:home,visible:true});
 assert.equal(k.findMatches('owner_001',{profession:'plumber',scope:'regional'}).length,0);
});
test('Discovery denies missing identity authority and does not accept caller-supplied graph',()=>{
 const k=new EvercraftCirclesKernel();
 assert.throws(()=>k.findMatches('owner_001',{profession:'Builder'}),/identity_authorization_required/);
 const {kernel:authorized}=fixture();
 assert.deepEqual(authorized.findMatches('owner_001',{profession:'Builder',memberships:[{principal_ref:'outsider_005'}]}),[]);
});
