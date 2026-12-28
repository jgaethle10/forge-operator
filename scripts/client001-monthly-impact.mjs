#!/usr/bin/env node
// Read-only owner-light monthly outcome statement. No contact or finance access.
import fs from 'node:fs';
import path from 'node:path';
import {readMeasurementRows,renderMonthlyImpact}
 from '../systemia/clients/client001/measurement-runtime.mjs';
import {normalizeGrowthRow} from '../systemia/clients/client001/growth-ledger.mjs';

function readPrivateAggregates(file){
 if(!file)return [];
 if(!path.isAbsolute(file))throw Error('aggregate_file_absolute_path_required');
 const st=fs.lstatSync(file);
 if(!st.isFile()||st.isSymbolicLink()||st.size>256000||
    (st.mode&0o077)!==0)throw Error('private_aggregate_file_not_secure');
 const rows=JSON.parse(fs.readFileSync(file,'utf8'));
 if(!Array.isArray(rows)||rows.length>500)throw Error('invalid_aggregate_rows');
 return rows.map(normalizeGrowthRow);
}
function parseOptions(argv){
 const args={};
 for(let i=0;i<argv.length;i+=2){
  const key=argv[i];
  if(!['--month','--state-dir','--owner-aggregates','--distribution-aggregates'].includes(key)||
     !argv[i+1]||args[key]!==undefined)throw Error('invalid_report_options');
  args[key]=argv[i+1];
 }
 if(!args['--month']||!args['--state-dir']||!path.isAbsolute(args['--state-dir']))
  throw Error('required_month_and_absolute_private_state_dir');
 return args;
}
try{
 const args=parseOptions(process.argv.slice(2));
 const month=args['--month'];
 const webRows=readMeasurementRows({stateDir:args['--state-dir'],month});
 const ownerRows=readPrivateAggregates(args['--owner-aggregates']);
 const distributionRows=readPrivateAggregates(args['--distribution-aggregates']);
 const report=renderMonthlyImpact({month,webRows,ownerRows,distributionRows});
 process.stdout.write(report);
}catch(e){
 // Do not print arbitrary path names, sensitive JSON, or raw filesystem errors.
 const known=[
  'invalid_report_options','required_month_and_absolute_private_state_dir',
  'aggregate_file_absolute_path_required','private_aggregate_file_not_secure',
  'invalid_aggregate_rows','invalid_month','private_state_dir_required',
  'private_state_directory_not_secure','invalid_private_aggregate',
  'unsafe_private_counter','unsafe_private_aggregate'
 ];
 process.stderr.write('CLIENT001_REPORT_HOLD='+(
  known.includes(e.message)?e.message:'aggregate_validation_failed')+'\n');
 process.exitCode=1;
}
