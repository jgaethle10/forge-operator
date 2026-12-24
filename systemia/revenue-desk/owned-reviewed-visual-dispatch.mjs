// Local interactive owner-operated handoff; not an unattended sender or CLI.
// Import only from the trusted canonical Revenue Desk runtime on its owner node.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createInterface} from 'node:readline/promises';
import {desktopClient,readPrivateJson,refreshBinding} from './owned-gmail-binding.mjs';
import {consent} from './owned-inline-owner-consent.mjs';
import {reviewReservedVisualPackage,dispatchReservedVisualOnce} from './atomic-send-reservations.mjs';
import {verifySource} from './owned-draft-review-runner.mjs';
const sha=b=>'sha256:'+createHash('sha256').update(b).digest('hex');
const fail=reason=>{throw Error(reason)};
const here=path.dirname(fileURLToPath(import.meta.url));
const safePrint=x=>JSON.stringify(x).replace(/[\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
export function exactOwnerReview({reservationId,raw,image,sender,recipient,subject,body,alt,challenge}={}){
 if(!/^outreach_[0-9a-f-]{36}$/i.test(reservationId??'')||!Buffer.isBuffer(raw)||!raw.length||raw.length>4*1024*1024||!Buffer.isBuffer(image)||image.length<32||image.length>1048576||typeof challenge!=='string'||!/^[a-f0-9]{32}$/.test(challenge)||![sender,recipient,subject,body,alt].every(x=>typeof x==='string'&&x.length>0))fail('owner_dispatch_review_input_hold');
 const mime=sha(raw);
 return {display:[
  'ONE MESSAGE ONLY. Review the exact recipient, plain text and reviewed visual fingerprint.',
  'No additional recipient, no automatic retry, no unattended sender.',
  'Sender: '+safePrint(sender),'Recipient: '+safePrint(recipient),'Subject: '+safePrint(subject),
  'Body: '+safePrint(body),'Visual description: '+safePrint(alt),
  'Visual fingerprint: '+sha(image),'Exact MIME fingerprint: '+mime,
  'Reservation: '+reservationId,
  'Confirm only after reviewing the actual proposed visual through the existing private recognition review.'
 ].join('\n'),expected:'SEND ONE '+reservationId+' '+mime+' '+challenge};
}
// Do not accept an approval object or send token from the agent/caller.
// The local OS principal and trusted runtime are the security boundary.
// Interactive confirmation is additional evidence, not remote identity proof.
export async function ownerDispatchReviewedVisual(input={}){
 if(!process.stdin.isTTY||!process.stdout.isTTY||typeof process.getuid!=='function')fail('owner_dispatch_interactive_terminal_required');
 verifySource(here);
 const root=path.join(os.homedir(),'.local/state/evercraft-revenue-desk/.secrets');
 const st=fs.lstatSync(root);
 if(fs.realpathSync(root)!==root||!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077))fail('owner_dispatch_private_runtime_hold');
 const client=desktopClient(readPrivateJson(path.join(root,'gmail-desktop-client.json')));
 const bindingFile=path.join(root,'gmail-readonly-binding.json');
 const binding=readPrivateJson(bindingFile);
 // Build a closed, explicit input object: do not forward caller-supplied
 // transport, approval, binding, token, clock or consent hooks.
 const {stateDir,ledger,reservationId,raw,image,sender,recipient,subject,body,alt,report,reportProof,coverageSecretFile,senderReview,opportunity}=input;
 if(!Buffer.isBuffer(raw)||!Buffer.isBuffer(image)||sender!==binding.expected_mailbox)fail('owner_dispatch_mailbox_hold');
 const pkg={stateDir,ledger,reservationId,raw:Buffer.from(raw),image:Buffer.from(image),sender,recipient,subject,body,alt,report:structuredClone(report),reportProof:structuredClone(reportProof),coverageSecretFile,senderReview:structuredClone(senderReview),opportunity:structuredClone(opportunity)};
 const gate=reviewReservedVisualPackage(pkg);
 if(gate.state!=='exact_package_reviewed_not_dispatched')return gate;
 const unchanged=()=>{if(JSON.stringify(readPrivateJson(bindingFile))!==JSON.stringify(binding))fail('owner_dispatch_resident_binding_changed')};
 await refreshBinding({client,binding,expectedMailbox:sender,requireExplicitScope:true});unchanged();
 const review=exactOwnerReview({...pkg,challenge:randomBytes(16).toString('hex')});
 const rl=createInterface({input:process.stdin,output:process.stdout,terminal:true});
 let answer;
 try{
  process.stdout.write(review.display+'\n\nTo authorize this exact message, type:\n'+review.expected+'\n');
  answer=await rl.question('Confirmation: ',{signal:AbortSignal.timeout(300000)});
 }finally{rl.close()}
 if(answer!==review.expected)fail('owner_dispatch_confirmation_denied');
 const approval={schema:'evercraft.revenue.owner-exact-dispatch.v1',reservation_id:reservationId,sender,recipient,mime_sha256:sha(pkg.raw),approved_at:new Date().toISOString(),acknowledgment:'SEND_EXACTLY_ONE_REVIEWED_MESSAGE'};
 // Existing PKCE loopback flow enforces exact metadata + send scopes,
 // online-only grant, state binding, and no persisted refresh token.
 const temporarySendToken=await consent(client,sender);
 unchanged();
 // The adapter rechecks resident grant, exact bytes, provider identity,
 // current relationship, signed coverage and quota before claiming once.
 return dispatchReservedVisualOnce({...pkg,client,binding,approval,temporarySendToken});
}
