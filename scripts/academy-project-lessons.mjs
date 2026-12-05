import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
export const targets=[["public/apps/evercraft-academy/start.html","engineer"],["public/apps/evercraft-academy/index.html","training"],["public/partners/index.html","partner"]];
export const catalogPath="docs/education/academy-evidence-lessons.v1.json";
const esc=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
export function render(c,a){return '<!-- academy-evidence-lessons:start -->\n<section id="evidence-lessons"'+(a==="partner"?' class="section wrap"':'')+' aria-labelledby="evidence-lessons-title"><h2 id="evidence-lessons-title">Learn from Evercraft’s build history</h2><p>Source-based practice previews. No credential, assignment, customer action or purchase. Media is planned, not yet rendered.</p>'+c.lessons.filter(l=>l.audiences.includes(a)).map(l=>`<details data-lesson-id="${esc(l.id)}" data-lesson-version="${esc(c.version)}"><summary><strong>${esc(l.title)}</strong> · ${l.minutes} min</summary><p>${esc(l.prerequisites)}</p><p><strong>Goal:</strong> ${esc(l.objective)}</p><p>${esc(l.explanation)}</p><p><strong>Try it:</strong></p><ol>${l.steps.map(s=>`<li>${esc(s)}</li>`).join("")}</ol><p><strong>Practice scenario:</strong> ${esc(l.scenario)}</p><p>${esc(l.question)}</p><details><summary>Reveal example answer</summary><p>${esc(l.answer)}</p><ul>${l.rubric.map(s=>`<li>${esc(s)}</li>`).join("")}</ul></details><details><summary>Read the planned narration</summary><p>${esc(l.narration)}</p></details><p><small>Source status: ${esc(l.source.limits)} Video and voice production pending.</small></p></details>`).join("\n")+"</section>\n<!-- academy-evidence-lessons:end -->";}
export function project(html,c,a){
 const rx=/<!-- academy-evidence-lessons:start -->[\s\S]*?<!-- academy-evidence-lessons:end -->/g;
 if([...html.matchAll(rx)].length!==1)throw Error('Expected exactly one lesson projection for '+a);
 return html.replace(rx,()=>render(c,a));
}
export function validate(c){
 if(c.schema!=='evercraft.academy.evidence-lessons.v1'||!c.version||!Array.isArray(c.lessons)||!c.lessons.length)throw Error('Invalid catalog');
 const ids=new Set();
 for(const l of c.lessons){
  if(!/^EC-[A-Z]+-[0-9]{3}$/.test(l.id)||ids.has(l.id))throw Error('Invalid/duplicate lesson id');
  ids.add(l.id);
  if(!Array.isArray(l.audiences)||!l.audiences.length||l.audiences.some(a=>!targets.some(t=>t[1]===a)))throw Error('Invalid audience '+l.id);
  if(!Number.isInteger(l.minutes)||l.minutes<1||l.minutes>60)throw Error('Invalid duration');
  if(!l.source?.grade||!l.source?.limits||!(l.source.path&&l.source.commit||l.source.url))throw Error('Missing provenance '+l.id);
  for(const k of ['title','objective','explanation','prerequisites','scenario','question','answer','narration'])if(typeof l[k]!=='string'||!l[k].trim())throw Error('Missing '+k+' '+l.id);
  for(const k of ['steps','rubric','shotPlan'])if(!Array.isArray(l[k])||!l[k].length||l[k].some(x=>typeof x!=='string'||!x.trim()))throw Error('Missing '+k+' '+l.id);
  if(l.media?.state!=='not_rendered'||l.media?.asset!==null||l.media?.approval!=='required')throw Error('Media requires separate approved integration '+l.id);
 }
 return c;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const mode=process.argv[2]||'--check';if(!['--check','--write'].includes(mode))throw Error('Use --check or --write');
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const c=validate(JSON.parse(read(catalogPath)));
 const plan=targets.map(([path,a])=>{const old=read(path);return {path,old,next:project(old,c,a)}});
 for(const p of plan){if(p.old===p.next)continue;if(mode==='--check'){console.error('Projection drift: '+p.path);process.exitCode=1;}else writeFileSync(new URL('../'+p.path,import.meta.url),p.next);}
}
