import {readFileSync} from "node:fs";
import {makeDossier} from "./quote-workflow.mjs";
import {prepareAgencyContactDraft,reviewAgencyQueue,planSelectedAgencyTask} from "./raven-task-adapter.mjs";
// Local-only regional pilot console. No customer data persistence or carrier authority.
import {createServer} from "node:http";
import {randomBytes,timingSafeEqual} from "node:crypto";
import {pathToFileURL} from "node:url";
import {researchYakima} from "./yakima-research.mjs";
function esc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}

function parseInput(form){
 const keys=[...form.keys()];
 if(new Set(keys).size!==keys.length||keys.some(k=>!["token","street","city","parcel","latitude","longitude","point_source","point_method"].includes(k)))throw Error("invalid_research_form");
 const street=form.get("street")?.trim(),city=form.get("city")?.trim();
 if(!street||street.length>50||!/^\d+\s[A-Za-z0-9 .#'/-]+$/.test(street)||!city||city.length>40||!/^[A-Za-z .'-]+$/.test(city))throw Error("invalid_address");
 const [parcel,lat,lon,source,method]=["parcel","latitude","longitude","point_source","point_method"].map(k=>form.get(k)?.trim()??"");
 if(![parcel,lat,lon,source,method].some(Boolean))return {address:{street,city}};
 const latitude=Number(lat),longitude=Number(lon);
 if(!/^\d{11}$/.test(parcel)||!lat||!lon||!source||source.length>300||!/^(building_rooftop|building_footprint|field_verified)$/.test(method)||!Number.isFinite(latitude)||!Number.isFinite(longitude)||latitude<45.8||latitude>47.2||longitude< -122||longitude> -119.5)throw Error("invalid_building_point");
 return {address:{street,city},point:{parcel_number:parcel,latitude,longitude,source_ref:source,method}};
}

// Reuse the fixed public civic fixture inventory; never forward arbitrary
// addresses, caller point coordinates, or caller provenance to live sources.
async function researchCivicFixture(input,research){
 const {PUBLIC_FIXTURES}=await import("./public-fixture-capture.mjs");
 const norm=s=>typeof s==="string"?s.trim().replace(/\s+/g," ").toUpperCase():"";
 const same=(a,b)=>norm(a.street)===norm(b.street)&&norm(a.city)===norm(b.city);
 const fixture=Object.values(PUBLIC_FIXTURES).find(a=>same(a,input.address));
 if(!fixture||input.point)throw Error("fixed_public_fixture_required");
 const report=await research({address:{...fixture}});
 const dossier=makeDossier(report);
 // Render only fixed, token-free messages for failed civic identity checks.
 // Never return source bodies, arbitrary status strings, or partial dossiers.
 if(dossier.identity_status!=="parcel_candidate"){
  switch(dossier.identity_status){
   case "source_response_unavailable_or_unreadable":
    return {hold:{status:502,message:"Parcel source response unavailable or unreadable. No parcel conclusion was reached."}};
   case "not_found":
    return {hold:{status:400,message:"The exact address query returned no matching record. Independently verify the recorded situs address."}};
   case "ambiguous":
    return {hold:{status:400,message:"Multiple parcel records matched. Independently resolve parcel identity."}};
   case "invalid_or_incomplete":
    return {hold:{status:502,message:"Parcel response was incomplete or invalid. No parcel conclusion was reached."}};
  }
  return {hold:{status:400,message:"Parcel identity could not be established. Independently verify the civic address."}};
 }
 if(!same({street:dossier.fields.street.value,city:dossier.fields.city.value},fixture))
  return {hold:{status:400,message:"Parcel evidence did not match the civic address. Independently verify identity."}};
 return {report};
}

function reportRows(r){
 const dossier=makeDossier(r),fields=Object.values(dossier.fields);
 if(dossier.identity_status!=="parcel_candidate")return [{label:"Parcel candidate",value:"Not established",status:dossier.identity_status,source:r.identity?.source_ref??"Not available",retrieved_at:r.retrieved_at}];
 return fields.map(f=>({label:f.label,value:f.value===null?"Not established":String(f.value),status:f.status,source:f.source_ref??"Not available",retrieved_at:f.retrieved_at,candidates:f.candidates,notes:f.notes}));
}

function demoResearch({address}){
 const base={schema:"evercraft.insurance.yakima-research.v1",retrieved_at:"2026-12-22T00:00:00.000Z"},source_ref="synthetic:demo";
 if(address.street.toUpperCase()!=="100 SYNTHETIC AVE"||address.city.toUpperCase()!=="TOPPENISH")return {...base,identity:{status:"not_found",source_ref},blockers:["demo_fixture_only"]};
 return {...base,identity:{status:"parcel_candidate",source_ref,parcel:{ASSESSOR_N:"12345678901",SITUS_ADDR:address.street,SITUS_CITY:address.city}},assessor:{characteristics:{status:"single_record_candidate",source_ref,records:[{YEAR_BLT:1972,MAIN_SQFT:1200,BSMT_SQFT:600}]},sales:{status:"recorded_transfer_candidates",source_ref,records:[{DOCUMENT_D:"2020-01-01"}]}},station_candidates:[],blockers:["synthetic_only","confirm_building_point","confirm_responding_station_and_rating_report"]};
}

function contactWorkspace(token,draft){
 const result=draft?`<h3>Review-only correspondence</h3><p>Unverified draft. Review the current policy facts, language, agency signature, recipients and approved channel before any contact.</p>${Object.entries(draft.drafts).map(([language,text])=>`<label>${language==="en"?"English":"Español"}<textarea readonly rows="5" lang="${esc(language)}" style="width:100%;box-sizing:border-box;font:inherit">${esc(text)}</textarea></label>`).join("")}<h4>Required review</h4><ul>${draft.required_fact_checks.map(check=>"<li>"+esc(check.replaceAll("_"," "))+"</li>").join("")}</ul><p>After actual contact, reconcile the outcome and account note. No message has been sent.</p>`:"";
 return `<section id="contact-workspace"><h2>Agency correspondence</h2><p>Prepare a neutral English/Spanish draft without entering any customer information.</p><form method="post" action="/contact-draft"><input type="hidden" name="token" value="${esc(token)}"><label>Purpose<select name="scenario"><option value="renewal_documents">Renewal documents</option><option value="cancellation_notice">Cancellation notice</option><option value="billing_review">Billing review</option><option value="quote_followup">Quote follow-up</option></select></label><label>Language<select name="language"><option value="both">English and Español</option><option value="en">English</option><option value="es">Español</option></select></label><label>Channel<select name="channel"><option value="email">Email</option><option value="sms">Text message</option><option value="spoken">Spoken review</option></select></label><button type="submit">Prepare review draft</button></form>${result}</section>`;
}
function parseContactForm(form){
 const keys=[...form.keys()];
 if(keys.length!==4||new Set(keys).size!==4||keys.some(k=>!["token","scenario","language","channel"].includes(k)))throw Error("invalid_contact_form");
 return prepareAgencyContactDraft({scenario:form.get("scenario"),language:form.get("language"),channel:form.get("channel")});
}
const QUEUE_FILTERS=Object.freeze(["all","urgent","account_note_required","evidence_conflict","not_prepared","prepared_declared","authorization_declared","action_declared","documentation_declared"]);
function parseQueueForm(form){
 const keys=[...form.keys()];
 if(keys.length!==3||new Set(keys).size!==3||keys.some(k=>!["token","snapshot","filter"].includes(k)))throw Error("invalid_queue_form");
 const filter=form.get("filter");
 if(!QUEUE_FILTERS.includes(filter))throw Error("invalid_queue_form");
 const review=reviewAgencyQueue(parseBoundedSnapshot(form.get("snapshot")));
 const rows=review.rows.filter(r=>filter==="all"||filter==="urgent"&&r.priority<=1||r.stage===filter);
 return {filter,as_of:review.as_of,counts:review.counts,total:review.rows.length,rows};
}
function parseBoundedSnapshot(raw){
 if(typeof raw!=="string"||Buffer.byteLength(raw)>20000)throw Error("invalid_queue_snapshot");
 const snapshot=JSON.parse(raw);
 if(!snapshot||typeof snapshot!=="object"||Array.isArray(snapshot)||Object.keys(snapshot).length!==3||
  Object.keys(snapshot).some(k=>!["tenant_ref","as_of","items"].includes(k))||!Array.isArray(snapshot.items)||snapshot.items.length>50)throw Error("invalid_queue_snapshot");
 return snapshot;
}
async function prepareSelectedTaskForm(form){
 const keys=[...form.keys()];
 if(keys.length!==3||new Set(keys).size!==3||keys.some(k=>!["token","snapshot","task_id"].includes(k)))throw Error("invalid_selected_task_form");
 const selection=await planSelectedAgencyTask(parseBoundedSnapshot(form.get("snapshot")),form.get("task_id"));
 if(selection.execution_authorized!==false||selection.worker_started!==false||selection.receipt_authentication_verified!==false)throw Error("unexpected_selected_task_authority");
 const receipt=selection.plan?.receipt;
 if(receipt&&(receipt.execution_authority_granted!==false||receipt.direct_specialist_dispatch_granted!==false))throw Error("unexpected_selected_task_authority");
 return {task_id:selection.task_id,stage:selection.stage,disposition:selection.disposition,held_count:receipt?.held_count??null,execution_gate_required_count:receipt?.execution_gate_required_count??null};
}
function selectedTaskWorkspace(token,selected){
 const result=selected?`<h3>Selected task review</h3><dl><dt>Task ID</dt><dd>${esc(selected.task_id)}</dd><dt>Declared stage</dt><dd>${esc(selected.stage.replaceAll("_"," "))}</dd><dt>Disposition</dt><dd>${esc(selected.disposition.replaceAll("_"," "))}</dd>${selected.held_count===null?"":`<dt>Plan holds</dt><dd>${esc(selected.held_count)}</dd><dt>Required execution gates</dt><dd>${esc(selected.execution_gate_required_count)}</dd>`}</dl><p>No execution authority or worker dispatch. Receipt authenticity remains unverified. ${selected.disposition==="reconcile_before_planning"?"Reconcile the declared evidence before preparing another plan.":"Review-only Systemia planning output; not a durable mission admission."}</p>`:"";
 return `<section id="selected-task-workspace"><h2>Prepare selected task plan</h2><p>Resubmit the original synthetic snapshot and an exact task ID. The snapshot must be no older than 15 minutes. A fresh plan is prepared only for eligible unprepared tasks. No customer data.</p><form method="post" action="/task-plan"><input type="hidden" name="token" value="${esc(token)}"><label>Original snapshot JSON<textarea name="snapshot" required maxlength="20000" rows="5" autocomplete="off" spellcheck="false" style="width:100%;box-sizing:border-box;font:inherit"></textarea></label><label>Selected opaque task ID<input name="task_id" required maxlength="96" autocomplete="off"></label><button type="submit">Prepare review-only plan</button></form>${result}</section>`;
}
function queueWorkspace(token,queue){
 const result=queue?`<h3>Queue review</h3><p>Snapshot time (UTC): ${esc(queue.as_of)} · Showing ${queue.rows.length} of ${queue.total} tasks. Priorities are relative to the supplied snapshot time, not a live clock.</p><p>Receipt authenticity and snapshot completeness are not verified. All tasks require human review; declared actions are not proven completed.</p><dl>${Object.entries(queue.counts).map(([stage,count])=>"<dt>"+esc(stage.replaceAll("_"," "))+"</dt><dd>"+esc(count)+"</dd>").join("")}</dl><div class="scroll"><table><thead><tr><th>Opaque task ID</th><th>Task</th><th>Priority (0 highest)</th><th>Due (UTC)</th><th>Declared stage</th><th>Next review</th></tr></thead><tbody>${queue.rows.map(r=>"<tr>"+[r.task_id,r.kind.replaceAll("_"," "),r.priority,r.due_at??"Not provided",r.stage.replaceAll("_"," "),r.next_review.replaceAll("_"," ")].map(v=>"<td>"+esc(v)+"</td>").join("")+"</tr>").join("")}</tbody></table></div>${queue.rows.length?"":"<p>No matching tasks.</p>"}<p>No tasks dispatched, no account updates and no external actions. The original snapshot is not echoed or saved. Resubmit it to change filters.</p>`:"";
 return `<section id="queue-workspace"><h2>Daily agency work queue</h2><p>Review a bounded, authorized opaque-reference snapshot through Raven. Until agency IT approves real-data use, supply synthetic references only. No names, policy numbers, messages or other customer details.</p><form method="post" action="/queue-review"><input type="hidden" name="token" value="${esc(token)}"><label>Snapshot JSON (maximum 50 tasks)<textarea name="snapshot" required maxlength="20000" rows="5" autocomplete="off" spellcheck="false" style="width:100%;box-sizing:border-box;font:inherit"></textarea></label><label>Review filter<select name="filter">${QUEUE_FILTERS.map(x=>`<option value="${esc(x)}"${queue?.filter===x?" selected":""}>${esc(x==="urgent"?"Urgent (priority 0–1)":x.replaceAll("_"," "))}</option>`).join("")}</select></label><button type="submit">Review queue</button></form>${result}</section>`;
}
function renderPage({token,live=false,report=null,error=null,contactDraft=null,queue=null,selectedTask=null}={}){
 const rows=report?reportRows(report):[],body=rows.map(r=>"<tr>"+[r.label,r.value,r.status,r.source,r.retrieved_at].map(x=>"<td>"+esc(x)+"</td>").join("")+"<td>"+esc([...(r.candidates??[]).map(String),r.notes].filter(Boolean).join(" | "))+"</td></tr>").join("");
 const blockers=Array.isArray(report?.blockers)?report.blockers.map(x=>"<li>"+esc(x)+"</li>").join(""):"";
 return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Evercraft Property Intelligence</title><style>body{font:16px system-ui;margin:0;background:#edf2f5;color:#183040}main{max-width:1000px;margin:auto;padding:24px}section{background:white;border:1px solid #d8e1e8;border-radius:12px;padding:20px;margin:16px 0}label{display:block;margin:10px 0}input,select,button{font:inherit;padding:9px;max-width:100%;box-sizing:border-box}input{width:100%}button{background:#174f57;color:white;border:0;border-radius:6px}table{border-collapse:collapse;width:100%;font-size:14px}td,th{padding:9px;text-align:left;border-bottom:1px solid #d8e1e8;overflow-wrap:anywhere}.scroll{overflow:auto}@media print{form{display:none}body{background:white}main{padding:0}section{border:0;padding:0}td,th{font-size:10px}}</style><main><h1>Evercraft Property Intelligence</h1><p>Yakima County research prototype · ${live?"Public civic fixtures only (not validated for production)":"Synthetic demo — no live data"}</p><section><form method="post" action="/research"><input type="hidden" name="token" value="${esc(token)}"><label>Street address<input name="street" required maxlength="50" placeholder="100 Synthetic Ave"></label><label>City<input name="city" required maxlength="40" placeholder="Toppenish"></label><details><summary>Optional independently checked building point override</summary><p>Leave blank to attempt exact county address and footprint matching. Manual coordinates are agent assertions and are not accepted for live civic fixture lookups.</p><label>11-digit parcel<input name="parcel"></label><label>Latitude<input name="latitude"></label><label>Longitude<input name="longitude"></label><label>Point evidence reference<input name="point_source" maxlength="300"></label><label>Point method<select name="point_method"><option value="">Select if provided</option><option value="building_rooftop">Building rooftop</option><option value="building_footprint">Building footprint</option><option value="field_verified">Field verified</option></select></label></details><button type="submit">Research property</button></form>${error?"<p role='alert'>"+esc(error)+"</p>":""}</section>${report?`<section><h2>Property evidence worksheet</h2><p>Research candidates only. Independently confirm all information before carrier use. No eligibility, binding or rating decision.</p><p>Print or save as PDF through your browser.</p><div class="scroll"><table><thead><tr><th>Field</th><th>Value</th><th>Status</th><th>Source</th><th>Retrieved</th><th>Additional evidence / limits</th></tr></thead><tbody>${body}</tbody></table></div><h3>Required follow-up</h3><ul>${blockers}</ul></section><section id="quote-workspace"><h2>Which system are you quoting in?</h2><p>Use the same dossier without repeating the address lookup. No carrier-specific template has been verified yet.</p><label>Quote system<select id="quote-system"><option value="">Choose a workflow</option><option value="general">General homeowners (illustrative)</option><option value="custom">Locally supplied quote template</option></select></label><label>Optional authorized local template (JSON)<input type="file" id="quote-profile-file" accept=".json,application/json"></label><details><summary>Template format and supported evidence keys</summary><p id="quote-field-keys"></p><pre id="quote-profile-example" style="white-space:pre-wrap;overflow-wrap:anywhere"></pre></details><p id="quote-status" role="status"></p><div id="quote-output"></div><noscript>Enable JavaScript to use the local quote workflow.</noscript><textarea id="dossier-data" hidden aria-hidden="true">${esc(JSON.stringify(makeDossier(report)))}</textarea><script type="module" src="/quote-ui.mjs"></script></section>`:""}${queueWorkspace(token,queue)}${selectedTaskWorkspace(token,selectedTask)}${contactWorkspace(token,contactDraft)}<small>No carrier integration. Do not enter policyholder names, policy numbers or customer identifiers. Local prototype, not a hosted agency service.</small></main></html>`;
}

function requestAllowed({host,origin,method,port}){const expected="127.0.0.1:"+port;return host===expected&&(method==="GET"||method==="POST"&&origin==="http://"+expected);}
export {parseInput,reportRows,renderPage,demoResearch,requestAllowed};
export function createAgencyConsole({port=8787,live=false,research=researchYakima}={}){
 if(!Number.isInteger(port)||port<1024||port>65535)throw Error("invalid_port");
 const token=randomBytes(32).toString("hex");let busy=false;
 const headers={"cache-control":"no-store","content-security-policy":"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'","x-content-type-options":"nosniff","referrer-policy":"no-referrer","cross-origin-resource-policy":"same-origin"};
 const deny=(res,status,message)=>{res.writeHead(status,{...headers,"content-type":"text/plain; charset=utf-8"});res.end(message);};
 const page=(res,status,opts={})=>{
  // No form token or rendered workspace on errors, even for wrong Host/Origin.
  if(status!==200)return deny(res,status,opts.error??"Request held.");
  res.writeHead(status,{...headers,"content-type":"text/html; charset=utf-8"});res.end(renderPage({token,live,...opts}));
 };
 const server=createServer(async(req,res)=>{
  if(!requestAllowed({host:req.headers.host,origin:req.headers.origin,method:req.method,port}))return page(res,403,{error:"Local same-origin access only."});
  if(req.method==="GET"&&req.url==="/")return page(res,200);
  if(req.method==="GET"&&["/quote-ui.mjs","/quote-workflow.mjs"].includes(req.url)){
   try{const body=readFileSync(new URL("."+req.url,import.meta.url));res.writeHead(200,{...headers,"content-type":"text/javascript; charset=utf-8"});return res.end(body);}
   catch{return page(res,500,{error:"Quote workflow unavailable."});}
  }
  if(req.method!=="POST"||!["/research","/contact-draft","/queue-review","/task-plan"].includes(req.url))return page(res,404,{error:"Not found."});
  if((req.headers["content-type"]??"").split(";")[0].trim().toLowerCase()!=="application/x-www-form-urlencoded")return page(res,415,{error:"Unsupported form type."});
  if(busy)return page(res,429,{error:"One lookup at a time."});
  busy=true;
  try{
   let size=0;const chunks=[];const maxBody=["/queue-review","/task-plan"].includes(req.url)?65536:4096;for await(const chunk of req){size+=chunk.length;if(size>maxBody){req.destroy();return;}chunks.push(chunk);}
   const form=new URLSearchParams(Buffer.concat(chunks).toString("utf8"));const provided=Buffer.from(form.get("token")??"");const expected=Buffer.from(token);
   if(provided.length!==expected.length||!timingSafeEqual(provided,expected))return page(res,403,{error:"Invalid request token."});
   if(req.url==="/contact-draft")return page(res,200,{contactDraft:parseContactForm(form)});
   if(req.url==="/queue-review")return page(res,200,{queue:parseQueueForm(form)});
   if(req.url==="/task-plan")return page(res,200,{selectedTask:await prepareSelectedTaskForm(form)});
   const input=parseInput(form);
   if(!live)return page(res,200,{report:demoResearch(input)});
   const result=await researchCivicFixture(input,research);
   if(result.hold)return page(res,result.hold.status,{error:result.hold.message});
   return page(res,200,{report:result.report});
  }catch{return page(res,400,{error:req.url==="/task-plan"?"Task plan held. Check the original snapshot, its freshness and the selected task ID.":req.url==="/queue-review"?"Queue could not be reviewed. Check the bounded opaque-reference snapshot and filter.":req.url==="/contact-draft"?"Draft could not be prepared. Select a supported purpose, language and channel.":"Lookup could not complete. Check the address or building evidence and retry."});}finally{busy=false;}
 });server.requestTimeout=30000;server.headersTimeout=10000;return server;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const port=8787;const live=process.argv.includes("--live");createAgencyConsole({port,live}).listen(port,"127.0.0.1",()=>console.log("Local property console: http://127.0.0.1:"+port+" ("+(live?"live":"synthetic")+")"));}
