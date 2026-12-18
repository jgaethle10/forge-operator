// One-shot, read-only Meridian recovery probe. Never uploads or changes stake.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { resolveCompetitionProviderSecrets } from "../raven/provider-secret-boundary.mjs";
import { runCommand } from "./submission-runtime.mjs";

const PYTHON = `
import json, logging, os
from numerapi import NumerAPI
logging.disable(logging.CRITICAL)
api = NumerAPI()
account = api.get_account()
if not isinstance(account, dict) or not account.get("username"):
    raise RuntimeError("account_unverified")
round_number = api.get_current_round()
if not isinstance(round_number, int) or round_number <= 0:
    raise RuntimeError("round_unverified")
tokens = account.get("apiTokens") or []
matching = [token for token in tokens if token.get("public_id") == os.environ["NUMERAI_PUBLIC_ID"]]
scopes = matching[0].get("scopes", []) if len(matching) == 1 else []
models = api.get_models(tournament=8)
if not isinstance(models, dict):
    raise RuntimeError("models_unverified")
rows = []
for name, model_id in sorted(models.items()):
    try:
        stake = api.stake_get(name)
        stake_observed = str(stake) if stake is not None else None
        filenames = api.get_submission_filenames(tournament=8, round_num=round_number, model_id=model_id)
        if not isinstance(filenames, list):
            raise RuntimeError("history_unverified")
        rows.append({"model_name": name, "model_id": model_id, "stake_reported": stake_observed,
                     "round_submission_count": len(filenames), "history_observed": True})
    except Exception:
        rows.append({"model_name": name, "model_id": model_id, "stake_reported": None,
                     "round_submission_count": None, "history_observed": False})
print(json.dumps({"round_number": round_number, "models": rows,
                  "upload_scope_observed": "upload_submission" in scopes}))
`;

export async function inspectNumerai({env=process.env, runCommandImpl=runCommand}={}) {
  const base = {schema:"evercraft.meridian.numerai-readonly.v1", tournament:8,
    observed_at:new Date().toISOString(), submission_attempted:false, staking_attempted:false,
    payment_attempted:false, upload_authorized:false};
  const secret = resolveCompetitionProviderSecrets(env).numerai;
  if (!secret) return {...base, state:"held_missing_credentials"};
  const result = await runCommandImpl("python3", ["-c", PYTHON], {
    env:{...env, NUMERAI_PUBLIC_ID:secret.public_id, NUMERAI_SECRET_KEY:secret.secret_key},
    timeoutMs:120000,
  });
  if (result.code !== 0) return {...base,state:"held_provider_or_sdk_unverified"};
  try {
    const row=JSON.parse(String(result.stdout).trim().split(/\r?\n/).at(-1));
    if (!Number.isSafeInteger(row.round_number) || row.round_number <= 0 || !Array.isArray(row.models))
      throw new Error("schema");
    const models=row.models.map(m=>{
      if (typeof m.model_name !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(m.model_id))
        throw new Error("model");
      return {model_name:m.model_name,model_id:m.model_id,
        stake_reported:typeof m.stake_reported==="string" && /^-?\d+(\.\d+)?$/.test(m.stake_reported)?m.stake_reported:null,
        round_submission_count:Number.isSafeInteger(m.round_submission_count)&&m.round_submission_count>=0?m.round_submission_count:null,
        history_observed:m.history_observed===true};
    });
    return {...base,state:"authenticated_model_listing_observed",round_number:row.round_number,models,upload_scope_observed:row.upload_scope_observed===true};
  } catch { return {...base,state:"held_provider_schema_unverified"}; }
}
if (process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href) {
  const index=process.argv.indexOf("--out");
  if(index<0 || !process.argv[index+1]) throw new Error("Explicit private --out path required");
  const target=path.resolve(process.argv[index+1]);
  const receipt=await inspectNumerai();
  // Exclusive creation: never overwrite an existing receipt or follow an output symlink.
  fs.writeFileSync(target,JSON.stringify(receipt,null,2)+"\n",{mode:0o600,flag:"wx"});
  console.log(JSON.stringify({state:receipt.state,round_number:receipt.round_number??null,
    model_count:receipt.models?.length??0,upload_scope_observed:receipt.upload_scope_observed===true,submission_attempted:false,staking_attempted:false}));
  process.exitCode=receipt.state==="authenticated_model_listing_observed"?0:1;
}
