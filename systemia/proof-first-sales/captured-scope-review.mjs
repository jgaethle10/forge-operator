// Read original-notice text from the existing durable goal, not search snippets.
// The text is untrusted data. Output is a private scope hypothesis, not buyer,
// deadline, eligibility, contact, or execution verification.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {deriveDemandScopeHypotheses} from './demand-portfolio-review.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const authority=['qualified','contact_authorized','execution_authorized','send_performed'];
function read(root,dir,file){
 const base=path.join(root,dir);
 for(const p of [root,base]){
  const st=fs.lstatSync(p);
  if(fs.realpathSync(p)!==p||!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077))throw Error('unsafe_research_directory');
 }
 const fd=fs.openSync(path.join(base,file),fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{const s=fs.fstatSync(fd);
  if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077)||s.nlink!==1||s.size>2000000)throw Error('unsafe_research_artifact');
  return fs.readFileSync(fd);
 }finally{fs.closeSync(fd);}
}
const cue=/\b(?:scope of (?:work|services)|statement of work|deliverables?|requirements?|services required|seeking proposals|invites proposals|request for proposals|contractor shall|supplier shall|services include|invites (?:bids|proposals)|work includes|services to be provided|your responsibilities|the assignment)\b/i;
const norm=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export function reviewCapturedScope({raw,goal,goalKey,source,deadline,deadlineReviewRequired=false,portfolio,painIndex,now=new Date()}={}){
 if(!Buffer.isBuffer(raw)||raw.length>2000000||!/^public-demand-[a-f0-9]{64}$/.test(goalKey||'')||
    !Number.isFinite(+now)||!(deadline===null&&deadlineReviewRequired===true)&&(!Number.isFinite(Date.parse(deadline))||Date.parse(deadline)<=+now))throw Error('invalid_capture_input');
 const record=JSON.parse(raw),capture=record.capture,task=goal?.tasks?.[0],digest='sha256:'+sha(raw),context='sha256:'+goalKey.slice('public-demand-'.length);
 if(goal?.schema!=='evercraft.goal.state.v1'||goal.goal_key!==goalKey||goal.mission_key!=='kaidance-public-demand-research'||
    goal.tasks?.length!==1||task?.work_key!=='capture-original-public-source'||task.status!=='complete'||
    !goal.context_refs?.includes(context)||record.assignment_ref!==context||record.attempt_key!==task.attempt_key||
    !task.receipt_refs?.includes(digest)||capture?.schema!=='evercraft.public-demand.capture.v1'||
    capture.state!=='captured_requires_research'||capture.source_url!==source||
    authority.some(k=>capture[k]!==false)||capture.qualification_performed!==false||
    typeof capture.text!=='string'||capture.text.length>40000||sha(capture.text)!==capture.text_sha256||
    !/^[a-f0-9]{64}$/.test(capture.browser_receipt_sha256||'')||
    capture.capture_verification!=='local_browser_response_integrity_only')throw Error('capture_lineage_held');
 const at=Date.parse(capture.captured_at);
 if(!Number.isFinite(at)||at>+now||+now-at>24*3600000)throw Error('capture_not_current');
 const ref=digest;
 // Match within nearby scope-bearing lines, never concatenate unrelated page
 // navigation and boilerplate into a synthetic buyer requirement.
 const lines=capture.text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 const windows=[];
 for(let i=0;i<lines.length&&windows.length<24;i++){
  if(!cue.test(lines[i]))continue;
  if(lines[i].length>2000){
   // Owned browser flattens whitespace: capture bounded local windows around
   // scope cues throughout the page, not just the first navigation block.
   const re=new RegExp(cue.source,'gi');
   for(const m of lines[i].matchAll(re)){
    if(windows.length>=24)break;
    const excerpt=lines[i].slice(Math.max(0,m.index-100),m.index+850);
    if(excerpt.length>=12&&!windows.includes(excerpt))windows.push(excerpt);
   }
  }else{
   const excerpt=lines.slice(Math.max(0,i-1),i+4).join('\n').slice(0,2000);
   if(excerpt.length>=12&&!windows.includes(excerpt))windows.push(excerpt);
  }
 }
 const candidates=new Map();
 for(const excerpt of windows){
  const hypotheses=deriveDemandScopeHypotheses({source_kind:'public_hiring',observed_at:new Date(at).toISOString(),
   deadline_at:deadline,demand_evidence_ref:ref,evidence_refs:[ref],demand_text:excerpt},{portfolio,painIndex,now});
  for(const h of hypotheses){
   // Only retain a contiguous phrase present in the same scope-bearing window.
   if(h.match_score<100||!(' '+norm(excerpt)+' ').includes(' '+norm(h.matched_phrase)+' '))continue;
   const key=h.source+':'+h.key,old=candidates.get(key);
   if(!old||old.match_score<h.match_score)candidates.set(key,{...h,excerpt,excerpt_sha256:sha(excerpt)});
  }
 }
 return {schema:'evercraft.systemia.captured-scope-review.v1',capture_ref:ref,source_url:source,
  observed_at:now.toISOString(),captured_at:capture.captured_at,deadline_at:deadline,...(deadlineReviewRequired?{deadline_review_required:true}:{}),goal_key:goalKey,scope_windows:windows.length,
  hypotheses:[...candidates.values()].sort((a,b)=>b.match_score-a.match_score||a.key.localeCompare(b.key)).slice(0,3),
  coverage_complete:false,original_deadline_verified:false,buyer_verified:false,qualified:false,
  contact_authorized:false,execution_authorized:false,send_performed:false,payment_verified:false};
}
export function readCapturedScope({directory,row,portfolio,painIndex,now=new Date()}={}){
 if(!path.isAbsolute(directory)||path.resolve(directory)!==directory||
    !/^public-demand-[a-f0-9]{64}$/.test(row?.goal_key||''))throw Error('invalid_research_binding');
 const id=row.goal_key.slice('public-demand-'.length);
 if(row.artifact!==path.join(directory,'captures',id+'.json'))throw Error('artifact_path_mismatch');
 const raw=read(directory,'captures',id+'.json');
 const goal=JSON.parse(read(directory,'goals',row.goal_key+'.json'));
 return reviewCapturedScope({raw,goal,goalKey:row.goal_key,source:row.source_url,deadline:row.deadline,deadlineReviewRequired:row.deadline_review_required===true,portfolio,painIndex,now});
}

 // Preserve the exact evidence-bound handoff under the existing research root.
 // Repeated evaluation of identical captured evidence creates no new receipt.
