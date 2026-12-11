// Kaidance/Systemia deterministic Radio code candidate, NEVER an arbitrary code writer.
// Only verified, exact-head files from the pinned Radio source reviewer qualify.
// Generate private candidate hashes, not GitHub writes or executable model output.
import {createHash} from 'node:crypto';
export const RADIO_VOTE_REPAIR_ID='world-radio-untrusted-vote-metadata-v1';
const SOURCE='public/worlds/world-radio-core.mjs';
const TEST='tests/world-radio.test.mjs';
const ANCHOR='votes:Number(raw.votes)||0';
const FIXED='votes:finiteVoteCount(raw.votes)';
const INSERT_ANCHOR='export function normalizeRadioStations(rows,lat,lon,radiusKm=350){';
const TEST_ANCHOR="test('valid public broadcaster host and custom TLS port remain playable'";
const GUARD="// Untrusted directory votes are ranking hints, never trusted numbers.\nfunction finiteVoteCount(raw){\n  if(typeof raw==='number')return Number.isSafeInteger(raw)&&raw>=0&&raw<=1000000?raw:0;\n  if(typeof raw==='string'&&/^\\d{1,7}$/.test(raw)){\n    const n=Number(raw);\n    return n<=1000000?n:0;\n  }\n  return 0;\n}\n";
const REGRESSION="\ntest('untrusted station vote counts never introduce nonfinite or negative ranking scores',()=>{\n  const bad=[Infinity,-Infinity,NaN,-1,1.5,'Infinity','NaN','-1','1.5','0x10','1e309','1000001',true,[],{}];\n  for(const votes of bad){\n    const out=normalizeRadioStations([station({votes})],46.6021,-120.5059);\n    assert.equal(out.length,1,'station remains listed when vote metadata is bad');\n    assert.equal(out[0].votes,0,'unsafe votes rejected: '+String(votes));\n  }\n  for(const votes of [0,17,'17','00017',1000000]){\n    const out=normalizeRadioStations([station({votes})],46.6021,-120.5059);\n    assert.equal(out[0].votes,Number(votes));\n  }\n});\n";
const sha=s=>'sha256:'+createHash('sha256').update(s).digest('hex');
function blob(text){
 const bytes=Buffer.from(text,'utf8');
 return createHash('sha1').update(Buffer.from('blob '+bytes.length+'\0')).update(bytes).digest('hex');
}
const count=(s,x)=>s.split(x).length-1;
export function planWorldRadioVotePatch({head_sha,sourceReview,files}={}){
 const base={schema:'evercraft.kaidance.world-radio.code-candidate.v1',
  repair_id:RADIO_VOTE_REPAIR_ID,work_key:'world-radio:untrusted-vote-metadata-red-green',
  goal_key:'world-radio-continuous-improvement',
  head_sha,source_paths:[SOURCE,TEST],changed_files:[],
  candidate_digest:null,source_before_sha256:null,test_before_sha256:null,
  source_after_sha256:null,test_after_sha256:null,status:'held_source_review',
  authority:'existing_systemia_saban_review_required',
  requires_red_green_before_approval:true,red_green_proof_executed:false,
  model_inference_executed:false,branch_created:false,pr_created:false,
  code_write_authorized:false,worker_dispatched:false,
  production_mutations:0,release_authorized:false};
 if(!/^[a-f0-9]{40}$/.test(head_sha||'')||
    sourceReview?.schema!=='evercraft.kaidance.world-radio.source-review.v1'||
    sourceReview?.head_sha!==head_sha||
    sourceReview?.status!=='review_complete_release_held'||
    sourceReview?.source_paths?.join('|')!==
      ['public/worlds/world-radio-core.mjs','public/worlds/world-radio.mjs',
       'tests/world-radio.test.mjs','scripts/probe-worlds-radio-public.mjs'].join('|'))
   return {candidate:base,proposedFiles:null};
 const source=files?.[SOURCE]?.text,test=files?.[TEST]?.text;
 if(typeof source!=='string'||typeof test!=='string'||
   Buffer.byteLength(source)>128000||Buffer.byteLength(test)>128000||
   !/^[a-f0-9]{40}$/.test(files[SOURCE].blob_sha||'')||
   !/^[a-f0-9]{40}$/.test(files[TEST].blob_sha||'')||
   blob(source)!==files[SOURCE].blob_sha||
   blob(test)!==files[TEST].blob_sha||
   files[SOURCE].blob_sha!==sourceReview.blob_shas?.[SOURCE]||
   files[TEST].blob_sha!==sourceReview.blob_shas?.[TEST])
  return {candidate:{...base,status:'held_source_identity'},proposedFiles:null};
 const prior={source_before_sha256:sha(source),test_before_sha256:sha(test)};
 if(count(source,FIXED)===1&&count(source,'function finiteVoteCount(raw)')===1&&
    test.includes('untrusted station vote counts never introduce nonfinite'))
  return {candidate:{...base,...prior,status:'no_change_required'},proposedFiles:null};
 if(count(source,ANCHOR)!==1||count(source,FIXED)!==0||
    count(source,INSERT_ANCHOR)!==1||!test.includes('normalizeRadioStations')||
    count(test,TEST_ANCHOR)!==1||
    test.includes('untrusted station vote counts never introduce nonfinite'))
  return {candidate:{...base,...prior,status:'held_source_anchor_drift'},proposedFiles:null};
 const newSource=source.replace(INSERT_ANCHOR,GUARD+INSERT_ANCHOR).replace(ANCHOR,FIXED);
 const newTest=test.trimEnd()+'\n'+REGRESSION;
 const after={source_after_sha256:sha(newSource),test_after_sha256:sha(newTest)};
 const digest=sha(JSON.stringify({repair_id:RADIO_VOTE_REPAIR_ID,head_sha,
  source_blob:files[SOURCE].blob_sha,test_blob:files[TEST].blob_sha,
  source_after:after.source_after_sha256,test_after:after.test_after_sha256}));
 return {candidate:{...base,...prior,...after,status:'candidate_proposed',
   changed_files:[SOURCE,TEST],candidate_digest:digest,
   exact_anchor_patch:true,static_patch_preconditions_verified:true,
   sandbox_validation_required:true},
  proposedFiles:{[SOURCE]:newSource,[TEST]:newTest}};
}
