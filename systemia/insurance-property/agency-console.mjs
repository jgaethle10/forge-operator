// Local-only regional pilot console. No customer data persistence or carrier authority.
import {createServer} from "node:http";
import {randomBytes,timingSafeEqual} from "node:crypto";
import {pathToFileURL} from "node:url";
import {researchYakima} from "./yakima-research.mjs";
function esc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}

function parseInput(form){
 const street=form.get("street")?.trim(),city=form.get("city")?.trim();
 if(!street||street.length>50||!/^\d+\s[A-Za-z0-9 .#'/-]+$/.test(street)||!city||city.length>40||!/^[A-Za-z .'-]+$/.test(city))throw Error("invalid_address");
 const [parcel,lat,lon,source,method]=["parcel","latitude","longitude","point_source","point_method"].map(k=>form.get(k)?.trim()??"");
 if(![parcel,lat,lon,source,method].some(Boolean))return {address:{street,city}};
 const latitude=Number(lat),longitude=Number(lon);
 if(!/^\d{11}$/.test(parcel)||!lat||!lon||!source||source.length>300||!/^(building_rooftop|building_footprint|field_verified)$/.test(method)||!Number.isFinite(latitude)||!Number.isFinite(longitude)||latitude<45.8||latitude>47.2||longitude< -122||longitude> -119.5)throw Error("invalid_building_point");
 return {address:{street,city},point:{parcel_number:parcel,latitude,longitude,source_ref:source,method}};
}

function reportRows(r){
 if(r?.schema!=="evercraft.insurance.yakima-research.v1"||!Number.isFinite(Date.parse(r.retrieved_at)))throw Error("invalid_research_response");
 const rows=[], add=(label,value,status,source)=>rows.push({label,value:typeof value==="string"||typeof value==="number"?String(value):"Not established",status:typeof status==="string"?status:"not_researched",source:typeof source==="string"?source:"Not available",retrieved_at:r.retrieved_at});
 const i=r.identity;add("Parcel candidate",i?.status==="parcel_candidate"?i.parcel?.ASSESSOR_N:null,i?.status,i?.source_ref);
 if(i?.status!=="parcel_candidate")return rows;
 add("Recorded situs",[i.parcel?.SITUS_ADDR,i.parcel?.SITUS_CITY,i.parcel?.SITUS_ZIP].filter(x=>typeof x==="string").join(", ")||null,i.status,i.source_ref);
 const bp=r.building_point;
 add("Building location candidate",bp?.point?bp.point.latitude+", "+bp.point.longitude:null,bp?.status,bp?.point?.source_ref??bp?.source_ref);
 const c=r.assessor?.characteristics,rec=c?.status==="single_record_candidate"&&c.records?.length===1?c.records[0]:null;
 for(const [label,key] of [["Recorded construction year","YEAR_BLT"],["Effective year","EFF_YEAR"],["Main floor square feet","MAIN_SQFT"],["Upper floor square feet","UPPR_SQFT"],["Basement square feet","BSMT_SQFT"],["Finished basement square feet","FN_BSMT_SQ"],["Building style","BLD_STYLE"]])add(label,rec?.[key],c?.status,c?.source_ref);
 const s=r.assessor?.sales;add("Recorded transfers (not confirmed purchase date)",s?.status==="recorded_transfer_candidates"?s.records?.map(x=>typeof x.DOCUMENT_D==="number"?new Date(x.DOCUMENT_D).toJSON():typeof x.DOCUMENT_D==="string"?x.DOCUMENT_D:null).filter(Boolean).join("; ")||null:null,s?.status,s?.source_ref);
 const d=r.fire_district,h=r.hydrants,f=r.flood,w=r.wildfire;
 add("Mapped fire district",d?.status==="district_candidate"?d.district?.name:null,d?.status,d?.source_ref);
 for(const x of (Array.isArray(r.station_candidates)?r.station_candidates:[]))add("Listed station candidate (not responding assignment)",[x.name,x.address].filter(y=>typeof y==="string").join(" | "),"directory_candidate",x.source_ref);
 add("Responding station and road mileage",null,"requires_independent_confirmation",null);
 add("Nearest mapped hydrant, straight-line feet",h?.status==="mapped_candidate"?h.nearest_mapped_distance_feet:null,h?.status,h?.source_ref);
 add("FEMA mapped flood zone",f?.flood_lookup?.status==="mapped_single_zone"&&f.fields?.flood_zone?.status==="documented"?f.fields.flood_zone.value:null,f?.flood_lookup?.status,f?.flood_lookup?.context?.source_ref);
 add("DNR neighborhood wildfire context (not property risk)",w?.status==="neighborhood_context"?w.neighborhood?.hazard_rating:null,w?.status,w?.source_ref);
 add("Protection class",null,"licensed_rating_report_required",null);return rows;
}

function demoResearch({address}){
 const base={schema:"evercraft.insurance.yakima-research.v1",retrieved_at:"2026-12-22T00:00:00.000Z"},source_ref="synthetic:demo";
 if(address.street.toUpperCase()!=="100 SYNTHETIC AVE"||address.city.toUpperCase()!=="TOPPENISH")return {...base,identity:{status:"not_found",source_ref},blockers:["demo_fixture_only"]};
 return {...base,identity:{status:"parcel_candidate",source_ref,parcel:{ASSESSOR_N:"12345678901",SITUS_ADDR:address.street,SITUS_CITY:address.city}},assessor:{characteristics:{status:"single_record_candidate",source_ref,records:[{YEAR_BLT:1972,MAIN_SQFT:1200,BSMT_SQFT:600}]},sales:{status:"recorded_transfer_candidates",source_ref,records:[{DOCUMENT_D:"2020-01-01"}]}},station_candidates:[],blockers:["synthetic_only","confirm_building_point","confirm_responding_station_and_rating_report"]};
}

function renderPage({token,live=false,report=null,error=null}={}){
 const rows=report?reportRows(report):[],body=rows.map(r=>"<tr>"+[r.label,r.value,r.status,r.source,r.retrieved_at].map(x=>"<td>"+esc(x)+"</td>").join("")+"</tr>").join("");
 const blockers=Array.isArray(report?.blockers)?report.blockers.map(x=>"<li>"+esc(x)+"</li>").join(""):"";
 return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Evercraft Property Intelligence</title><style>body{font:16px system-ui;margin:0;background:#edf2f5;color:#183040}main{max-width:1000px;margin:auto;padding:24px}section{background:white;border:1px solid #d8e1e8;border-radius:12px;padding:20px;margin:16px 0}label{display:block;margin:10px 0}input,select,button{font:inherit;padding:9px;max-width:100%;box-sizing:border-box}input{width:100%}button{background:#174f57;color:white;border:0;border-radius:6px}table{border-collapse:collapse;width:100%;font-size:14px}td,th{padding:9px;text-align:left;border-bottom:1px solid #d8e1e8;overflow-wrap:anywhere}.scroll{overflow:auto}@media print{form{display:none}body{background:white}main{padding:0}section{border:0;padding:0}td,th{font-size:10px}}</style><main><h1>Evercraft Property Intelligence</h1><p>Yakima County research prototype · ${live?"Live lookup (not validated for production)":"Synthetic demo — no live data"}</p><section><form method="post" action="/research"><input type="hidden" name="token" value="${esc(token)}"><label>Street address<input name="street" required maxlength="50" placeholder="100 Synthetic Ave"></label><label>City<input name="city" required maxlength="40" placeholder="Toppenish"></label><details><summary>Optional independently checked building point override</summary><p>Leave blank to attempt exact county address and footprint matching. All resulting points require independent review; manual coordinates are agent assertions.</p><label>11-digit parcel<input name="parcel"></label><label>Latitude<input name="latitude"></label><label>Longitude<input name="longitude"></label><label>Point evidence reference<input name="point_source" maxlength="300"></label><label>Point method<select name="point_method"><option value="">Select if provided</option><option value="building_rooftop">Building rooftop</option><option value="building_footprint">Building footprint</option><option value="field_verified">Field verified</option></select></label></details><button type="submit">Research property</button></form>${error?"<p role='alert'>"+esc(error)+"</p>":""}</section>${report?`<section><h2>Property evidence worksheet</h2><p>Research candidates only. Independently confirm all information before carrier use. No eligibility, binding or rating decision.</p><p>Print or save as PDF through your browser.</p><div class="scroll"><table><thead><tr><th>Field</th><th>Value</th><th>Status</th><th>Source</th><th>Retrieved</th></tr></thead><tbody>${body}</tbody></table></div><h3>Required follow-up</h3><ul>${blockers}</ul></section>`:""}<small>No carrier integration. Do not enter policyholder names, policy numbers or customer identifiers. Local prototype, not a hosted agency service.</small></main></html>`;
}

function requestAllowed({host,origin,method,port}){const expected="127.0.0.1:"+port;return host===expected&&(method==="GET"||method==="POST"&&origin==="http://"+expected);}
export {parseInput,reportRows,renderPage,demoResearch,requestAllowed};
export function createAgencyConsole({port=8787,live=false,research=researchYakima}={}){
 if(!Number.isInteger(port)||port<1024||port>65535)throw Error("invalid_port");
 const token=randomBytes(32).toString("hex");let busy=false;
 const page=(res,status,opts={})=>{res.writeHead(status,{"content-type":"text/html; charset=utf-8","cache-control":"no-store","content-security-policy":"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'","x-content-type-options":"nosniff","referrer-policy":"no-referrer"});res.end(renderPage({token,live,...opts}));};
 const server=createServer(async(req,res)=>{
  if(!requestAllowed({host:req.headers.host,origin:req.headers.origin,method:req.method,port}))return page(res,403,{error:"Local same-origin access only."});
  if(req.method==="GET"&&req.url==="/")return page(res,200);
  if(req.method!=="POST"||req.url!=="/research")return page(res,404,{error:"Not found."});
  if((req.headers["content-type"]??"").split(";")[0].trim().toLowerCase()!=="application/x-www-form-urlencoded")return page(res,415,{error:"Unsupported form type."});
  if(busy)return page(res,429,{error:"One lookup at a time."});
  busy=true;
  try{
   let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>4096){req.destroy();return;}chunks.push(chunk);}
   const form=new URLSearchParams(Buffer.concat(chunks).toString("utf8"));const provided=Buffer.from(form.get("token")??"");const expected=Buffer.from(token);
   if(provided.length!==expected.length||!timingSafeEqual(provided,expected))return page(res,403,{error:"Invalid request token."});
   const input=parseInput(form);const report=live?await research(input):demoResearch(input);return page(res,200,{report});
  }catch{return page(res,400,{error:"Lookup could not complete. Check the address or building evidence and retry."});}finally{busy=false;}
 });server.requestTimeout=30000;server.headersTimeout=10000;return server;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const port=8787;const live=process.argv.includes("--live");createAgencyConsole({port,live}).listen(port,"127.0.0.1",()=>console.log("Local property console: http://127.0.0.1:"+port+" ("+(live?"live":"synthetic")+")"));}
