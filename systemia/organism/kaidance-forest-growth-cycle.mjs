// FOREST-005 private sub-lane. Reuse the existing company tick and historical
// county receipts; never start a second scheduler or infer a fresh empty archive.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {expandForestOnce} from '../../research/forest-restoration/forest-005-growth-worker.mjs';
const sourceRoot=path.resolve(fileURLToPath(new URL('../../',import.meta.url)));
const HISTORY=Object.freeze({
 '53001':'3cb9e6f89a462304e20cbb38309c3f11f9a37738f5e2abc8c761a2a7f68f9be1',
 '53003':'78f528941f77ec0b0f4e30172f1a03dcbadff388a692399ddb748d4b2064cfc8'
});
const sha=b=>createHash('sha256').update(b).digest('hex');
function privateDir(p){
 const st=fs.lstatSync(p);
 if(!st.isDirectory()||st.isSymbolicLink()||st.uid!==process.getuid()||(st.mode&0o077)||fs.realpathSync(p)!==p)throw Error('private_directory_hold');
}
function read(p,limit){
 const fd=fs.openSync(p,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{const s=fs.fstatSync(fd);if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077)||s.size>limit)throw Error('private_file_hold');
 const b=fs.readFileSync(fd);if(b.length!==s.size)throw Error('changed_file_hold');return b;}finally{fs.closeSync(fd)}
}
export function validateForestHistory(root,expected=HISTORY){
 privateDir(root);
 for(const [area,receiptHash] of Object.entries(expected)){
  const dir=path.join(root,area);privateDir(dir);
  const bytes=read(path.join(dir,'receipt.json'),65536),r=JSON.parse(bytes);
  if(sha(bytes)!==receiptHash||r.schema!=='evercraft.forest-005.county-receipt.v1'||r.area!==area||r.year!==2025||r.publication_authorized!==false)throw Error('history_receipt_hold');
  const raw=read(path.join(dir,'source.csv'),32*1024*1024),parsed=read(path.join(dir,'baseline.json'),1024*1024),p=JSON.parse(parsed);
  if(sha(raw)!==r.raw_sha256||sha(parsed)!==r.baseline_sha256||p.source_file_sha256!==r.raw_sha256||p.result?.area_fips!==area||p.result?.year!==2025)throw Error('history_digest_hold');
 }
 return Object.keys(expected).length;
}
function outputRoot(companyOutDir,forestOutDir){
 if(typeof companyOutDir!=='string'||typeof forestOutDir!=='string'||!path.isAbsolute(companyOutDir)||!path.isAbsolute(forestOutDir))throw Error('absolute_paths_required');
 const company=path.resolve(companyOutDir),root=path.resolve(forestOutDir);
 if(path.basename(company)!=='kaidance-company-heartbeat'||path.basename(root)!=='kaidance-forest-growth'||path.dirname(root)!==path.dirname(company)||root===sourceRoot||root.startsWith(sourceRoot+path.sep))throw Error('private_sibling_required');
 privateDir(path.dirname(company));privateDir(company);privateDir(root);
 return root;
}
function persist(root,report){
 const file=path.join(root,'latest.json'),tmp=path.join(root,'.latest-'+randomBytes(12).toString('hex'));
 try{fs.writeFileSync(tmp,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});fs.renameSync(tmp,file)}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
}
export async function runForestCompanyPulse({
 enabled=false,githubActions=false,companyDuplicate=false,companyTick,companyOutDir,forestOutDir,now=new Date(),expand=expandForestOnce
}={}){
 const hold=status=>({status,new_counties:0,publication_authorized:false});
 if(!enabled)return hold('not_admitted');
 if(githubActions)return hold('owned_runtime_not_verified_in_ci');
 if(companyDuplicate)return hold('company_heartbeat_duplicate');
 const at=+new Date(now);
 if(!Number.isSafeInteger(at)||!Number.isSafeInteger(companyTick)||companyTick!==Math.floor(at/300000))return hold('unverified_company_tick');
 let root;
 try{root=outputRoot(companyOutDir,forestOutDir)}catch{return hold('private_output_not_admitted')}
 try{validateForestHistory(root)}catch{return hold('existing_research_history_handoff_required')}
 try{
  const growth=await expand({root,now:at});
  if(growth.schema!=='evercraft.forest-005.growth-step.v1'||growth.observed_at!==new Date(at).toISOString()||growth.publication_authorized!==false||!['expanded','duplicate_tick','coverage_complete','retry_wait','source_or_validation_hold'].includes(growth.state)||!Number.isSafeInteger(growth.verified_counties)||growth.verified_counties<2||growth.verified_counties>11||growth.target_counties!==11||growth.new_counties!==(growth.state==='expanded'?1:0))return hold('growth_receipt_hold');
  const report={schema:'evercraft.forest.company-sub-lane.v1',company_tick:companyTick,observed_at:growth.observed_at,status:growth.state,verified_counties:growth.verified_counties,target_counties:11,new_counties:growth.new_counties,prior_canary_receipts_verified:2,publication_authorized:false};
  const receipt_hash=sha(JSON.stringify(report));persist(root,{...report,receipt_hash});return {...report,receipt_hash};
 }catch{return hold('forest_sub_lane_hold')}
}
