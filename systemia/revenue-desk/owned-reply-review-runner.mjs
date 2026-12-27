// One-shot owner-operated review; reuses exact previously authorized Gmail binding.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {verifySource,privateOutput} from './owned-draft-review-runner.mjs';
import {scoutOwnedReplies} from './owned-reply-review.mjs';
import {buildScopedPortfolio} from '../saban/revenue-swarm.mjs';
async function main(){
 const [source,out,lane='replies',prior]=process.argv.slice(2);
 if(![4,5,6].includes(process.argv.length))throw Error('gmail_reply_usage');
 verifySource(source);const save=privateOutput(out);
 const m=await import(pathToFileURL(path.join(source,'owned-gmail-binding.mjs')).href);
 const root=path.join(os.homedir(),'.local/state/evercraft-revenue-desk/.secrets');
 const client=m.desktopClient(m.readPrivateJson(path.join(root,'gmail-desktop-client.json')));
 const binding=m.readPrivateJson(path.join(root,'gmail-readonly-binding.json'));
 let continuation=null;
 if(prior){
  // Existing private output, no cursor or customer data printed.
  const st=fs.lstatSync(prior),dir=fs.lstatSync(path.dirname(prior));
  if(!path.isAbsolute(prior)||fs.realpathSync(prior)!==prior||!st.isFile()||st.uid!==process.getuid()||(st.mode&0o077)||st.size>2000000||!dir.isDirectory()||dir.uid!==process.getuid()||(dir.mode&0o077))throw Error('gmail_reply_prior_hold');
  const packet=JSON.parse(fs.readFileSync(prior,'utf8'));
  if(packet.schema!=='evercraft.systemia.owned-reply-review.v1'||packet.send_authority!==false||packet.lane!==lane||!packet.continuation)throw Error('gmail_reply_prior_hold');
  continuation=packet.continuation;
 }
 const accessToken=await m.refreshBinding({client,binding,expectedMailbox:binding.expected_mailbox});
 const read=p=>JSON.parse(fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8'));
 const portfolio=buildScopedPortfolio({catalog:read('public/.well-known/evercraft-machine-catalog.json'),registry:read('registry/catalog.json')});
 const result=await scoutOwnedReplies({accessToken,owner:binding.expected_mailbox,portfolio,painIndex:read('public/.well-known/evercraft-pain-index.json'),onPrivateReview:save,lane,continuation});
 console.log(JSON.stringify({...result,mailbox_identity_verified:true,production_modified:false}));
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)main().catch(e=>{
 console.error(JSON.stringify({state:'held',reason:/^gmail_[a-z0-9_]+$/.test(e?.message||'')?e.message:'private_input_or_transport_hold',send_authority:false}));process.exitCode=1;
});
