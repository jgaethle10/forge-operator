// Offline, operator-invoked public-fixture review. No network, customer data or release authority.
import {PUBLIC_FIXTURES,PUBLIC_FIXTURE_FIELDS} from "./public-fixture-capture.mjs";
import {evaluatePropertyTrial} from "./property-validation.mjs";
import {openSync,closeSync,fstatSync,readSync,constants} from "node:fs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";

const BASELINE_SCHEMA="evercraft.insurance.public-fixture-baseline.v1";
const CAPTURE_SCHEMA="evercraft.insurance.public-fixture-capture.v1";
const validRevision=x=>typeof x==="string"&&/^[0-9a-f]{40}$/.test(x);
const nonempty=x=>typeof x==="string"&&x.trim().length>0&&x.length<=500;
const stamp=x=>nonempty(x)&&Number.isFinite(Date.parse(x));
const normalize=x=>typeof x==="string"?x.trim().replace(/\s+/g," ").toUpperCase():null;
const own=(x,k)=>x&&typeof x==="object"&&Object.hasOwn(x,k)?x[k]:null;
const addressMatches=(a,b)=>a?.street===b.street&&a?.city===b.city;

export function makePublicBaselineTemplate(fixtureId,revision){
 if(!Object.hasOwn(PUBLIC_FIXTURES,fixtureId??"")||!validRevision(revision))throw Error("fixed_fixture_and_revision_required");
 return {schema:BASELINE_SCHEMA,fixture_id:fixtureId,revision,fixture_address:{...PUBLIC_FIXTURES[fixtureId]},fields:Object.fromEntries(PUBLIC_FIXTURE_FIELDS.map(k=>[k,{status:"unknown",value:null,source_ref:null,observed_at:null,independent_review_declared:false}]))};
}

export function reviewPublicFixtureCapture(capture,baseline){
 const fixtureId=capture?.fixture_id,revision=capture?.revision;
 const template=makePublicBaselineTemplate(fixtureId,revision);
 const expected=template.fixture_address;
 if(capture.schema!==CAPTURE_SCHEMA||baseline?.schema!==BASELINE_SCHEMA||baseline.fixture_id!==fixtureId||baseline.revision!==revision||!addressMatches(capture.fixture_address,expected)||!addressMatches(baseline.fixture_address,expected))throw Error("review_binding_mismatch");
 const d=capture.dossier;
 if(capture.fixture_identity_matches!==true||capture.source_identity_status!=="parcel_candidate"||capture.live_validation_verified!==false||capture.commercial_release_authorized!==false||d?.identity_status!=="parcel_candidate")throw Error("capture_identity_unresolved");
 if(!d.fields||Object.keys(d.fields).length!==PUBLIC_FIXTURE_FIELDS.length||PUBLIC_FIXTURE_FIELDS.some(k=>own(d.fields,k)?.id!==k))throw Error("capture_scope_mismatch");
 const identityValue=k=>{
  const a=own(d.fields,k),b=own(baseline.fields,k);
  if(a?.status!=="evidence_candidate"||a.review_required!==true||!nonempty(a.value)||!nonempty(a.source_ref)||!stamp(a.retrieved_at)||b?.status!=="observed_value"||b.independent_review_declared!==true||!nonempty(b.value)||!nonempty(b.source_ref)||!stamp(b.observed_at)||a.source_ref.trim()===b.source_ref.trim())throw Error("independent_identity_required");
  return [a.value,b.value];
 };
 const [cp,bp]=identityValue("parcel");
 const [cs,bs]=identityValue("street");
 const [cc,bc]=identityValue("city");
 if(!/^\d{11}$/.test(cp)||cp!==bp||normalize(cs)!==normalize(expected.street)||normalize(bs)!==normalize(expected.street)||normalize(cc)!==normalize(expected.city)||normalize(bc)!==normalize(expected.city))throw Error("independent_identity_mismatch");
 const comparison=evaluatePropertyTrial({fixtureId,revision,dossier:d,baseline:baseline.fields});
 return {schema:"evercraft.insurance.public-fixture-review.v1",fixture_id:fixtureId,revision,identity_binding_checked:true,comparison,reviewer_authenticated:false,capture_authenticity_verified:false,live_validation_verified:false,commercial_release_authorized:false};
}

function readReviewJson(path){
 const max=65536;
 const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
 try{
  const info=fstatSync(fd);
  if(!info.isFile()||info.size>max)throw Error("invalid_review_file");
  const buffer=Buffer.alloc(max+1);
  let n=0;
  while(n<buffer.length){const got=readSync(fd,buffer,n,buffer.length-n,null);if(!got)break;n+=got;}
  if(n>max)throw Error("invalid_review_file");
  return JSON.parse(buffer.subarray(0,n).toString("utf8"));
 }finally{closeSync(fd);}
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{
  const args=process.argv.slice(2);
  if(args.length!==3)throw Error("explicit_review_command_required");
  if(args[0]==="--baseline-template")console.log(JSON.stringify(makePublicBaselineTemplate(args[1],args[2]),null,2));
  else if(args[0]==="--compare"){
   const r=reviewPublicFixtureCapture(readReviewJson(args[1]),readReviewJson(args[2]));
   console.log(JSON.stringify(r,null,2));
   if(!r.comparison.comparison_complete)process.exitCode=2;
  }else throw Error("explicit_review_command_required");
 }catch(e){
  const codes=["explicit_review_command_required","fixed_fixture_and_revision_required","review_binding_mismatch","capture_identity_unresolved","capture_scope_mismatch","independent_identity_required","independent_identity_mismatch","invalid_review_file"];
  console.error("Public fixture review held:",codes.includes(e?.message)?e.message:"review_failed");
  process.exitCode=1;
 }
}
