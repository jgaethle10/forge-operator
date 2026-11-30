// Local invite-only pilot transport. Never expose this listener to WAN.
// No public ingress, no clock/admin HTTP routes, no background scheduler.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {districtScene} from './district-scene.mjs';
const MAX_BODY=4096;
const errors=new Set(['invalid_plot','plot_occupied','road_site_unavailable','town_site_unavailable','town_network_required','construction_capacity','founding_site_unavailable','fixed_earth_geography','civic_charter_required','charter_already_adopted','civic_site_unavailable','space_research_complete','space_technology_required','ark_already_launched','insufficient_population','expedition_site_unavailable','settlement_spacing','expedition_capacity','frontier_port_required','radius_limit','port_site_unavailable','invalid_delivery','freight_capacity','freight_route_unavailable','rail_site_unavailable','rail_disconnected','facility_site_unavailable','invalid_facility','facility_terrain','invalid_offer','offer_capacity','insufficient_goods','offer_unavailable','offer_authority_required','self_trade_denied','resource_capacity','invalid_governor','invalid_governor_duration','invalid_token','unauthorized','invalid_request_id','player_command_denied','request_id_conflict','revision_conflict','already_joined','world_capacity','invalid_name','name_taken','frontier_full','not_joined','action_already_used','invalid_coordinates','tile_unavailable','not_adjacent','insufficient_gold','pilot_revision_limit']);
const conflicts=new Set(['freight_capacity','freight_route_unavailable','offer_unavailable','resource_capacity','offer_capacity','request_id_conflict','revision_conflict','already_joined','name_taken','tile_unavailable','action_already_used','frontier_full','world_capacity','pilot_revision_limit']);
function send(res,status,obj){res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','cross-origin-resource-policy':'same-origin'});res.end(JSON.stringify(obj))}
async function body(req){
 if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw Error('content_type');
 let n=0;const chunks=[];for await(const chunk of req){n+=chunk.length;if(n>MAX_BODY)throw Error('body_limit');chunks.push(chunk)}
 let value;try{value=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{throw Error('invalid_json')}
 if(!value||Array.isArray(value)||typeof value!=='object')throw Error('invalid_json');return value;
}
function token(req){const m=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization||'');if(!m)throw Error('unauthorized');return m[1]}
export async function startLivingWorldPilot(store,{port=0,regionalEvidence=null}={}){
 if(!Number.isInteger(port)||port<0||port>65535)throw Error('invalid_port');
 let origin='';
 const server=createServer({requestTimeout:10000,headersTimeout:5000,maxHeaderSize:8192},async(req,res)=>{
  try{
   if(req.headers.host!==origin.slice(7)|| (req.headers.origin&&req.headers.origin!==origin))return send(res,403,{error:'origin_denied'});
   if(req.headers['sec-fetch-site']&& !['same-origin','none'].includes(req.headers['sec-fetch-site']))return send(res,403,{error:'cross_site_denied'});
   if(req.method==='GET'&&req.url==='/api/research-atlas')return send(res,200,JSON.parse(await readFile(new URL('./research-atlas.v1.json',import.meta.url),'utf8')));
   if(req.method==='GET'&&req.url==='/api/readiness')return send(res,200,{scenario:store.inspect().geography?.id||'fictional',regionalTerrain:regionalEvidence?.summary||{status:'not_configured'},researchAtlas:'read_only',clock:'owner_admitted_company_slot',space:'abstract_habitat',productionDeployment:false});
   if(req.method==='GET'&&req.url==='/terrain'&&!regionalEvidence)return send(res,404,{error:'regional_evidence_not_configured'});
   if(req.method==='GET'&&(req.url==='/'||req.url==='/atlas'||req.url==='/terrain')){
    let html=req.url==='/terrain'?regionalEvidence.html:await readFile(new URL(req.url==='/atlas'?'./research-atlas.html':'./living-world-pilot.html',import.meta.url),'utf8');
    if(req.url==='/')html=html.replace('/* DISTRICT_SCENE_SOURCE */',()=>districtScene.toString());
    res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",'x-content-type-options':'nosniff','referrer-policy':'no-referrer'});return res.end(html);
   }
   if(req.method==='GET'&&req.url==='/api/world')return send(res,200,store.inspect());
   if(req.method==='GET'&&req.url==='/api/player')return send(res,200,store.player(token(req)));
   if(req.method==='POST'&&req.url==='/api/action'){
    if(req.headers.origin!==origin)return send(res,403,{error:'origin_required'});
    const credential=token(req),v=await body(req);
    return send(res,200,store.command(credential,v.requestId,v.command));
   }
   return send(res,404,{error:'not_found'});
  }catch(e){
   const code=String(e.message);
   if(res.destroyed||res.headersSent)return;
   if(code==='unauthorized'||code==='invalid_token')return send(res,401,{error:'unauthorized'});
   if(code==='body_limit')return send(res,413,{error:code});
   if(conflicts.has(code))return send(res,409,{error:code});
   if(errors.has(code)||['content_type','invalid_json'].includes(code))return send(res,400,{error:code});
   return send(res,500,{error:'pilot_hold'});
  }
 });
 server.maxConnections=32;
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve)});
 origin='http://127.0.0.1:'+server.address().port;
 return {origin,close:()=>new Promise((resolve,reject)=>{server.close(e=>e?reject(e):resolve());server.closeIdleConnections()})};
}
