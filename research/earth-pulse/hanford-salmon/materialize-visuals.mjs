// Offline deterministic research chart candidate materializer. No scheduler, network, runtime admission or publication.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const hash=b=>createHash('sha256').update(b).digest('hex');
export function renderPacket(packet){
 if(packet?.schema!=="evercraft.research-visual-packet.v1"||packet.publicationAuthority!==false||packet.reviewState!=="candidate"||!Array.isArray(packet.cards)||packet.cards.length<1||packet.cards.length>24)throw Error("packet_not_candidate");
 const esc=v=>String(v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
 const safe=(v,n)=>typeof v==="string"&&v.trim()===v&&v.length>0&&v.length<=n&&!/[\x00-\x1f\x7f]/.test(v);
 const seen=new Set();
 const text=(x,y,s,size=30,fill="#e9f5f4",anchor="start")=>`<text x="${x}" y="${y}" font-family="Arial,sans-serif" font-size="${size}" fill="${fill}" text-anchor="${anchor}">${esc(s)}</text>`;
 function wrap(v,n){const lines=[];let s="";for(const w of v.split(" ")){if(w.length>n)throw Error("word_too_long");if(s&&s.length+1+w.length>n){lines.push(s);s=w}else s=s?s+" "+w:w}if(s)lines.push(s);return lines}
 return packet.cards.map(c=>{
  if(!/^[a-z0-9][a-z0-9-]{0,63}$/.test(c.id)||seen.has(c.id)||!["reported","observed","modeled","inferred","synthetic"].includes(c.evidenceState)||![undefined,"held","candidate"].includes(c.reviewState)||![["title",90],["hero",24],["subtitle",130],["note",200],["source",100],["unit",24]].every(([k,n])=>safe(c[k],n)))throw Error("card_invalid");
  seen.add(c.id);
  if(!Array.isArray(c.labels)||!Array.isArray(c.values)||c.values.length<2||c.values.length>12||c.labels.length!==c.values.length||c.labels.some(x=>!["string","number"].includes(typeof x)||!safe(String(x),16))||c.values.some(v=>typeof v!=="number"||!Number.isFinite(v)||v<0)||c.target!==undefined&&(!Number.isFinite(c.target)||c.target<0))throw Error("series_invalid");
  if(!Array.isArray(c.sourceRefs)||c.sourceRefs.length<1||c.sourceRefs.length>8||c.sourceRefs.some(s=>typeof s!=="string"||s.length>2048||!/^https:\/\/[a-z0-9.-]+(?:\/[^\s<>"\\]*)?$/i.test(s)))throw Error("source_invalid");
  const title=wrap(c.title,34),sub=wrap(c.subtitle,48),note=wrap(c.note,63);
  if(title.length>2||sub.length>3||note.length>4)throw Error("layout_overflow");
  const max=Math.max(...c.values,c.target??0,0.000001)*1.15,left=100,right=980,top=590,bottom=1000,step=(right-left)/c.values.length;
  let b=`<rect width="1080" height="1350" fill="#101e2a"/><rect x="48" y="48" width="984" height="1254" rx="24" fill="#142634" stroke="#355260"/>`;
  b+=text(80,132,"EVERCRAFT / EARTH PULSE",27,"#63d4c5")+text(1000,132,c.evidenceState.toUpperCase(),22,"#b4c6cc","end");
  title.forEach((s,i)=>b+=text(80,210+i*53,s,46));b+=text(80,385,c.hero,100,"#63d4c5");
  sub.forEach((s,i)=>b+=text(80,445+i*36,s,31));
  for(let i=0;i<=4;i++){const y=bottom-i*(bottom-top)/4;b+=`<path d="M${left} ${y}H${right}" stroke="#395361" stroke-width="1"/>`;}
  c.values.forEach((v,i)=>{const x=left+(i+.5)*step,y=bottom-v/max*(bottom-top);b+=`<rect x="${x-step*.3}" y="${y}" width="${step*.6}" height="${bottom-y}" rx="5" fill="${i===c.values.length-1?"#f39b7b":"#63d4c5"}"/>`+text(x,y-12,String(v),c.values.length>6?22:30,"#f4ffff","middle")+text(x,bottom+38,c.labels[i],c.values.length>6?20:25,"#b4c6cc","middle")});
  if(c.target!==undefined){const y=bottom-c.target/max*(bottom-top);b+=`<path d="M${left} ${y}H${right}" stroke="#f6d08b" stroke-width="3" stroke-dasharray="10 8"/>`+text(right,y+24,"target "+c.target,22,"#f6d08b","end")}
  b+=text(80,1080,"Unit: "+c.unit,23,"#b4c6cc");
  note.forEach((s,i)=>b+=text(80,1120+i*27,s,23,"#d1dfe3"));b+=text(80,1250,c.source,22,"#a9bbc3")+text(80,1280,"EDITORIAL REVIEW • NOT APPROVED FOR PUBLICATION",20,"#63d4c5");
  return {id:c.id,evidenceState:c.evidenceState,reviewState:c.reviewState??"candidate",sourceRefs:c.sourceRefs,svg:`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350"><title>${esc(c.title)}</title><desc>${esc(c.note)}</desc>${b}</svg>`};
 });
}
export function materialize(inputFile,outputDir){
 const raw=fs.readFileSync(inputFile);if(raw.length>128*1024)throw Error('packet_too_large');
 const assets=renderPacket(JSON.parse(raw.toString('utf8')));
 const root=path.resolve(outputDir);fs.mkdirSync(root,{mode:0o700});
 const rows=assets.map(({svg,...meta})=>{const file=meta.id+'.svg';fs.writeFileSync(path.join(root,file),svg,{flag:'wx',mode:0o600});return {...meta,file,bytes:Buffer.byteLength(svg),sha256:hash(svg)}});
 const manifest={schema:'evercraft.research-visual-candidate-index.v1',input_sha256:hash(raw),assets:rows,publicationAuthority:false,transportVerified:false,reviewState:'awaiting_independent_review'};
 fs.writeFileSync(path.join(root,'index.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600});return manifest;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv.length!==4)throw Error('usage: node materialize-visuals.mjs visual-data.json NEW_PRIVATE_DIR');
 console.log(JSON.stringify(materialize(process.argv[2],process.argv[3]),null,2));
}
