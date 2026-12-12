const $=id=>document.getElementById(id);let token='',state,selected='';
function el(tag,text){const x=document.createElement(tag);x.textContent=text??'';return x}
function options(node,items,value){node.replaceChildren(...items.map(([id,label])=>{const o=el('option',label);o.value=id;return o}));if(items.some(([id])=>id===value))node.value=value}
async function request(path,cmd){const r=await fetch(path,{method:cmd?'POST':'GET',headers:{authorization:'Bearer '+token,...(cmd?{'content-type':'application/json'}:{})},...(cmd?{body:JSON.stringify(cmd)}:{})});if(!r.ok)throw Error('Request failed ('+r.status+')');return r.json()}
function command(action,extra){return request('/api/command',{id:crypto.randomUUID(),sessionId:selected,action,...extra})}
async function refresh(){state=await request('/api/state');render()}
function historical(type){return Object.values(state.history).filter(x=>x.entity===type).map(x=>x.record)}
function render(){
 const seats=historical('BoardSeat');$('seats').replaceChildren(...seats.map(s=>{const card=el('div');card.className='seat';card.append(el('strong',s.name),el('p',s.role_description||s.role_key),el('small','Historical model: '+(s.model||'unspecified')));return card}));
 $('counts').textContent=Object.keys(state.history).length+' archived records · '+Object.keys(state.sessions).length+' new sessions';
 if(!$('newseats').value)$('newseats').value=seats.map(s=>s.name+' | '+(s.role_key||'Advisor')).join('\n')||'Chief of Staff | Strategy\nContrarian | Risk';
 const ss=Object.values(state.sessions);if(!ss.some(s=>s.id===selected))selected=ss[0]?.id||'';
 options($('sessions'),ss.map(s=>[s.id,s.title]),selected);renderSession();
 const types=[...new Set(Object.values(state.history).map(x=>x.entity))].sort();options($('types'),types.map(t=>[t,t+' ('+historical(t).length+')']),$('types').value);renderHistory();renderDossiers();renderAgentDossiers();
}
function renderSession(){const s=state.sessions[selected];$('session').replaceChildren();$('record').hidden=!s||s.status!=='open';$('tasks').hidden=!s||s.status!=='pending_approval';if(!s)return;$('session').append(el('h3',s.title),el('p',s.question),el('p',s.status));options($('seat'),s.seats.map(x=>[x.id,x.name]),$('seat').value);for(const m of s.messages){const d=el('details');d.append(el('summary',(s.seats.find(x=>x.id===m.seatId)?.name||m.seatId)+' · '+m.phase+' · manual/unverified'),el('pre',m.text));$('session').append(d)}if(s.decision)$('session').append(el('h3','Pending approval'),el('pre',JSON.stringify(s.decision,null,2)));for(const t of s.tasks)$('session').append(el('p',t.title+' · proposed, not executed'))}
function renderAgentDossiers(){
 const box=$('agent-dossiers');const idx=state.agentRecoveryIndex;
 box.replaceChildren();
 const university=state.universityEvidenceIndex;
 const ids=new Set([...(idx?.agents??[]).map(a=>a.id),...(university?.agents??[]).map(a=>a.id)]);
 if(!ids.size){box.append(el('p','No local agent or University archive index imported.'));return}
 for(const id of ids){const a=idx?.agents.find(x=>x.id===id)??{id,name:'University-only historical identity',identityFiles:0,workArtifacts:0,memoryRecords:0};const card=el('div');card.className='seat';card.append(el('strong',a.name),el('p',a.identityFiles+' identity/configuration files · '+a.workArtifacts+' working artifacts · '+a.memoryRecords+' memory records'),el('small','Historical evidence only · live identity not verified'));const u=university?.agents.find(x=>x.id===a.id);if(u){card.append(el('p',u.missions+' missions · '+u.evaluations+' evaluations · '+u.transcripts+' transcript events'),el('p','Historical competency evidence: '+u.competencies.revoked+' revoked · '+u.competencies.provisional+' provisional · '+u.competencies.other+' other'),el('small','No current competency or execution authority established'))}else card.append(el('small','No linked University evidence imported'));const plan=state.universityRevalidationPlan?.agents.find(x=>x.id===a.id);if(plan){card.append(el('p','Proposed training: '+plan.priority.replaceAll('_',' ')),el('p','Focus: '+(plan.focus.map(x=>x.replaceAll('_',' ')).join(', ')||'baseline review')),el('small',plan.retestsRequested+' historical retest requests · '+plan.retestPairs+' linked prior retest pairs · not dispatched'))}box.append(card)}
}
function renderDossiers(){
 const idx=state.historicalIndex;if(!idx)return;
 const box=$('dossiers');box.replaceChildren(el('p',idx.sessions.length+' historical sessions · '+idx.discussions.length+' discussions · '+idx.unlinked.length+' unresolved required references · '+idx.missingOptional.length+' absent optional references'));
 function dossier(type,entry,relations){const record=state.history[type+':'+entry.id]?.record;const d=el('details');d.append(el('summary',record?.title||entry.id),el('pre',JSON.stringify(record,null,2)));for(const [field,childType] of relations){const ids=entry[field]||[];if(!ids.length)continue;d.append(el('h3',field+' ('+ids.length+')'));for(const id of ids){const child=state.history[childType+':'+id]?.record;const sub=el('details');sub.append(el('summary',child?.title||child?.seat_name||child?.status||id),el('pre',JSON.stringify(child,null,2)));d.append(sub)}}return d}
 for(const s of idx.sessions)box.append(dossier('BoardSession',s,[['messages','BoardMessage'],['decisions','BoardDecision'],['tasks','BoardTask'],['runs','BoardRunRequest'],['briefings','DailyBriefing']]));
 for(const d of idx.discussions)box.append(dossier('Discussion',d,[['responses','ModelResponse']]));
}
function renderHistory(){$('history').replaceChildren(...historical($('types').value).map(r=>{const d=el('details');d.append(el('summary',r.title||r.name||r.subject||r.id),el('pre',JSON.stringify(r,null,2)));return d}))}
function bind(id,fn){$(id).addEventListener('click',async()=>{ $('error').textContent='';try{await fn()}catch(e){$('error').textContent=e.message}})}
bind('unlock',async()=>{token=$('token').value;await refresh();$('token').value='';$('login').hidden=true;$('workspace').hidden=false});
bind('create',async()=>{selected=crypto.randomUUID();const seats=$('newseats').value.split('\n').filter(s=>s.trim()).map(s=>{const [name,...r]=s.split('|');return{id:crypto.randomUUID(),name:name.trim(),role:r.join('|').trim()||'Advisor'}});await command('create',{title:$('title').value,question:$('question').value,seats});await refresh()});
bind('add',async()=>{await command('record',{seatId:$('seat').value,phase:$('phase').value,reportedModel:$('model').value,text:$('message').value});$('message').value='';await refresh()});
bind('decide',async()=>{await command('decision',{recommendation:$('recommendation').value,dissent:$('dissent').value,nextTest:$('nexttest').value});await refresh()});
bind('addtask',async()=>{await command('task',{title:$('task').value});$('task').value='';await refresh()});
$('sessions').onchange=()=>{selected=$('sessions').value;renderSession()};$('types').onchange=renderHistory;

bind('review',async()=>{const report=JSON.parse($('reviewjson').value);const r=await request('/api/readiness',{report});$('reviewresult').textContent=JSON.stringify(r,null,2)});
