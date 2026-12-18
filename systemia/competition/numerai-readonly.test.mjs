import test from "node:test";
import assert from "node:assert/strict";
import {inspectNumerai} from "./numerai-readonly.mjs";

const env={RAVEN_NUMERAI_PUBLIC_ID:"fixture-public",RAVEN_NUMERAI_SECRET_KEY:"fixture-secret"};
const model_id="12345678-1234-1234-1234-123456789abc";
const row={round_number:1413,upload_scope_observed:true,models:[{model_id,model_name:"fixture",stake_reported:"0",round_submission_count:0,history_observed:true}]};
test("missing credentials cannot invoke provider",async()=>{
  const receipt=await inspectNumerai({env:{},runCommandImpl:async()=>{throw Error("unexpected call")}});
  assert.equal(receipt.state,"held_missing_credentials");
  assert.equal(receipt.upload_authorized,false);
});
test("owned model discovery uses private binding and does not claim upload authority",async()=>{
  const receipt=await inspectNumerai({env,runCommandImpl:async(command,args,options)=>{
    assert.equal(command,"python3");
    assert.equal(options.env.NUMERAI_SECRET_KEY,"fixture-secret");
    assert.ok(args[1].includes("get_models(tournament=8)"));
    assert.ok(!args[1].includes("upload_predictions"));
    return {code:0,stdout:"sdk diagnostic\n"+JSON.stringify(row)+"\n"};
  }});
  assert.equal(receipt.state,"authenticated_model_listing_observed");
  assert.equal(receipt.models[0].model_id,model_id);
  assert.equal(receipt.round_number,1413);
  assert.equal(receipt.models[0].stake_reported,"0");
  assert.equal(receipt.upload_scope_observed,true);
  assert.equal(receipt.upload_authorized,false);
  assert.equal(JSON.stringify(receipt).includes("fixture-secret"),false);
});
test("provider failure cannot become successful receipt or leak stderr",async()=>{
  const receipt=await inspectNumerai({env,runCommandImpl:async()=>({code:1,stderr:"fixture-secret"})});
  assert.equal(receipt.state,"held_provider_or_sdk_unverified");
  assert.equal(JSON.stringify(receipt).includes("fixture-secret"),false);
});
test("malformed provider model identity fails closed",async()=>{
  const receipt=await inspectNumerai({env,runCommandImpl:async()=>({code:0,stdout:JSON.stringify({...row,models:[{model_name:"fixture",model_id:"wrong"}]})})});
  assert.equal(receipt.state,"held_provider_schema_unverified");
});
test("unknown stake and history cannot imply eligibility",async()=>{
  const receipt=await inspectNumerai({env,runCommandImpl:async()=>({code:0,stdout:JSON.stringify({...row,models:[{model_id,model_name:"fixture",stake_reported:null,round_submission_count:null,history_observed:false}]})})});
  assert.equal(receipt.models[0].stake_reported,null);
  assert.equal(receipt.models[0].round_submission_count,null);
  assert.equal(receipt.upload_authorized,false);
});
