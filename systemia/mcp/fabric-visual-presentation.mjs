// Deterministic, script-free presentation derived from an authorized catalog.
// No archived HTML/SVG, external links, payment actions or arbitrary markup.
import crypto from 'node:crypto';
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const slug=x=>typeof x==='string'&&/^[a-z0-9-]{1,96}$/.test(x);
const raster=x=>typeof x==='string'&&/^[a-z0-9-]{1,96}\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,159}\.(?:png|jpg|jpeg|webp)$/.test(x);
const escape=x=>x.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const html=(title,body)=>Buffer.from('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+escape(title)+'</title></head><body>'+body+'</body></html>\n','utf8');
export function projectVisualPresentation(catalogBytes,assets){
 if(!Buffer.isBuffer(catalogBytes)||catalogBytes.length>1024*1024||!Array.isArray(assets)||assets.length>256)throw Error('presentation_input_invalid');
 const c=JSON.parse(catalogBytes);
 if(c.schema!=='evercraft.visual-catalog-projection.v1'||c.publicationAuthority!==false||!Array.isArray(c.entries)||c.count!==c.entries.length||c.count>512)throw Error('presentation_input_invalid');
 const seen=new Set(),names=new Set(),bySlug=new Map();
 const entries=c.entries.map(e=>{
  if(!e||!slug(e.slug)||seen.has(e.slug)||!['evidence_story','commercial_campaign'].includes(e.kind)||typeof e.title!=='string'||!e.title.trim()||e.title.length>512||/[\u0000-\u001f\u007f]/.test(e.title))throw Error('presentation_entry_invalid');
  seen.add(e.slug);return {slug:e.slug,kind:e.kind,title:e.title};
 }).sort((a,b)=>a.slug<b.slug?-1:a.slug>b.slug?1:0);
 for(const a of assets){
  if(!a||!raster(a.path)||!digest(a.sha256)||names.has(a.path))throw Error('presentation_asset_invalid');
  names.add(a.path);
  const key=a.path.split('/')[0];
  if(!seen.has(key))throw Error('presentation_asset_unbound');
  if(!bySlug.has(key))bySlug.set(key,[]);
  bySlug.get(key).push(a.path);
 }
 const pages=new Map();
 const landing=html('Visual Desk','<main><h1>Visual Desk</h1><p>Recovered catalog preview</p><ul>'+entries.map(e=>'<li><a href="/visuals/'+e.slug+'/">'+escape(e.title)+'</a> ('+e.kind+')</li>').join('')+'</ul></main>');
 for(const p of ['/visuals','/visuals/','/visuals/index.html'])pages.set(p,landing);
 for(const e of entries){
  const images=(bySlug.get(e.slug)||[]).sort();
  const body='<main><nav><a href="/visuals/">Visual Desk</a></nav><h1>'+escape(e.title)+'</h1><p>'+e.kind+'</p>'+
   (images.length?images.map(p=>'<figure><img src="/visuals/'+p+'" alt="Authorized recovered image"><figcaption><a href="/visuals/'+p+'">Open image</a></figcaption></figure>').join(''):'<p>No authorized raster preview available.</p>')+'</main>';
  const data=html(e.title,body);
  pages.set('/visuals/'+e.slug+'/',data);pages.set('/visuals/'+e.slug+'/index.html',data);
 }
 let total=0;for(const b of pages.values()){total+=b.length;if(total>4*1024*1024)throw Error('presentation_budget_exceeded');}
 return pages;
}
export function visualPresentationDigest(pages){
 const entries=[...pages].map(([route,data])=>({route,bytes:data.length,sha256:sha(data)})).sort((a,b)=>a.route<b.route?-1:a.route>b.route?1:0);
 return sha(JSON.stringify({schema:'evercraft.visual-presentation-manifest.v1',entries}));
}
const fields=['schema','storeId','origin','sequence','fingerprint','presentationSha256','notBeforeMs','expiresAtMs'];
export function presentationGrantSigningBytes(body){
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==fields.length||fields.some(k=>!Object.hasOwn(body,k))||
 body.schema!=='evercraft.visual-presentation-grant.v1'||typeof body.storeId!=='string'||!/^[a-z0-9][a-z0-9._-]{0,127}$/.test(body.storeId)||
 !integer(body.sequence)||!digest(body.fingerprint)||!digest(body.presentationSha256)||!integer(body.notBeforeMs)||!integer(body.expiresAtMs)||
 body.expiresAtMs<=body.notBeforeMs||body.expiresAtMs-body.notBeforeMs>86400000)throw Error('presentation_grant_invalid');
 const u=new URL(body.origin);
 if(u.href!==body.origin||u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!u.pathname.endsWith('/visuals'))throw Error('presentation_grant_invalid');
 return Buffer.from(JSON.stringify(fields.map(k=>body[k])),'utf8');
}
