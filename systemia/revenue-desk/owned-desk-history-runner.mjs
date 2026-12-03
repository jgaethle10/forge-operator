// Owner-only desk-bound history scan; exact existing OAuth binding, no new scope.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {verifySource,privateOutput} from './owned-draft-review-runner.mjs';
import {scoutOwnedReplies} from './owned-reply-review.mjs';
import {buildScopedPortfolio} from '../saban/revenue-swarm.mjs';
async function main(){
 const [bindingSource,out]=process.argv.slice(2);
 if(process.argv.length!==4)throw Error('gmail_desk_history_usage');
 verifySource(bindingSource);const save=privateOutput(out);
 const input=JSON.parse(execFileSync('python3',[fileURLToPath(new URL('../proof-first-sales/owned-desk-sqlite-read.py',import.meta.url)),'--history-targets'],{encoding:'utf8',timeout:15000,maxBuffer:1048576,stdio:['ignore','pipe','pipe']}));
 const rows=input.opportunities;
 if(!Array.isArray(rows)||rows.length>1000)throw Error('gmail_desk_history_input_hold');
 const m=await import(pathToFileURL(path.join(bindingSource,'owned-gmail-binding.mjs')).href);
 const root=path.join(os.homedir(),'.local/state/evercraft-revenue-desk/.secrets');
 const client=m.desktopClient(m.readPrivateJson(path.join(root,'gmail-desktop-client.json')));
 const binding=m.readPrivateJson(path.join(root,'gmail-readonly-binding.json'));
 const targets=[...new Set(rows.flatMap(x=>x.targets))].filter(x=>x!==binding.expected_mailbox).sort();
 // No silent partial selection. If the bounded target set is too large, hold.
 if(targets.length>20)throw Error('gmail_desk_history_target_capacity_hold');
 const counts={desk_rows:rows.length,rows_with_exact_address:rows.filter(x=>x.targets.some(y=>targets.includes(y))).length,rows_without_exact_address:rows.filter(x=>!x.targets.some(y=>targets.includes(y))).length,unique_targets:targets.length};
 if(!targets.length){save({schema:'evercraft.systemia.desk-history-no-targets.v1',counts,review_only:true,send_authority:false});console.log(JSON.stringify({state:'no_exact_targets',counts,send_authority:false}));return;}
 const accessToken=await m.refreshBinding({client,binding,expectedMailbox:binding.expected_mailbox});
 const read=p=>JSON.parse(fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8'));
 const portfolio=buildScopedPortfolio({catalog:read('public/.well-known/evercraft-machine-catalog.json'),registry:read('registry/catalog.json')});
 const result=await scoutOwnedReplies({accessToken,owner:binding.expected_mailbox,portfolio,painIndex:read('public/.well-known/evercraft-pain-index.json'),lane:'desk_history',targets,onPrivateReview:packet=>save({...packet,desk_target_map:rows})});
 console.log(JSON.stringify({...result,desk_counts:counts,mailbox_identity_verified:true,production_modified:false}));
}
main().catch(e=>{console.error(JSON.stringify({state:'held',reason:/^gmail_[a-z0-9_]+$/.test(e?.message||'')?e.message:'private_input_or_transport_hold',send_authority:false}));process.exitCode=1;});
