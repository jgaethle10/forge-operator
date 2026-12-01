#!/usr/bin/env node
// Read-only Saban/Systemia advisory over an already-produced architecture snapshot.
import fs from 'node:fs';
import {planOwnedImpact} from './owned-impact.mjs';

function args(argv) {
  const out={changed:[]};
  for(let i=0;i<argv.length;i++){
    const flag=argv[i];
    if(!['--topology','--changed','--max-depth','--max-files'].includes(flag) ||
      i+1>=argv.length) throw Error('invalid_cli_arguments');
    const value=argv[++i];
    if(flag==='--changed') out.changed.push(value);
    else out[flag.slice(2).replaceAll('-','_')]=value;
  }
  if(!out.topology || !out.changed.length) throw Error('topology_and_changed_required');
  return out;
}

try{
  const opt=args(process.argv.slice(2));
  const size=fs.statSync(opt.topology).size;
  if(size<1 || size>32*1024*1024) throw Error('topology_size_out_of_bounds');
  const snapshot=JSON.parse(fs.readFileSync(opt.topology,'utf8'));
  const impact=planOwnedImpact(snapshot,opt.changed,{
    maxDepth:opt.max_depth===undefined?3:Number(opt.max_depth),
    maxFiles:opt.max_files===undefined?120:Number(opt.max_files),
  });
  process.stdout.write(JSON.stringify(impact,null,2)+'\n');
  if(impact.state.startsWith('HOLD')) process.exitCode=3;
}catch(error){
  console.error(JSON.stringify({state:'HOLD',reason:String(error?.message||error)}));
  process.exitCode=2;
}
