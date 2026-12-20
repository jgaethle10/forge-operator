import {createServer} from 'node:http';
import {randomUUID,timingSafeEqual} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync,mkdirSync,statSync,lstatSync,openSync,closeSync,renameSync,unlinkSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {assessDecisionReadiness} from './decision-lab-readiness.mjs';
import {planUniversityRevalidation} from './university-revalidation-plan.mjs';
import {indexUniversityEvidence} from './university-evidence-index.mjs';
import {indexAgentRecovery} from './agent-recovery-index.mjs';
import {buildHistoricalIndex} from './historical-index.mjs';
import {emptyBoard,parseArchive,importHistory,applyCommand} from './owned-state.mjs';

const [mode,...args]=process.argv.slice(2);
const dir=process.env.BOARDROOM_OWNED_STATE_DIR;
if(!dir||!isAbsolute(dir))throw Error('Set BOARDROOM_OWNED_STATE_DIR to an absolute, private directory outside the repository.');
mkdirSync(dir,{recursive:true,mode:0o700});
if(!lstatSync(dir).isDirectory()||(statSync(dir).mode&0o077))throw Error('State directory must be a private directory (0700).');
const file=join(dir,'boardroom.json'), lock=join(dir,'writer.lock');
if(existsSync(file)&&(!lstatSync(file).isFile()||(statSync(file).mode&0o077)))throw Error('State file must be private, regular file.');
const fd=openSync(lock,'wx',0o600);
writeFileSync(fd,String(process.pid));
let released=false;
function release(){if(released)return;released=true;closeSync(fd);unlinkSync(lock)}
process.on('exit',release);
process.on('SIGINT',()=>process.exit(0));process.on('SIGTERM',()=>process.exit(0));
let state=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):emptyBoard();
if(state.schema!=='evercraft.boardroom.owned.v1')throw Error('Unknown state schema');
function save(next){const tmp=join(dir,'boardroom-'+randomUUID()+'.tmp');try{writeFileSync(tmp,JSON.stringify(next),{mode:0o600,flag:'wx',flush:true});renameSync(tmp,file);state=next}catch(e){if(existsSync(tmp))unlinkSync(tmp);throw e}}
if(mode==='import'){
 if(!args.length)throw Error('Provide one or more local archive text exports.');
 let next=state,added=0;for(const path of args){const r=importHistory(next,parseArchive(readFileSync(path,'utf8')));next=r.state;added+=r.added}save(next);
 console.log(JSON.stringify({imported:added,total:Object.keys(state.history).length,liveInference:false}));process.exit(0);
}
if(mode==='index-agents'){
 if(!args.length)throw Error('Provide the full set of local agent archive text exports.');
 const archives=args.map(p=>{const st=lstatSync(p);if(!st.isFile()||(st.mode&0o077)||st.size>10000000)throw Error('Agent archives must be private regular files under 10 MB');return readFileSync(p,'utf8')});
 const index=indexAgentRecovery(archives);
 const previous=state.agentRecoveryIndex;
 if(previous&&(index.distinctRecords<previous.distinctRecords||previous.agents.some(p=>!index.agents.some(a=>a.id===p.id&&a.identityFiles>=p.identityFiles&&a.workArtifacts>=p.workArtifacts&&a.memoryRecords>=p.memoryRecords))))throw Error('Incomplete archive corpus; refusing smaller recovery index');
 if(JSON.stringify(previous)!==JSON.stringify(index))save({...state,agentRecoveryIndex:index});
 console.log(JSON.stringify({agents:index.agents.length,distinctRecords:index.distinctRecords,authority:index.authority}));process.exit(0);
}
if(mode==='index-university'){
 if(!args.length)throw Error('Provide the complete local University data archives.');
 const archives=args.map(p=>{const st=lstatSync(p);if(!st.isFile()||(st.mode&0o077)||st.size>10000000)throw Error('University archives must be private regular files under 10 MB');return readFileSync(p,'utf8')});
 const index=indexUniversityEvidence(archives),plan=planUniversityRevalidation(archives),previous=state.universityEvidenceIndex;
 if(previous&&(index.records<previous.records||previous.agents.some(p=>!index.agents.some(a=>a.id===p.id&&a.missions>=p.missions&&a.evaluations>=p.evaluations&&a.transcripts>=p.transcripts))))throw Error('Incomplete University archive corpus');
 if(JSON.stringify(previous)!==JSON.stringify(index)||JSON.stringify(state.universityRevalidationPlan)!==JSON.stringify(plan))save({...state,universityEvidenceIndex:index,universityRevalidationPlan:plan});
 console.log(JSON.stringify({agents:index.agents.length,records:index.records,unlinked:index.unlinked,authority:index.authority}));process.exit(0);
}
if(mode!=='serve')throw Error('Use import, index-agents, index-university or serve.');
const token=process.env.BOARDROOM_OWNED_ACCESS_TOKEN||'';
if(token.length<32)throw Error('Set a private access token of at least 32 characters.');
const port=Number(process.env.BOARDROOM_OWNED_PORT||8767);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid port');
const origin='http://127.0.0.1:'+port;
const html=readFileSync(fileURLToPath(new URL('./owned-chamber.html',import.meta.url)),'utf8');
const script=readFileSync(fileURLToPath(new URL('./owned-chamber.js',import.meta.url)),'utf8');
function answer(res,code,body,type='application/json; charset=utf-8'){
 res.writeHead(code,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"});
 res.end(type.startsWith('application/json')?JSON.stringify(body):body);
}
function auth(req){const a=Buffer.from(req.headers.authorization||''),b=Buffer.from('Bearer '+token);return a.length===b.length&&timingSafeEqual(a,b)}
async function body(req){let size=0;const chunks=[];for await(const c of req){size+=c.length;if(size>100000)throw Error('Request too large');chunks.push(c)}return JSON.parse(Buffer.concat(chunks).toString('utf8'))}
const server=createServer(async(req,res)=>{
 if(req.headers.host!=='127.0.0.1:'+port||(req.headers.origin&&req.headers.origin!==origin))return answer(res,403,{error:'Origin denied'});
 if(req.method==='GET'&&req.url==='/')return answer(res,200,html,'text/html; charset=utf-8');
 if(req.method==='GET'&&req.url==='/chamber.js')return answer(res,200,script,'text/javascript; charset=utf-8');
 if(!auth(req))return answer(res,401,{error:'Authentication required'});
 if(req.method==='GET'&&req.url==='/api/state')return answer(res,200,{...state,historicalIndex:buildHistoricalIndex(state.history)});
 if(req.method==='POST'&&req.url==='/api/readiness'){
  if(req.headers.origin!==origin||!String(req.headers['content-type']).startsWith('application/json'))return answer(res,403,{error:'Same-origin JSON required'});
  try{const input=await body(req);return answer(res,200,assessDecisionReadiness(input.report));}catch{return answer(res,400,{error:'Invalid report'});}
 }
 if(req.method==='POST'&&req.url==='/api/command'){
  if(req.headers.origin!==origin||!String(req.headers['content-type']).startsWith('application/json'))return answer(res,403,{error:'Same-origin JSON required'});
  try{const cmd=await body(req);const next=applyCommand(state,cmd);if(next!==state)save(next);return answer(res,200,{receipt:state.receipts[cmd.id],session:state.sessions[cmd.sessionId]})}
  catch{return answer(res,400,{error:'Command rejected; check inputs, session state or local storage.'})}
 }
 return answer(res,404,{error:'Not found'});
});
server.requestTimeout=15000;server.headersTimeout=10000;
server.listen(port,'127.0.0.1',()=>console.log('Private Boardroom chamber: '+origin+' (manual only, no live inference)'));