export function retainCapturedScope({directory,review}={}){
 if(!path.isAbsolute(directory)||path.resolve(directory)!==directory||fs.realpathSync(directory)!==directory||
    review?.schema!=='evercraft.systemia.captured-scope-review.v1'||review.contact_authorized!==false||review.execution_authorized!==false||review.qualified!==false)throw Error('invalid_scope_receipt');
 const rootStat=fs.lstatSync(directory);
 if(!rootStat.isDirectory()||rootStat.uid!==process.getuid()||(rootStat.mode&0o077))throw Error('unsafe_scope_root');
 const dir=path.join(directory,'scope-reviews');
 try{fs.mkdirSync(dir,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
 const st=fs.lstatSync(dir);
 if(fs.realpathSync(dir)!==dir||!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077))throw Error('unsafe_scope_directory');
 const {observed_at,...stable}=review;
 const body=Buffer.from(JSON.stringify(stable)+'\n'),key=sha(body),file=path.join(dir,key+'.json'),tmp=path.join(dir,'.'+randomUUID()+'.tmp');
 const fd=fs.openSync(tmp,'wx',0o600);
 try{fs.writeFileSync(fd,body);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
 let created=false;
 try{
  try{fs.linkSync(tmp,file);created=true;}catch(e){if(e.code!=='EEXIST'||!read(directory,'scope-reviews',key+'.json').equals(body))throw e;}
  const d=fs.openSync(dir,'r');try{fs.fsyncSync(d);}finally{fs.closeSync(d);}
 }finally{fs.unlinkSync(tmp);}
 return {receipt_ref:'sha256:'+key,created};
}
