// Weekly review handoff inside the existing company heartbeat. No scheduler,
// network request, collection, delivery, outreach, purchase or execution grant.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

const zone='America/Los_Angeles';
const first='2026-12-07';
const format=new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'});
const ymd=d=>d.toISOString().slice(0,10);
const addDays=(d,n)=>new Date(d.getTime()+n*86400000);
export function weeklyWindow(now=new Date()){
 const parts=Object.fromEntries(format.formatToParts(now).map(p=>[p.type,p.value]));
 const date=new Date(Date.UTC(+parts.year,+parts.month-1,+parts.day));
 const monday=addDays(date,-((date.getUTCDay()+6)%7));
 const thisWeek=ymd(monday);
 const due=date.getUTCDay()!==1||+parts.hour>=8;
 // Sunday belongs to the preceding Monday's window; retain last due until next due.
 const lastDue=due?monday:addDays(monday,-7);
 const lastKey=ymd(lastDue)>=first?ymd(lastDue):null;
 const next=ymd(addDays(lastDue,7));
 return {week_due:lastKey,next_due_local:(next<first?first:next)+'T08:00:00',timezone:zone};
}
function safeRead(root,name,max){
 const file=path.join(root,name);
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const stat=fs.fstatSync(fd);
  if(!stat.isFile()||(stat.mode&0o077)!==0||stat.size>max)throw Error('unsafe_file');
  const bytes=Buffer.alloc(stat.size+1);
  let n=0;
  while(n<bytes.length){const got=fs.readSync(fd,bytes,n,bytes.length-n,null);if(!got)break;n+=got;}
  if(n!==stat.size)throw Error('file_changed');
  return bytes.subarray(0,n);
 }finally{fs.closeSync(fd)}
}
export function inspectFindMyPartWeekly({now=new Date(),directory=process.env.SYSTEMIA_FINDMYPART_WEEKLY_REVIEW_DIR||''}={}){
 const window=weeklyWindow(now);
 const base={schema:'evercraft.kaidance.findmypart-weekly-review.v1',...window,
  delivery_verified:false,execution_authorized:false,network_authorized:false,
  outreach_authorized:false,purchase_authorized:false,publication_authorized:false};
 if(!directory)return {...base,status:'held_no_private_receipt_binding'};
 try{
  if(!path.isAbsolute(directory))throw Error('absolute_path_required');
  const root=path.resolve(directory),st=fs.lstatSync(root);
  if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077)!==0||fs.realpathSync(root)!==root)throw Error('unsafe_directory');
  if(!window.week_due)return {...base,status:'awaiting_first_due'};
  const key=window.week_due;
  const receipt=JSON.parse(safeRead(root,key+'.receipt.json',16384).toString('utf8'));
  if(receipt.schema!=='evercraft.findmypart.weekly-intelligence.receipt.v1'||receipt.week!==key||
     typeof receipt.brief_sha256!=='string'||!/^[a-f0-9]{64}$/.test(receipt.brief_sha256)||
     !Number.isFinite(Date.parse(receipt.generated_at))||
     Date.parse(receipt.generated_at)>now.getTime()||
     receipt.generated_at.slice(0,10)<key)throw Error('invalid_receipt');
  const brief=safeRead(root,key+'.brief.json',1024*1024);
  if(createHash('sha256').update(brief).digest('hex')!==receipt.brief_sha256)throw Error('digest_mismatch');
  const data=JSON.parse(brief.toString('utf8'));
  if(data.schema!=='evercraft.findmypart.weekly-intelligence.brief.v1'||data.week!==key||
     !Array.isArray(data.sources)||!Array.isArray(data.opportunities)||
     data.sources.some(s=>!s||typeof s.url!=='string'||!s.url.startsWith('https://')||!s.retrieved_at||!s.evidence)||
     data.opportunities.some(o=>!o||!Array.isArray(o.source_urls)||!o.source_urls.length||o.source_urls.some(u=>!data.sources.some(s=>s.url===u))))throw Error('invalid_brief');
  // A matching local artifact is not evidence of actual owner delivery or source truth.
  return {...base,status:'local_brief_digest_matched_delivery_unverified',source_count:data.sources.length,opportunity_count:data.opportunities.length};
 }catch(e){return {...base,status:e?.code==='ENOENT'&&window.week_due?'due_receipt_missing':'held_receipt_unavailable_or_invalid'};}
}
export function findMyPartWeeklyReviewCandidates(report){
 if(report?.schema!=='evercraft.kaidance.findmypart-weekly-review.v1')throw Error('weekly_provenance_required');
 if(report.status==='awaiting_first_due')return [];
 const action=report.status==='local_brief_digest_matched_delivery_unverified'?'verify_weekly_sources_and_owner_delivery':
  report.status==='held_no_private_receipt_binding'?'bind_existing_private_weekly_intelligence_receipt_directory':
  report.status==='due_receipt_missing'?'review_due_obsolete_parts_intelligence_collection_and_delivery':
  'investigate_missing_or_invalid_weekly_intelligence_evidence';
 return [{work_key:'findmypart:weekly-intelligence:'+(report.week_due||'setup'),lane_key:'findmypart-p0',
  priority:0,action,authority:'systemia_operator_review_required',evidence_class:report.status,
  execution_authorized:false,dispatch_authorized:false,network_authorized:false,outreach_authorized:false,
  purchase_authorized:false,publication_authorized:false,delivery_verified:false}];
}
