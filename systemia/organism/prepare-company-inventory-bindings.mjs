#!/usr/bin/env node
// One-shot owner review helper, not a service. No activation or dispatch.
import {fileURLToPath} from 'node:url';
import {stageCompanyInventoryBindings} from './goal-continuation-inventory.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
const args=process.argv.slice(2);
try{
 const flags=['--authority-root','--original-directory','--locators'];
 if(args.length!==6||flags.some(f=>args.filter(x=>x===f).length!==1))
  throw Error('expected three explicit options');
 const get=f=>{const x=args[args.indexOf(f)+1];if(!x||x.startsWith('--'))throw Error('missing argument');return x;};
 const result=await stageCompanyInventoryBindings({authorityRoot:get(flags[0]),originalDirectory:get(flags[1]),
  locatorRelativePath:get(flags[2]),repositoryRoot:root});
 console.log(JSON.stringify(result));
}catch{console.error(JSON.stringify({status:'binding_candidate_held',execution_authorized:false}));process.exitCode=1;}
