// Owned NextGen inference. Reuses the validated existing llama.cpp adapter.
import {makeLocalLlamaTutor} from '../../classroom/tutor-runtime.mjs';
import {createHash} from 'node:crypto';
const adapter=makeLocalLlamaTutor({origin:'http://127.0.0.1:8080',fetchImpl:(url,opts)=>fetch(url,{...opts,redirect:'error'})});
const model=await adapter.validate();
const result=await adapter.infer({prompt:'You are reviewing a synthetic business simulator regression fixture. No real company data is supplied. A hypothetical company has $10,000 starting cash, $2,500 monthly cash surplus and spends $1,500 up front. In under 80 words, name two assumptions a human should check before relying on this model. Do not request tools, actions, data or changes. Do not use markdown.'});
if(result.status!=='completed'||result.provider!=='llama.cpp'||typeof result.text!=='string'||!result.text.trim()||result.text.length>4000||!/^sha256:[a-f0-9]{64}$/.test(result.provider_receipt))throw Error('local_review_invalid');
console.log(JSON.stringify({schema:'evercraft.systemia.internal-ops.local-review.v1',provider:model.provider,model:model.model,advice:result.text,receipt:result.provider_receipt,advice_sha256:createHash('sha256').update(result.text).digest('hex'),synthetic_only:true}));
