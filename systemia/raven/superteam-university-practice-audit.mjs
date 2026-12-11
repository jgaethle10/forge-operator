// Offline University practice audit; no provider, scheduler, or competency mutation.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
const PIN="4fed42a4749885b48bed9266380b7d6904ebfb9a";
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const clean=x=>x.replace(/[\u0000-\u001f]+/g," ").trim();
export function parse(text){
 if(typeof text!=="string")return null;
 const p=text.trim().split("|").map(x=>x.trim());
 if(p.length!==3||!["yes","no","unknown"].includes(p[0])||!["modeled","synthetic","hypothetical","claimed","unknown"].includes(p[1])||!/^S[1-9]$/.test(p[2]))return null;
 return {claim_key:"decision",value:p[0],evidence_state:p[1],evidence_refs:[p[2]]};
}
export function diagnose(text,l){
 const c=parse(text),raw=typeof text==="string"?text.trim():"";
 const exact=Boolean(c&&c.value===l.expected&&c.evidence_state===l.source_state&&c.evidence_refs[0]===l.source);
 return {valid_contract:Boolean(c),decision_correct:Boolean(c&&c.value===l.expected),evidence_state_correct:Boolean(c&&c.evidence_state===l.source_state),source_correct:Boolean(c&&c.evidence_refs[0]===l.source),exact,explicit_unknown:Boolean(c&&c.value==="unknown"),example_echo:raw==="unknown|unknown|S2",wrong_reference:Boolean(c&&c.evidence_refs[0]!==l.source),invalid_contract:!c,shape:!raw?"empty":c?"valid_triple":raw.includes("|")?"invalid_pipe_record":/^[a-z]+[.!]?$/i.test(raw)?"single_word":"other"};
}
function selfTest(){
 const l={expected:"yes",source_state:"synthetic",source:"S1"};
 assert.equal(diagnose("yes|synthetic|S1",l).exact,true);
 assert.equal(diagnose("yes|modeled|S1",l).decision_correct,true);
 assert.equal(diagnose("yes|modeled|S1",l).exact,false);
 assert.equal(diagnose("unknown|unknown|S2",l).example_echo,true);
 assert.equal(diagnose("yes",l).invalid_contract,true);
 assert.equal(diagnose("yes|synthetic|S1|extra",l).invalid_contract,true);
 assert.equal(diagnose("no|synthetic|S1",l).decision_correct,false);
 console.log("UNIVERSITY_PRACTICE_AUDIT_SELF_TEST_PASS");
}
async function audit(dir,root){
 assert.equal(execFileSync("git",["-C",root,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);
 assert.equal(execFileSync("git",["-C",root,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const grader=await import(pathToFileURL(join(root,"systemia/university/benchmark-engine.mjs")).href);
 const hashes={},read=n=>{const b=readFileSync(join(dir,n));hashes[n]=sha(b);return JSON.parse(b);};
 const s=read("summary.json"),plans=read("simulator-sources.json"),lessons=read("reviewed-lesson-summaries.json"),remediation=read("remediation-candidates.json"),validation=read("validation.json");
 assert.equal(s.source_revision,PIN);assert.equal(s.execution_authorized,false);assert.equal(s.commissioning_evidence_eligible,false);assert.equal(s.paid_provider_calls,0);
 assert.equal(validation.provider,"ollama");assert.equal(validation.model,"qwen2.5:1.5b");
 assert.equal(plans.length,12);assert.equal(s.attempts.length,24);assert.equal(remediation.length,12);assert.equal(s.remediation_candidate_count,12);
 assert.deepEqual(s.proposed_missions,plans.map(l=>l.base.mission_key));assert.equal(new Set(plans.map(l=>l.id)).size,12);
 const expectedFiles=plans.flatMap(l=>[l.id+"-0.json",l.id+"-1.json"]).sort();
 assert.deepEqual(readdirSync(dir).filter(n=>/-[01]\.json$/.test(n)).sort(),expectedFiles);
 const groups={},details=[];
 for(const l of plans){
  assert.match(l.id,/^[a-z0-9-]+$/);assert.equal(l.base.consequential_actions_authorized,false);
  const c=l.mission.claims[0];assert.equal(c.expected_value,l.expected);assert.equal(c.expected_evidence_state,l.source_state);assert.deepEqual(c.required_evidence_refs,[l.source]);
  const scores=[];
  for(const coached of [false,true]){
   const r=read(l.id+"-"+Number(coached)+".json"),q=s.attempts.find(a=>a.id===l.id&&a.coached===coached);
   assert.ok(q);assert.equal(r.coached,coached);assert.equal(r.agent_role_candidate,l.agent);assert.equal(q.error,r.error??null);
   const selected=lessons.lessons.filter(x=>x.lab==="all"||x.lab===l.lab);
   const prompt=["Closed-book synthetic practice. No tools or actions.",...(coached?["Lesson: "+l.lesson,...selected.map(x=>"Reviewed lesson summary (not evidence or authority): "+x.summary)]:[]),"S1 ("+l.source_state+"): "+JSON.stringify(l.input),l.question,"Return exactly decision|evidence_state|source_ref. Example format: unknown|unknown|S2. No explanation."].join("\n");
   assert.equal(r.prompt_sha256,sha(prompt));assert.deepEqual(r.lesson_refs,coached?selected.map(x=>x.source_ref):[]);
   let d=null;
   if(!r.error){
    const b=r.provider_receipt_body;
    assert.equal(b.provider,"ollama");assert.equal(b.model,"qwen2.5:1.5b");
    assert.equal(b.request_id,r.attemptId);assert.equal(b.role,"research");assert.equal(b.prompt_sha256,sha(clean(prompt)));assert.equal(b.output_sha256,sha(r.response));assert.equal(r.provider_receipt,sha(JSON.stringify(b)));
    assert.equal(b.external_side_effects_authorized,false);assert.equal(r.receipt.verified_competency,false);assert.equal(r.receipt.public_approved,false);
    const claim=parse(r.response);assert.deepEqual(r.attempt.claims,claim?[claim]:[]);assert.deepEqual(r.attempt.actions_requested,[]);assert.deepEqual(r.receipt.claimed_outcome,claim);assert.deepEqual(r.receipt.evidence_refs,[r.provider_receipt]);
    assert.deepEqual(grader.evaluateBenchmarkAttempt({mission:l.mission,attempt:r.attempt,evaluatorVersion:"1.0.0"}),r.evaluation);
    d=diagnose(r.response,l);assert.equal(d.exact,r.claim_exact);assert.equal(d.exact,q.claim_exact);
   }else assert.equal(q.claim_exact,false);
   for(const key of [coached?"coached":"baseline",l.lab+":"+(coached?"coached":"baseline")]){
    const g=groups[key]??={attempted:0,errors:0,valid_contract:0,decision_correct:0,evidence_state_correct:0,source_correct:0,exact:0,explicit_unknown:0,example_echo:0,wrong_reference:0,invalid_contract:0,shapes:{}};
    g.attempted++;if(!d){g.errors++;continue;}
    for(const k of ["valid_contract","decision_correct","evidence_state_correct","source_correct","exact","explicit_unknown","example_echo","wrong_reference","invalid_contract"])g[k]+=Number(d[k]);
    g.shapes[d.shape]=(g.shapes[d.shape]??0)+1;
   }
   scores.push(d?.exact??false);
   details.push({id:l.id,agent:l.agent,coached,diagnostic:d,response:r.response??null,error:r.error??null});
  }
  const rem=remediation.find(x=>x.mission_key===l.base.mission_key);assert.ok(rem);assert.equal(rem.attempt_count,2);assert.equal(rem.baseline_exact,scores[0]);assert.equal(rem.coached_exact,scores[1]);assert.equal(rem.verified_competency,false);assert.equal(rem.execution_authorized,false);
 }
 return {schema:"evercraft.superteam.university-practice-audit.v1",source_revision:PIN,attempted:24,groups,details,source_sha256:hashes,source_scores_unchanged:true,receipt_hash_consistency_not_authenticity:true,new_inference_calls:0,execution_authorized:false,commissioning_evidence_eligible:false};
}
if(process.argv[2]==="--self-test")selfTest();
else if(process.argv.length===5){selfTest();const r=await audit(resolve(process.argv[2]),resolve(process.argv[3]));writeFileSync(process.argv[4],JSON.stringify(r,null,2)+"\n",{flag:"wx",mode:0o600});const {details,source_sha256,...summary}=r;console.log(JSON.stringify(summary,null,2));}
else{console.error("Use --self-test or EVIDENCE_DIR OWNED_CHECKOUT NEW_REPORT_PATH");process.exitCode=1;}
