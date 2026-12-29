// Bounded CPU review using the existing validated llama.cpp adapter.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {makeLocalLlamaTutor} from '../../classroom/tutor-runtime.mjs';
export const REVIEW_MAX_TOKENS=192;
export const REVIEW_HTTP_TIMEOUT_MS=65000;
const hash=s=>createHash('sha256').update(s).digest('hex');
const prompt='Synthetic business simulation: starting cash $10,000; monthly cash surplus $2,500; upfront spend $1,500. In exactly two short sentences name two assumptions a human should verify. No calculations, tools, actions or markdown. /no_think';
export async function runLocalReview({keyFile=process.env.SYSTEMIA_INTERNAL_OPS_MODEL_KEY_FILE,fetchImpl=globalThis.fetch}={}){
 if(!keyFile||!path.isAbsolute(keyFile))throw Error('model_key_not_admitted');
 const st=fs.lstatSync(keyFile);
 if(!st.isFile()||st.isSymbolicLink()||st.uid!==process.getuid()||(st.mode&0o077)!==0||st.size>512)throw Error('model_key_not_admitted');
 const key=fs.readFileSync(keyFile,'utf8').trim();
 if(!/^[a-f0-9]{64}$/.test(key))throw Error('model_key_not_admitted');
 const transport=async(url,opts)=>{
  const u=new URL(url);
  if(u.origin!=='http://127.0.0.1:8080'||!['/v1/models','/v1/chat/completions'].includes(u.pathname)||u.search||u.hash)throw Error('model_route_denied');
  const headers={...opts.headers,authorization:'Bearer '+key};
  const inference=u.pathname==='/v1/chat/completions';
  const body=inference?JSON.stringify({...JSON.parse(opts.body),max_tokens:REVIEW_MAX_TOKENS,temperature:0.2,chat_template_kwargs:{enable_thinking:false}}):undefined;
  let response;
  try{response=await fetchImpl(url,{...opts,headers,redirect:'error',signal:AbortSignal.timeout(inference?REVIEW_HTTP_TIMEOUT_MS:8000),...(inference?{body}:{})});}
  catch(e){throw Error(e?.name==='TimeoutError'||e?.name==='AbortError'?'model_request_timeout':'model_transport_held');}
  if(!response.ok)throw Error(response.status===401||response.status===403?'model_auth_held':'model_http_held');
  if(inference){
   const data=await response.clone().json();
   const c=data?.choices?.[0];
   if(c?.finish_reason!=='stop'||typeof c?.message?.content!=='string'||!c.message.content.trim()||/<\/?think>/i.test(c.message.content))throw Error('model_answer_incomplete');
  }
  return response;
 };
 const adapter=makeLocalLlamaTutor({origin:'http://127.0.0.1:8080',fetchImpl:transport});
 const model=await adapter.validate();
 const result=await adapter.infer({prompt});
 if(result.status!=='completed'||result.provider!=='llama.cpp'||typeof result.text!=='string'||!result.text.trim()||result.text.length>4000||!/^sha256:[a-f0-9]{64}$/.test(result.provider_receipt))throw Error('local_review_invalid');
 return {schema:'evercraft.systemia.internal-ops.local-review.v1',provider:model.provider,model:model.model,advice:result.text,receipt:result.provider_receipt,advice_sha256:hash(result.text),synthetic_only:true};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{console.log(JSON.stringify(await runLocalReview()));}
 catch(e){const safe=new Set(['model_key_not_admitted','model_route_denied','model_request_timeout','model_transport_held','model_auth_held','model_http_held','model_answer_incomplete','local_review_invalid','llama_model_missing','llama_model_validation_failed','llama_inference_failed','llama_output_missing']);console.error(safe.has(e?.message)?e.message:'local_review_held');process.exitCode=1;}
}
