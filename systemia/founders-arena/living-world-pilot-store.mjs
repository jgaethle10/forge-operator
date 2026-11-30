// Invite-only pilot persistence. No HTTP listener, background timer or public ingress.
// Requires Node >=22.13 with node:sqlite. Store on an owned local disk, not a shared filesystem.
import {DatabaseSync} from 'node:sqlite';
import {randomBytes,createHash} from 'node:crypto';
import {lstatSync,openSync,closeSync,readFileSync} from 'node:fs';
import {createWorld,createEarthWorld,apply,publicSnapshot} from './living-world-core.mjs';
const fail=s=>{throw Error(s)};
const digest=s=>createHash('sha256').update(s).digest('hex');
const secret=()=>randomBytes(32).toString('hex');
const tokenHash=t=>{if(typeof t!=='string'||!/^[a-f0-9]{64}$/.test(t))fail('invalid_token');return digest(t)};
const requestKey=k=>{if(typeof k!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(k))fail('invalid_request_id');return k};
export function openPilot(path,{seed=42,scenario='fictional'}={}){
 if(!['fictional','earth'].includes(scenario))fail('invalid_scenario');
 if(typeof path!=='string'||!path||path===':memory:')fail('private_database_path_required');
 try{const fd=openSync(path,'wx',0o600);closeSync(fd)}catch(e){if(e.code!=='EEXIST')throw e}
 const st=lstatSync(path);if(!st.isFile()||st.isSymbolicLink()||(process.getuid&&st.uid!==process.getuid())||(st.mode&0o077))fail('private_database_required');
 const db=new DatabaseSync(path);
 try{
 db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL;');
 db.exec(`CREATE TABLE IF NOT EXISTS state(id INTEGER PRIMARY KEY CHECK(id=1), snapshot TEXT NOT NULL, digest TEXT NOT NULL, slot INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS invites(actor TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, revoked INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS receipts(actor TEXT NOT NULL, request_id TEXT NOT NULL, input_hash TEXT NOT NULL, result TEXT NOT NULL, PRIMARY KEY(actor,request_id));`);
 if(!db.prepare('SELECT id FROM state WHERE id=1').get()){
 const initial=JSON.stringify(scenario==='earth'?createEarthWorld(JSON.parse(readFileSync(new URL('./research-atlas.v1.json',import.meta.url),'utf8')),seed):createWorld(seed));
 db.prepare('INSERT OR IGNORE INTO state VALUES(1,?,?,-1)').run(initial,digest(initial));}
 const persisted=read().w;if((persisted.geography?.id==='earth-coastline-v1')!==(scenario==='earth'))fail('scenario_mismatch');
 function tx(fn){db.exec('BEGIN IMMEDIATE');try{const out=fn();db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}
 function read(){const r=db.prepare('SELECT * FROM state WHERE id=1').get();if(!r||digest(r.snapshot)!==r.digest)fail('snapshot_integrity');const w=JSON.parse(r.snapshot);if(w.schema!=='evercraft.founders-arena.living-world.v1'||!Number.isSafeInteger(w.revision)||!Number.isSafeInteger(r.slot))fail('snapshot_schema');return {w,slot:r.slot}}
 function commit(w,slot){if(w.revision>20000)fail('pilot_revision_limit');w.history=w.history.slice(-500);for(const p of Object.values(w.players)){p.gold=Math.min(p.gold,10000);p.food=Math.min(p.food,10000);p.timber=Math.min(p.timber??0,10000);p.ore=Math.min(p.ore??0,10000);p.iron=Math.min(p.iron??0,10000)}const raw=JSON.stringify(w);db.prepare('UPDATE state SET snapshot=?,digest=?,slot=? WHERE id=1').run(raw,digest(raw),slot)}
 function auth(token){const row=db.prepare('SELECT actor FROM invites WHERE token_hash=? AND revoked=0').get(tokenHash(token));if(!row)fail('unauthorized');return row.actor}
 function receipt(actor,id,input,fn){
  const h=digest(JSON.stringify(input));const prior=db.prepare('SELECT input_hash,result FROM receipts WHERE actor=? AND request_id=?').get(actor,id);
  if(prior){if(prior.input_hash!==h)fail('request_id_conflict');return {...JSON.parse(prior.result),duplicate:true}}
  const out=fn();db.prepare('INSERT INTO receipts VALUES(?,?,?,?)').run(actor,id,h,JSON.stringify(out));return {...out,duplicate:false};
 }
 function issueInvite(){return tx(()=>{if(db.prepare('SELECT count(*) AS n FROM invites').get().n>=128)fail('invite_capacity');const actor='p_'+randomBytes(12).toString('hex'),token=secret();db.prepare('INSERT INTO invites(actor,token_hash) VALUES(?,?)').run(actor,tokenHash(token));return {actor,token}})}
 function revoke(actor){return tx(()=>{if(typeof actor!=='string')fail('invalid_actor');const changed=db.prepare('UPDATE invites SET revoked=1 WHERE actor=? AND revoked=0').run(actor).changes===1;if(changed){const {w,slot}=read();let next=w;if(w.players[actor]?.governor?.mode&&w.players[actor].governor.mode!=='manual')next=apply(next,{type:'governor',mode:'manual',expectedRevision:next.revision},actor);for(const o of (next.offers||[]).filter(o=>o.seller===actor&&o.expires>next.tick))next=apply(next,{type:'cancel_offer',offerId:o.id,expectedRevision:next.revision},actor);if(next!==w)commit(next,slot)}return changed})}
 function command(token,requestId,input){return tx(()=>{
  const actor=auth(token);requestKey(requestId);
  if(!input||!['join','claim','governor','offer','buy','cancel_offer','build','expedition','survey','civic_charter','research_space','launch_ark'].includes(input.type))fail('player_command_denied');
  // Construct allowlisted commands; never accept browser-supplied actor or clock.
  const c=input.type==='join'?{type:'join',expectedRevision:input.expectedRevision,name:input.name,...(input.q!==undefined||input.r!==undefined?{q:input.q,r:input.r}:{})}:input.type==='governor'?{type:'governor',expectedRevision:input.expectedRevision,mode:input.mode,duration:input.duration}:['survey','civic_charter','research_space','launch_ark'].includes(input.type)?{type:input.type,expectedRevision:input.expectedRevision}:input.type==='expedition'?{type:'expedition',expectedRevision:input.expectedRevision,q:input.q,r:input.r}:input.type==='build'?{type:'build',expectedRevision:input.expectedRevision,q:input.q,r:input.r,facility:input.facility,...(input.plot!==undefined?{plot:input.plot}:{})}:input.type==='offer'?{type:'offer',expectedRevision:input.expectedRevision,goods:input.goods,quantity:input.quantity,price:input.price}:['buy','cancel_offer'].includes(input.type)?{type:input.type,expectedRevision:input.expectedRevision,offerId:input.offerId,...(input.type==='buy'&&input.delivery!==undefined?{delivery:input.delivery}:{})}:{type:'claim',expectedRevision:input.expectedRevision,q:input.q,r:input.r};
  return receipt(actor,requestId,c,()=>{const {w,slot}=read();if(c.type==='buy'){const o=(w.offers||[]).find(x=>x.id===c.offerId&&x.expires>w.tick);if(o&&!db.prepare('SELECT actor FROM invites WHERE actor=? AND revoked=0').get(o.seller))fail('offer_unavailable')}const n=apply(w,c,actor);commit(n,slot);return {revision:n.revision,tick:n.tick}});
 })}
 // Operator-only method. Systemia must establish admission and pass its real slot.
 // Monotonic slot high-water mark, no catch-up loop, no client clock input.
 function advanceAdmittedSlot(slot){return tx(()=>{
  if(!Number.isSafeInteger(slot)||slot<0)fail('invalid_slot');
  const r=read();if(slot<=r.slot)return {revision:r.w.revision,tick:r.w.tick,duplicate:true};
  const n=apply(r.w,{type:'advance',expectedRevision:r.w.revision},'world-clock');commit(n,slot);return {revision:n.revision,tick:n.tick,duplicate:false};
 })}
 function inspect(){const {w}=read();return publicSnapshot(w)}
 function player(token){const actor=auth(token);const {w}=read();const p=w.players[actor]??null;
  const recent=w.history.slice(-30);
  const claims=recent.flatMap(e=>(e.stewardship||[]).filter(a=>a.civilization===p?.name));
  const founded=recent.filter(e=>e.type==='join').length;
  const cargo=(w.shipments||[]).filter(s=>s.buyer===actor).length;
  const expeditions=(w.expeditions||[]).filter(e=>e.actor===actor).length;
  const trades=recent.filter(e=>e.type==='buy'&&(e.actor===actor||e.sellerName===p?.name)).length;
  const briefing=p?{scope:'recent_retained_events_not_since_last_login',text:p.name+' holds '+Object.values(w.tiles).filter(t=>t.owner===actor).length+' hexes at world tick '+w.tick+'. Treasury: '+p.gold+' gold. Food: '+p.food+'. Timber: '+(p.timber??0)+'. Ore: '+(p.ore??0)+'. Iron: '+(p.iron??0)+(p.civic?'. Population: '+p.civic.population+'. Wellbeing: '+p.civic.wellbeing+'/100':'')+(p.space?.habitat?'. Aster habitat population: '+p.space.habitat.population:'')+'. Active expeditions: '+expeditions+'. Incoming freight shipments: '+cargo+'. Recent recorded purchases and sales: '+trades+'. Recorded governor land claims in the latest '+recent.length+' events: '+claims.length+'. New civilizations in that window: '+founded+'.',narration_voice:'af_bella',audio_available:false}:null;
  return {revision:w.revision,tick:w.tick,civilization:p,briefing}
 }
 return {issueInvite,revoke,command,advanceAdmittedSlot,inspect,player,close:()=>db.close()};
 }catch(e){db.close();throw e}
}
