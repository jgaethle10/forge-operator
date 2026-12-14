import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { balancedPlan, summarizeTrials } from './codec-trial.mjs';
import { privateInputIdentity } from './bounded-private-runner.mjs';

const runner=fileURLToPath(new URL('./bounded-private-runner.mjs',import.meta.url));
const fail=code=>{throw Error(code);};

function digest(file){
  const s=privateInputIdentity(file);
  const fd=fs.openSync(s.path,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  try{
    const stat=fs.fstatSync(fd);
    if(!stat.isFile()||stat.dev!==s.identity.dev||stat.ino!==s.identity.ino||stat.size!==s.identity.size)fail('source_identity_changed');
    const bytes=fs.readFileSync(fd);
    if(bytes.length!==stat.size)fail('source_size_changed');
    return createHash('sha256').update(bytes).digest('hex');
  }finally{fs.closeSync(fd);}
}
function main(){
  const args=process.argv.slice(2);
  if(args.length!==6||args[0]!=='--private-input'||args[2]!=='--sha256'||args[4]!=='--receipt-dir')fail('usage');
  const [input,pin,dir]=[args[1],args[3],path.resolve(args[5])];
  if(!/^[a-f0-9]{64}$/.test(pin)||digest(input)!==pin)fail('input_pin');
  // New directory only. No overwritten evidence or reruns hidden in the plan.
  fs.mkdirSync(dir,{mode:0o700});
  const trials=[];
  for(const entry of balancedPlan()){
    if(digest(input)!==pin)fail('input_pin_changed');
    const file=path.join(dir,'round-'+entry.round+'-position-'+entry.position+'-'+entry.codec+'.json');
    const child=spawnSync(process.execPath,[runner,'--private-input',input,'--codec',entry.codec,'--receipt',file],
      {stdio:['ignore','pipe','ignore'],encoding:'utf8',maxBuffer:1024*1024});
    if(child.error||child.status!==0)fail('trial_execution_failed');
    const stat=fs.lstatSync(file);
    if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o077)!==0||stat.size>1024*1024)fail('invalid_receipt');
    const receipt=JSON.parse(fs.readFileSync(file,'utf8'));
    if(receipt.status!=='verified'||receipt.benchmark?.codec!==entry.codec||digest(input)!==pin)fail('trial_receipt_or_input_invalid');
    trials.push({...entry,receipt});
    process.stdout.write('TRIAL '+trials.length+'/18 '+entry.codec+' PASS\n');
  }
  const summary=summarizeTrials(trials);
  fs.writeFileSync(path.join(dir,'summary.json'),JSON.stringify(summary,null,2)+'\n',{flag:'wx',mode:0o600});
  console.log(JSON.stringify(summary,null,2));
}
try{main();}catch{
  console.error('Balanced comparison stopped. Retain existing aggregate receipts; no private payload emitted.');
  process.exitCode=1;
}
