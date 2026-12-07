// Existing Kaidance clock consumes the existing private discovery checkpoint.
// No scheduler, network call, CRM write, sender, or payment side effect.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {buildScopedPortfolio} from '../saban/revenue-swarm.mjs';
import {reviewCheckpoint} from './checkpoint-portfolio-review.mjs';

const hash=s=>createHash('sha256').update(s).digest('hex');
export function readPrivateCheckpoint(directory){
 if(!path.isAbsolute(directory)||path.resolve(directory)!==directory||fs.realpathSync(directory)!==directory)throw Error('unsafe_directory');
 const st=fs.lstatSync(directory);
 if(!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077))throw Error('unsafe_directory');
 const file=path.join(directory,'checkpoint.json');
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const s=fs.fstatSync(fd);
  if(!s.isFile()||s.nlink!==1||s.uid!==process.getuid()||(s.mode&0o077)||s.size>16000000)throw Error('unsafe_file');
  return JSON.parse(fs.readFileSync(fd,'utf8'));
 }finally{fs.closeSync(fd)}
}
const blank=(state)=>({summary:{state,records_seen:0,matched:0,queued:0,coverage_complete:false,send_authority:false,payment_verified:false},candidates:[]});
export function projectRevenuePulse({checkpoint,portfolio,painIndex,now=new Date()}={}){
 const report=reviewCheckpoint(checkpoint,{portfolio,painIndex,now});
 const research=report.rows.filter(r=>r.contact_authorized===false&&r.deadline_evidence?.original_deadline_verified===false);
 // FindMyPart stays first when a real source has a matching capability.
 const first=r=>r.parts_source_clue===true||r.hypotheses.some(h=>h.key.startsWith('findmypart-'))?0:1;
 research.sort((a,b)=>first(a)-first(b)||Number(!a.hypotheses.length)-Number(!b.hypotheses.length)||Date.parse(a.deadline_at)-Date.parse(b.deadline_at)||a.prospect_key.localeCompare(b.prospect_key));
 const candidates=research.slice(0,12).map(r=>({
  work_key:'commercial-demand:'+hash(r.prospect_key).slice(0,24),
  lane_key:'revenue',priority:2,action:r.hypotheses.length?'verify_original_demand_and_prepare_scoped_offer':'capture_original_notice_and_extract_scope',
  evidence_ref:r.source_ref,deadline:r.deadline_at,
  deadline_basis:r.deadline_evidence.basis,original_deadline_verified:false,
  offer_keys:r.hypotheses.map(h=>h.key),findmypart_priority:first(r)===0,parts_source_clue:r.parts_source_clue===true,
  authority:'systemia_operator_review_required',execution_authorized:false,
  outreach_authorized:false,application_authorized:false,payment_verified:false
 }));
 return {summary:{state:'checkpoint_reconciled',source_observed_at:checkpoint.last_cycle_at,
  ...report.counts,queued:candidates.length,queued_parts_clues:candidates.filter(x=>x.parts_source_clue).length,queued_findmypart_priority:candidates.filter(x=>x.findmypart_priority).length,hold_reasons:report.hold_reasons,
  coverage_complete:false,send_authority:false,payment_verified:false},candidates};
}
export function runRevenuePulse({enabled=false,directory='',root,now=new Date()}={}){
 if(!enabled)return blank('not_admitted');
 if(!directory)return blank('checkpoint_unconfigured');
 try{
  const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
  const portfolio=buildScopedPortfolio({catalog:read('public/.well-known/evercraft-machine-catalog.json'),registry:read('registry/catalog.json')});
  return projectRevenuePulse({checkpoint:readPrivateCheckpoint(directory),portfolio,painIndex:read('public/.well-known/evercraft-pain-index.json'),now});
 }catch{return blank('checkpoint_or_portfolio_held')}
}
