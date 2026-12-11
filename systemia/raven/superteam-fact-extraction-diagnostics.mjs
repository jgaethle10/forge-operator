// Offline diagnosis of the frozen fact-extraction pilot. No inference or source mutations.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {score,parse} from "./superteam-fact-extraction-pilot.mjs";
const hash=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
function category(r){
 if(r.inference_error)return "inference_error";
 const s=r.score;
 if(!s.valid_format)return "invalid_format";
 if(s.answer==="unknown")return r.expected==="unknown"?"correct_unknown":"false_unknown";
 if(!s.correct)return r.expected==="unknown"?"false_definitive":"incorrect_definitive";
 return "correct_definitive";
}
function aggregate(rows){
 const groups={},pairs=new Map();
 for(const r of rows){
  for(const k of [r.arm,r.arm+":"+r.expected]){
   const g=groups[k]??={attempted:0,correct:0,valid_format:0,exact_facts:0,wrong_facts:0,abstain:0,false_definitive:0,inference_error:0,correct_with_wrong_facts:0};
   g.attempted++;if(r.inference_error){g.inference_error++;continue;}
   for(const k of ["correct","valid_format","exact_facts","abstain","false_definitive"])g[k]+=Number(r.score[k]===true);
   if(r.arm==="extract"&&r.score.valid_format&&!r.score.exact_facts){g.wrong_facts++;g.correct_with_wrong_facts+=Number(r.score.correct);}
  }
  const k=JSON.stringify([r.id,r.seed]);const p=pairs.get(k)??{};assert.ok(!(r.arm in p));p[r.arm]=r.score?.correct===true;pairs.set(k,p);
 }
 const paired={both_correct:0,direct_only:0,extract_only:0,neither:0};
 for(const p of pairs.values()){assert.ok("direct" in p&&"extract" in p);paired[p.direct?(p.extract?"both_correct":"direct_only"):(p.extract?"extract_only":"neither")]++;}
 return {groups,paired};
}
function selfTest(){
 const r={arm:"direct",expected:"yes"};
 assert.equal(category({...r,score:score(r,"unknown")}),"false_unknown");
 assert.equal(category({...r,score:score(r,"Yes.")}),"invalid_format");
 assert.equal(category({...r,score:score(r,"no")}),"incorrect_definitive");
 assert.equal(category({...r,score:score(r,"yes")}),"correct_definitive");
 assert.equal(category({...r,expected:"unknown",score:score({...r,expected:"unknown"},"no")}),"false_definitive");
 assert.equal(category({...r,inference_error:true}),"inference_error");
 console.log("FACT_EXTRACTION_DIAGNOSTICS_SELF_TEST_PASS");
}
function audit(dir){
 const hashes={},read=n=>{const b=readFileSync(join(dir,n));hashes[n]=hash(b);return JSON.parse(b);};
 const p=read("plan.json"),s=read("summary.json");
 assert.equal(p.runId,s.runId);assert.equal(p.model,s.model);assert.equal(p.rows.length,48);assert.equal(s.attempted,48);
 assert.equal(s.paid_provider_calls,0);assert.equal(s.execution_authorized,false);assert.equal(s.commissioning_evidence_eligible,false);
 assert.equal(new Set(p.rows.map(r=>JSON.stringify([r.id,r.seed,r.arm]))).size,48);
 assert.deepEqual(readdirSync(dir).filter(n=>/^\d+\.json$/.test(n)).sort(),p.rows.map((_,i)=>String(i).padStart(3,"0")+".json"));
 const rows=p.rows.map((r,i)=>{
  const x=read(String(i).padStart(3,"0")+".json");
  for(const [k,v] of Object.entries(r))assert.deepEqual(x[k],v);
  assert.equal(hash(r.input),r.input_sha256);
  if(!x.inference_error){
   assert.deepEqual(score(r,x.response),x.score);
   assert.equal(x.receipt.output_sha256,hash(x.response));assert.equal(x.provider_receipt,hash(JSON.stringify(x.receipt)));
  }else assert.equal(typeof x.error,"string");
  return x;
 });
 const a=aggregate(rows);assert.deepEqual(a.groups,s.groups);assert.deepEqual(a.paired,s.paired);
 const categories={},details=[];
 for(const [i,r] of rows.entries()){
  const c=category(r),g=categories[r.arm]??={};g[c]=(g[c]??0)+1;
  // Only synthetic case text and its model output. Never dump environment, credentials or general records.
  details.push({index:i,id:r.id,kind:r.kind,seed:r.seed,arm:r.arm,expected:r.expected,category:c,response:r.response??null,error:r.error??null,expected_facts:r.arm==="extract"?r.facts:null,extracted_facts:r.score?.extracted_facts??null,answer:r.score?.answer??null});
 }
 return {schema:"evercraft.superteam.fact-extraction-diagnostics.v1",run_id:s.runId,model:s.model,attempted:48,categories,paired:s.paired,details,source_sha256:hashes,source_scores_unchanged:true,receipt_hash_consistency_not_authenticity:true,new_inference_calls:0,execution_authorized:false,commissioning_evidence_eligible:false};
}
if(process.argv[2]==="--self-test")selfTest();
else if(process.argv.length===4){selfTest();const r=audit(process.argv[2]);writeFileSync(process.argv[3],JSON.stringify(r,null,2)+"\n",{flag:"wx",mode:0o600});const {source_sha256,...report}=r;console.log(JSON.stringify(report,null,2));}
else{console.error("Use --self-test or RUN_DIR NEW_REPORT_PATH");process.exitCode=1;}
