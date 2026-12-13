import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {EvercraftIdentity} from '../systemia/identity/identity.mjs';
import {EvercraftPassport} from '../systemia/passport/passport.mjs';
import {EvercraftMeter} from '../systemia/meter/meter.mjs';
import {createOpenAiInspectionAccess,INSPECTION_ACCESS} from '../systemia/mcp/openai-account-entitlement.mjs';

test('existing account access checks actual Identity, Passport and Meter without minting authority',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-openai-access-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const identity=new EvercraftIdentity({stateDir:path.join(root,'identity')});
 const passport=new EvercraftPassport({stateDir:path.join(root,'passport')});
 const meter=new EvercraftMeter({stateDir:path.join(root,'meter')});
 const subject_ref='user:synthetic-reviewer';
 identity.bootstrapOwner({subjectRef:subject_ref,login:'synthetic-reviewer',displayName:'Synthetic Reviewer',password:'synthetic-fixture-only-123',authorityReceiptRef:'fixture:identity'});
 const starts_at=new Date(Date.now()-60000).toISOString(),ends_at=new Date(Date.now()+600000).toISOString();
 const session={subject_ref,session_id:'fixture-session',issued_at:starts_at,expires_at:ends_at,
  audience:'https://fabric.systemiacommandcenters.com/mcp/openai',scopes:[INSPECTION_ACCESS.oauth_scope]};
 const verifyAccessToken=async token=>token==='fixture-valid'?session:token==='wrong-audience'?{...session,audience:'https://wrong.invalid'}:token==='wrong-user'?{...session,subject_ref:'user:other'}:token==='expired'?{...session,expires_at:starts_at}:token==='wrong-scope'?{...session,scopes:[]}:null;
 const check=createOpenAiInspectionAccess({identity,passport,meter,verifyAccessToken});
 for(const accessToken of [undefined,'wrong-audience','wrong-user','expired','wrong-scope','forged'])
  assert.equal((await check({accessToken})).state,'authentication_required');
 assert.equal((await check({accessToken:'fixture-valid'})).state,'feature_unavailable');
 const {product,scope,metric}=INSPECTION_ACCESS;
 passport.issueGrant({idempotency_key:'fixture-grant',subject_ref,issuer_ref:'fixture:operator',product,scopes:[scope],starts_at,ends_at,authority_state:'manual_authorized',authority_receipt_ref:'fixture:approval'});
 assert.equal((await check({accessToken:'fixture-valid'})).state,'feature_unavailable');
 const registered=meter.registerEntitlement({idempotency_key:'fixture-entitlement',subject_ref,product,metric,limit:1,starts_at,ends_at,authority_state:'manual_authorized',authority_receipt_ref:'fixture:existing-access'});
 const before=meter.getEntitlementState(registered.entitlement.entitlement_id);
 const result=await check({accessToken:'fixture-valid'});
 assert.deepEqual(result,{state:'existing_access_available',feature:'website_inspection',execution_authorized:false,purchase_initiated:false,usage_consumed:false});
 assert.equal(meter.getEntitlementState(registered.entitlement.entitlement_id).available,before.available);
 identity.revokeSession({sessionId:session.session_id,subjectRef:subject_ref});
 assert.equal((await check({accessToken:'fixture-valid'})).state,'authentication_required');
});
test('no permissive default verifier or substitute ledger',()=>{
 assert.throws(()=>createOpenAiInspectionAccess(),/trusted_identity/);
});
