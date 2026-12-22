import {createSandbox} from './sandbox-model.mjs';
import {createPlanner,mockProvider} from './sandbox-planner.mjs';
const s=createSandbox(), el=id=>document.getElementById(id);
const planner=createPlanner({sandbox:s,provider:mockProvider});
let ticket=null,timer=null,generation=0,running=false;
function halt(){planner.cancel();generation++;running=false;if(timer!==null){clearTimeout(timer);timer=null;}ticket=null;}
function render(){const v=s.snapshot();if(!v.active&&running)halt();el('state').textContent=v.active?'Mock session active':'No active session';el('proposal').textContent='Pending: '+(v.pending??'none');el('progress').textContent='Applied steps: '+v.cursor+' / 4 · view '+v.frame;
el('opened').textContent=v.app.opened?'Yes':'No';el('title').textContent=v.app.title||'Not set';el('scroll').textContent=v.app.scroll+'%';el('finished').textContent=v.app.finished?'Yes':'No';
el('propose').disabled=!v.active||running;el('apply').disabled=!v.active||!ticket||running||!v.pending;el('run').disabled=!v.active||running||!!v.pending;el('stop').disabled=!v.active;el('takeover').disabled=!v.active;el('view').disabled=!v.active;
el('log').replaceChildren(...v.receipts.slice(-20).reverse().map(r=>{const li=document.createElement('li');li.textContent=r.status+' · '+r.kind+' · epoch '+r.epoch+' / view '+r.frame;return li;}));}
async function next(g){if(g!==generation||!running)return;const result=await planner.step();if(g!==generation||!running)return;if(result.status!=='proposed'){halt();render();return;}ticket=result.ticket;render();if(g!==generation||!running)return;timer=setTimeout(()=>{timer=null;if(g!==generation||!running)return;const status=s.commit(ticket);ticket=null;if(status!=='applied'){halt();render();return;}render();if(g===generation&&running)void next(g);},850);}
el('start').onclick=()=>{halt();s.start();render();};
el('propose').onclick=()=>{ticket=s.propose();render();};
el('apply').onclick=()=>{s.commit(ticket);ticket=null;render();};
el('run').onclick=()=>{if(running||s.snapshot().pending)return;running=true;render();void next(++generation);};
el('stop').onclick=()=>{halt();s.stop();render();};
el('takeover').onclick=()=>{halt();s.takeover();render();};
el('view').onclick=()=>{halt();s.changeView();render();};
window.addEventListener('pagehide',()=>{halt();s.stop();});
window.addEventListener('keydown',e=>{if(e.key==='Escape'){halt();s.stop();render();}});
render();
