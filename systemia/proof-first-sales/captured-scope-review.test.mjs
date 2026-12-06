import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {reviewCapturedScope,retainCapturedScope} from './captured-scope-review.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const goalKey='public-demand-'+'a'.repeat(64),context='sha256:'+'a'.repeat(64);
const source='https://www.find-tender.service.gov.uk/Notice/123456-2026';
const now=new Date('2026-11-29T01:00:00Z'),deadline='2026-12-03T12:00:00Z';
const key='audit-center-website-audit-machine-v1';
const portfolio={schema:'evercraft.saban.scoped-portfolio-review.v1',review_only:true,candidates:[{source:'machine_offer',key,name:'Website audit',source_commercial_state:'sell_now'}]};
const painIndex={entries:[{kind:'machine_offer',public_id:key,pain_phrases:['technical SEO'],outputs:'Documented website audit',commercial_state:'sell_now'}]};
function fixture(text){
 const capture={schema:'evercraft.public-demand.capture.v1',state:'captured_requires_research',source_url:source,
  qualified:false,contact_authorized:false,execution_authorized:false,send_performed:false,qualification_performed:false,
  text,text_sha256:sha(text),browser_receipt_sha256:'b'.repeat(64),capture_verification:'local_browser_response_integrity_only',
  captured_at:'2026-11-29T00:40:00Z'};
 const raw=Buffer.from(JSON.stringify({capture,assignment_ref:context,attempt_key:'fixture-attempt'}));
 const goal={schema:'evercraft.goal.state.v1',goal_key:goalKey,mission_key:'kaidance-public-demand-research',context_refs:[context],
  tasks:[{work_key:'capture-original-public-source',status:'complete',attempt_key:'fixture-attempt',receipt_refs:['sha256:'+sha(raw)]}]};
 return {raw,goal,goalKey,source,deadline,portfolio,painIndex,now};
}
test('original scope phrase creates evidence-bound hypothesis only',()=>{
 const r=reviewCapturedScope(fixture('Scope of work\nThe contractor shall provide a technical SEO audit.\nAcceptance by written review.'));
 assert.equal(r.hypotheses.length,1);assert.equal(r.hypotheses[0].key,key);
 assert.equal(r.hypotheses[0].evidence_ref,r.capture_ref);
 assert.equal(r.contact_authorized,false);assert.equal(r.original_deadline_verified,false);
});
test('navigation only, distant terms and tampered goal receipt do not qualify a scope',()=>{
 assert.equal(reviewCapturedScope(fixture('Technical SEO\nHome\nAbout\nHelp')).hypotheses.length,0);
 assert.equal(reviewCapturedScope(fixture('Technical SEO\nHome\nAbout\nHelp\nMore\nScope of work\nGeneral construction')).hypotheses.length,0);
 const x=fixture('Scope of work\nTechnical SEO audit');
 assert.throws(()=>reviewCapturedScope({...x,raw:Buffer.concat([x.raw,Buffer.from(' ')])}));
 assert.throws(()=>reviewCapturedScope({...x,source:'https://other.example/notice'}));
 assert.throws(()=>reviewCapturedScope({...x,now:new Date('2026-12-01T00:00:00Z')}));
});

test('scope evidence receipt is private and immutable across repeated observations',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ec-scope-'));
 try{
  const r=reviewCapturedScope(fixture('Scope of work\nTechnical SEO audit'));
  const a=retainCapturedScope({directory:dir,review:r});
  const b=retainCapturedScope({directory:dir,review:{...r,observed_at:'2026-11-29T01:01:00Z'}});
  assert.equal(a.created,true);assert.equal(b.created,false);
  assert.equal(a.receipt_ref,b.receipt_ref);
  const files=fs.readdirSync(path.join(dir,'scope-reviews'));
  assert.equal(files.length,1);
  assert.equal(fs.statSync(path.join(dir,'scope-reviews',files[0])).mode&0o777,0o600);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});

test('flattened owned-browser text is searched around later scope cues; unknown deadline explicitly review-only',()=>{
 const x=fixture('Navigation '.repeat(300)+' Scope of work: contractor shall provide technical SEO audit.');
 const r=reviewCapturedScope({...x,deadline:null,deadlineReviewRequired:true});
 assert.equal(r.hypotheses.length,1);assert.equal(r.deadline_review_required,true);assert.equal(r.original_deadline_verified,false);
 assert.throws(()=>reviewCapturedScope({...x,deadline:null}));
});
