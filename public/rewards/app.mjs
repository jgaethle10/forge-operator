
import {markets,discover,addPassportStamp,merchantDraft,marketPostcard,passportPages} from './model.mjs';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n};
let demo=false,stamps=[];
for(const market of markets){const option=el('option',market.name);option.value=market.id;$('city').append(option)}
const motifs={
 orchard:'M8 60 Q26 27 55 58 Q83 24 112 60 M8 68 Q56 51 112 68 M36 49 V22 M36 27 Q18 14 20 29 Q24 36 36 33 M36 25 Q55 11 56 26 Q52 34 36 33 M87 21 A10 10 0 1 0 86.9 21',
 rain:'M9 65 H111 M20 65 V38 H43 V65 M46 65 V26 H64 V65 M68 65 V43 H94 V65 M14 20 Q23 10 32 20 Q42 13 51 21 M20 25 L16 31 M34 25 L30 31 M48 25 L44 31',
 coast:'M8 55 Q22 43 36 55 T64 55 T92 55 T114 55 M8 66 Q22 54 36 66 T64 66 T92 66 T114 66 M22 44 L39 17 L56 44 M46 44 L70 11 L94 44 M97 17 A8 8 0 1 0 96.9 17'
};
function renderPostcard(market){
 const data=marketPostcard(market),board=$('city-postcard');board.replaceChildren();
 if(!data){board.hidden=true;return}board.hidden=false;board.dataset.theme=data.theme;
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),line=document.createElementNS(ns,'path');
 svg.setAttribute('viewBox','0 0 120 80');svg.setAttribute('aria-hidden','true');
 line.setAttribute('d',motifs[data.motif]);line.setAttribute('fill','none');line.setAttribute('stroke','currentColor');line.setAttribute('stroke-width','2');line.setAttribute('stroke-linecap','round');line.setAttribute('stroke-linejoin','round');svg.append(line);
 const copy=el('div','');copy.append(el('small','ILLUSTRATED CITY THEME'),el('h3',data.title),el('p',data.note));board.append(svg,copy);
}
function render(){
 const market=$('city').value,category=$('category').value;
 $('demo').textContent=demo?'Exit sample neighborhood':'Explore the sample neighborhood';$('demo').setAttribute('aria-pressed',String(demo));
 $('mode').textContent=demo?'Fictional examples only. These are not participating businesses or real opportunities.':'No verified live merchant feed is connected. Nothing here awards points or activates offers.';
 $('prepare').disabled=!demo;
 renderPostcard(market);
 const rows=discover({market,category,demo});$('results').replaceChildren();
 if(!rows.length)$('results').append(el('p',demo?'No fictional examples match this filter.':'No verified participating listings are available in this preview.','muted'));
 for(const row of rows){
  const card=el('article','','card');card.append(el('small','FICTIONAL • '+row.category),el('h3',row.name),el('p',row.activity));
  const button=el('button',stamps.includes(row.id)?'Demo stamp collected':'Collect demo stamp');
  button.disabled=stamps.includes(row.id);
  button.addEventListener('click',()=>{stamps=addPassportStamp(stamps,{market,id:row.id,demo});render();$('stamps').focus()});
  card.append(button);$('results').append(card);
 }
 $('count').textContent=String(stamps.length);$('stamps').tabIndex=-1;$('stamps').replaceChildren(el('p',stamps.length?stamps.length+' fictional discovery stamps collected. No real visits recorded.':'Your demo passport is empty.','muted'));
 for(const page of passportPages(stamps,{demo})){
  const spread=el('section','','passport-page'),tray=el('div','','stamp-tray');
  spread.append(el('h3',page.name));
  for(const item of page.stamps){const ticket=el('div','','stamp-ticket'),stamp=el('span',item.symbol,'stamp');stamp.setAttribute('aria-hidden','true');ticket.append(stamp,el('small',item.label));tray.append(ticket)}
  spread.append(tray);$('stamps').append(spread)
 }
}
$('demo').addEventListener('click',()=>{demo=!demo;stamps=[];$('draft-status').textContent=demo?'No sample draft prepared.':'Enable demo mode to prepare a sample draft.';render()});
$('city').addEventListener('change',()=>{$('draft-status').textContent='Market changed. No sample draft prepared.';render()});
$('category').addEventListener('change',render);
$('draft-form').addEventListener('submit',e=>{e.preventDefault();const draft=merchantDraft({market:$('city').value,category:$('business-category').value,demo});$('draft-status').textContent=draft?'Sample draft prepared for '+$('city').selectedOptions[0].textContent+' / '+draft.category+'. Not submitted, published or activated.':'Demo is not enabled.'});
render();
