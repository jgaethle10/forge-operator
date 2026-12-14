import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {privateInputIdentity} from './bounded-private-runner.mjs';
import {SHARDS,summarizePlacement} from './placement-study-summary.mjs';
const runner=fileURLToPath(new URL('./bounded-private-runner.mjs',import.meta.url));
const fail=()=>{throw Error('placement_study_rejected');};
function digest(file){
  const s=privateInputIdentity(file),fd=fs.openSync(s.path,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  try{
    const stat=fs.fstatSync(fd);
    if(!stat.isFile()||stat.dev!==s.identity.dev||stat.ino!==s.identity.ino||stat.size!==s.identity.size)fail();
    const data=fs.readFileSync(fd);
    if(data.length!==stat.size)fail();
    return createHash('sha256').update(data).digest('hex');
  }finally{fs.closeSync(fd);}
}
function main(){
  const a=process.argv.slice(2);
  if(a.length!==6||a[0]!=='--private-input'||a[2]!=='--sha256'||a[4]!=='--receipt-dir')fail();
  const input=a[1],pin=a[3],dir=path.resolve(a[5]);
  if(!/^[a-f0-9]{64}$/.test(pin)||digest(input)!==pin)fail();
  fs.mkdirSync(dir,{mode:0o700}); // fresh evidence only
  const receipts=[];
  for(const shard of SHARDS){
    if(digest(input)!==pin)fail();
    const file=path.join(dir,shard+'.json');
    const child=spawnSync(process.execPath,[runner,'--private-input',input,'--placement-study',shard,'--receipt',file],
      {stdio:['ignore','pipe','ignore'],encoding:'utf8',maxBuffer:1024*1024});
    if(child.error||child.status!==0)fail();
    const s=fs.lstatSync(file);
    if(!s.isFile()||s.isSymbolicLink()||(s.mode&0o077)!==0||s.size>1024*1024)fail();
    const receipt=JSON.parse(fs.readFileSync(file,'utf8'));
    if(receipt.status!=='verified'||receipt.benchmark?.label!=='private-placement-'+shard||digest(input)!==pin)fail();
    receipts.push(receipt);
    console.log('SHARD '+receipts.length+'/'+SHARDS.length+' '+shard+' PASS');
  }
  const summary=summarizePlacement(receipts);
  fs.writeFileSync(path.join(dir,'summary.json'),JSON.stringify(summary,null,2)+'\n',{flag:'wx',mode:0o600});
  console.log(JSON.stringify(summary,null,2));
}
try{main();}catch{console.error('Placement study stopped; preserve existing shard receipts. No private payload emitted.');process.exitCode=1;}
