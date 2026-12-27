// Manually invoked public-only evidence capture. No scheduler, customer address input, or release authority.
import {researchYakima} from "./yakima-research.mjs";
import {makeDossier} from "./quote-workflow.mjs";
import {evaluatePropertyTrial} from "./property-validation.mjs";
import {execFileSync} from "node:child_process";
import {performance} from "node:perf_hooks";
import {pathToFileURL,fileURLToPath} from "node:url";
import {resolve} from "node:path";

const FIXTURES=Object.freeze({"toppenish-city-hall":{"street":"21 W 1st Ave","city":"Toppenish"},"wapato-city-hall":{"street":"205 E 3rd St","city":"Wapato"},"union-gap-city-hall":{"street":"102 W Ahtanum Rd","city":"Union Gap"},"yakima-city-hall":{"street":"129 N 2nd St","city":"Yakima"}});
for(const address of Object.values(FIXTURES))Object.freeze(address);
const FIELDS=Object.freeze(["parcel","street","city","year_built","main_sqft","fire_district","flood_zone","hydrant_mapped_feet","purchase_date","station_road_miles","hydrant_rating_distance","protection_class"]);
const DIRECTORY="https://www.yakimacounty.us/203/City-Town-Officials";

export function parsePublicValidationArgs(args){
 if(!Array.isArray(args)||args.length!==2||args[0]!=="--live-public-fixture"||!Object.hasOwn(FIXTURES,args[1]))throw Error("explicit_public_fixture_required");
 return args[1];
}

export async function capturePublicFixture({fixtureId,revision,research=researchYakima,clock=()=>performance.now()}={}){
 if(!Object.hasOwn(FIXTURES,fixtureId??"")||typeof revision!=="string"||!/^[0-9a-f]{40}$/.test(revision))throw Error("fixed_fixture_and_revision_required");
 const address={...FIXTURES[fixtureId]};
 const start=clock();
 const r=await research({address});
 const dossier=makeDossier(r);
 const elapsed=Math.round(clock()-start);
 if(!Number.isSafeInteger(elapsed)||elapsed<0)throw Error("invalid_capture_duration");
 const sameAddress=(a,b)=>typeof a==="string"&&a.trim().replace(/\s+/g," ").toUpperCase()===b.toUpperCase();
 const identityMatches=dossier.identity_status==="parcel_candidate"&&sameAddress(dossier.fields.street.value,address.street)&&sameAddress(dossier.fields.city.value,address.city);
 const fields=Object.fromEntries(FIELDS.map(key=>{
  const row=dossier.fields[key];
  if(!identityMatches)return [key,{id:key,value:null,status:"fixture_identity_unresolved",source_ref:null,retrieved_at:dossier.retrieved_at,review_required:true}];
  return [key,{id:key,value:row.value,status:row.status,source_ref:row.source_ref,retrieved_at:row.retrieved_at,review_required:true}];
 }));
 const scoped={schema:dossier.schema,identity_status:identityMatches?dossier.identity_status:"fixture_identity_unresolved",retrieved_at:dossier.retrieved_at,fields,human_review_required:true,quote_submission_authorized:false};
 const comparison=evaluatePropertyTrial({fixtureId,revision,dossier:scoped,baseline:{}});
 return {schema:"evercraft.insurance.public-fixture-capture.v1",fixture_id:fixtureId,revision,fixture_address:address,fixture_directory:DIRECTORY,source_identity_status:dossier.identity_status,fixture_identity_matches:identityMatches,lookup_and_projection_ms:elapsed,dossier:scoped,comparison,manual_baseline_required:true,agent_review_timing_included:false,live_validation_verified:false,commercial_release_authorized:false};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{
  const fixtureId=parsePublicValidationArgs(process.argv.slice(2));
  const cwd=fileURLToPath(new URL("../../",import.meta.url));
  const git=(args)=>execFileSync("git",args,{cwd,encoding:"utf8",timeout:10000,maxBuffer:1024*1024}).trim();
  if(git(["status","--porcelain","--untracked-files=all"]))throw Error("clean_checkout_required");
  const revision=git(["rev-parse","HEAD"]);
  const receipt=await capturePublicFixture({fixtureId,revision});
  if(git(["rev-parse","HEAD"])!==revision||git(["status","--porcelain","--untracked-files=all"]))throw Error("source_changed_during_capture");
  console.log(JSON.stringify(receipt,null,2));
  if(!receipt.fixture_identity_matches)process.exitCode=2;
 }catch(e){console.error("Public fixture capture held:",["explicit_public_fixture_required","clean_checkout_required","source_changed_during_capture"].includes(e?.message)?e.message:"capture_failed");process.exitCode=1;}
}

export {FIXTURES as PUBLIC_FIXTURES,FIELDS as PUBLIC_FIXTURE_FIELDS};
