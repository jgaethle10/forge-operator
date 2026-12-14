// Explicit host composition; no default credentials, account creation, or grant issuance.
import {EvercraftIdentity} from '../identity/identity.mjs';
import {verifyEvercraftSession} from '../evercraft-home/identity.mjs';
import {EvercraftPassport} from '../passport/passport.mjs';
import {SealedCirclesStore} from './sealed-store.mjs';
import {createCirclesService} from './service.mjs';

export function createCirclesHostService({membershipDir,membershipKey,identityStateDir,passportStateDir,sessionKeyring,now=()=>new Date().toISOString()}={}){
 if(!identityStateDir||!passportStateDir)throw Error('identity_and_passport_state_required');
 if(!sessionKeyring||typeof sessionKeyring!=='object'||Array.isArray(sessionKeyring)||!Object.keys(sessionKeyring).length)
  throw Error('session_keyring_required');
 const keys=Object.freeze(Object.fromEntries(Object.entries(sessionKeyring).map(([id,key])=>{
  if(!/^[A-Za-z0-9._:-]{1,80}$/.test(id)||['__proto__','constructor','prototype'].includes(id)||typeof key!=='string'||Buffer.byteLength(key)<32)throw Error('session_keyring_invalid');
  return [id,key];
 })));
 const identity=new EvercraftIdentity({stateDir:identityStateDir});
 const passport=new EvercraftPassport({stateDir:passportStateDir});
 const store=new SealedCirclesStore({directory:membershipDir,key:membershipKey});
 return createCirclesService({store,passport,now,resolveSession(token){
  if(typeof token!=='string'||token.length>8192)throw Error('verified_session_required');
  const at=new Date(now());
  if(!Number.isFinite(at.getTime()))throw Error('server_clock_invalid');
  const session=verifyEvercraftSession(token,keys,{now:at});
  if(!Object.hasOwn(keys,session.signing_key_id)||Date.parse(session.issued_at)>at.getTime())throw Error('session_invalid');
  identity.assertSessionActive(session);
  return {verified:true,subject_ref:session.subject_ref,expires_at:session.expires_at};
 }});
}
