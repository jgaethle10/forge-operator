const archiveTypes=["BoardProfile","BoardSeat","BoardSession","BoardMessage","BoardDecision","BoardMemory","BoardTask","BoardRunRequest","BoardContinuityLink","BoardContinuityOutbox","ModelSeat","Discussion","ModelResponse","Decision","CompanyContext","DailyBriefing","ExecutiveAction","ExecutiveDecision","ExecutiveMetrics","Opportunity"];
function copy(value){return JSON.parse(JSON.stringify(value))}

function emptyBoard(){return {schema:"evercraft.boardroom.owned.v1",history:{},sessions:{},receipts:{}}}

function keyValid(value){return typeof value==="string"&&/^[A-Za-z0-9_-]{1,100}$/.test(value)&&!["__proto__","constructor","prototype"].includes(value)}

function requireText(value,max){if(typeof value!=="string"||!value.trim()||value.length>max)throw new Error("Invalid or missing text");return value.trim()}

function parseArchive(text){
 const lines=text.replace(/^\uFEFF/,"").trim().split(/\r?\n/).map(JSON.parse);
 const head=lines.shift();if(head?.schema!=="evercraft.boardroom-data-capture.v1"||!head.counts||!Array.isArray(head.held))throw Error("Invalid archive header");
 const counts={};const keys=new Set();
 for(const item of lines){if(!archiveTypes.includes(item.entity)||!keyValid(item.record?.id)||item.entity==="BoardContinuityOutbox")throw Error("Invalid or held archive row");const key=item.entity+":"+item.record.id;if(keys.has(key))throw Error("Duplicate archive row");keys.add(key);counts[item.entity]=(counts[item.entity]||0)+1;}
 for(const [entity,n] of Object.entries(head.counts)){if(!archiveTypes.includes(entity)||!Number.isInteger(n)||n<0||n!==(counts[entity]||0)+head.held.filter(h=>h.entity===entity).length)throw Error("Archive count mismatch: "+entity);}
 for(const entity of Object.keys(counts))if(!Object.hasOwn(head.counts,entity))throw Error("Unlisted archive entity");
 return lines;
}

function importHistory(state,rows){
 const out=copy(state);let added=0;for(const item of rows){const key=item.entity+":"+item.record.id;if(Object.hasOwn(out.history,key)){if(JSON.stringify(out.history[key])!==JSON.stringify(item))throw Error("Historical record conflict: "+key);continue}out.history[key]=copy(item);added++}return {state:out,added};
}

function applyCommand(state,cmd){
 if(!keyValid(cmd?.id)||!keyValid(cmd?.sessionId))throw Error("Invalid command identity");
 const previous=state.receipts[cmd.id];if(previous){if(JSON.stringify(previous.command)!==JSON.stringify(cmd))throw Error("Idempotency conflict");return state}
 const out=copy(state);let s=out.sessions[cmd.sessionId];
 if(cmd.action==="create"){if(s)throw Error("Session already exists");const seats=cmd.seats;if(!Array.isArray(seats)||seats.length<1||seats.length>20||new Set(seats.map(x=>x.id)).size!==seats.length||seats.some(x=>!keyValid(x.id)))throw Error("Invalid seats");out.sessions[cmd.sessionId]={id:cmd.sessionId,title:requireText(cmd.title,200),question:requireText(cmd.question,4000),seats:seats.map(x=>({id:x.id,name:requireText(x.name,120),role:requireText(x.role,500)})),messages:[],decision:null,tasks:[],status:"open"}}
 else {if(!s)throw Error("Unknown session");
 if(cmd.action==="record"){if(s.status!=="open")throw Error("Session is sealed");if(!s.seats.some(x=>x.id===cmd.seatId)||!["independent","critique","dissent"].includes(cmd.phase))throw Error("Unknown seat or phase");s.messages.push({id:cmd.id,seatId:cmd.seatId,phase:cmd.phase,text:requireText(cmd.text,16000),provenance:"manual_unverified",reportedModel:typeof cmd.reportedModel==="string"?cmd.reportedModel.slice(0,120):null})}
 else if(cmd.action==="decision"){if(s.status!=="open"||!s.messages.length)throw Error("Evidence required; session must be open");s.decision={id:cmd.id,recommendation:requireText(cmd.recommendation,16000),dissent:requireText(cmd.dissent,16000),nextTest:requireText(cmd.nextTest,4000),evidenceIds:s.messages.map(x=>x.id),status:"pending_approval",provenance:"manual_unverified"};s.status="pending_approval"}
 else if(cmd.action==="task"){if(s.status!=="pending_approval")throw Error("Decision required");s.tasks.push({id:cmd.id,title:requireText(cmd.title,500),status:"proposed_requires_approval"})}
 else throw Error("Unsupported action: no execution or approval authority");
 }
 out.receipts[cmd.id]={command:copy(cmd),status:"recorded_no_execution"};return out;
}
export {emptyBoard,parseArchive,importHistory,applyCommand};
