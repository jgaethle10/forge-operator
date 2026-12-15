// Read-only, bounded Visual Desk custody inventory. Not a release or authenticity proof.
// Run under exclusive custody of a quiescent, owner-controlled directory.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const sha=v=>crypto.createHash('sha256').update(v).digest('hex');
const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?
 Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,stable(x)])):v;
const nameOK=s=>typeof s==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,159}$/.test(s)&&s!=='.'&&s!=='..';
const slugOK=s=>typeof s==='string'&&/^[a-z0-9-]{1,96}$/.test(s);
const requiredStory=['feed','square','story','motionStage','graphicsPlan'];
const requiredCampaign=['feed','social','square','story','site','motion'];

export function inspectVisualCustody({stateDir,origin,ownerUid=process.getuid()}={}){
 const files=[],bundles=[],issues=[],indexEntries=[];
 let bytes=0;
 const result=()=>({schema:'evercraft.visual-custody-inventory.v1',ok:issues.length===0,
  files,bundles,issues,bytes,indexEntries:issues.length?[]:indexEntries,content_authenticity_verified:false,
  publication_authority:false,storage_mutated:false});
 const fail=code=>{throw Error(code);};
 try{
  if(typeof stateDir!=='string'||!path.isAbsolute(stateDir)||path.resolve(stateDir)!==stateDir||
    stateDir===path.parse(stateDir).root||fs.realpathSync(stateDir)!==stateDir)fail('root_unsafe');
  const rootStat=fs.lstatSync(stateDir);
  if(!rootStat.isDirectory()||rootStat.uid!==ownerUid||(rootStat.mode&0o7777)!==0o700)fail('root_unsafe');
  const parsed=new URL(origin);
  if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.search||parsed.hash||
    !parsed.pathname.endsWith('/visuals'))fail('origin_invalid');
  const base=parsed.href.replace(/\/$/,'');
  function read(relative){
   const file=path.join(stateDir,relative);
   const st=fs.lstatSync(file);
   if(!st.isFile()||st.nlink!==1||st.uid!==ownerUid||st.size>32*1024*1024||
      (st.mode&0o022)!==0)fail('file_unsafe');
   if(files.length>=4096||bytes+st.size>512*1024*1024)fail('inventory_limit');
   const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
   try{
    const before=fs.fstatSync(fd);
    if(before.dev!==st.dev||before.ino!==st.ino||before.size!==st.size)fail('file_changed');
    const data=Buffer.alloc(st.size);
    let offset=0;
    while(offset<data.length){
     const n=fs.readSync(fd,data,offset,data.length-offset,offset);
     if(n===0)fail('file_changed');
     offset+=n;
    }
    const after=fs.fstatSync(fd);
    if(after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs)fail('file_changed');
    bytes+=data.length;files.push({path:relative,bytes:data.length,sha256:sha(data)});
    return data;
   }finally{fs.closeSync(fd);}
  }
  const roots=fs.readdirSync(stateDir).sort();
  if(roots.length>512)fail('inventory_limit');
  for(const name of roots){
   if(!nameOK(name))fail('entry_unsafe');
   const st=fs.lstatSync(path.join(stateDir,name));
   if(name==='index.html'||name==='index.json'){read(name);continue;}
   if(!slugOK(name)||!st.isDirectory()||st.uid!==ownerUid||(st.mode&0o022)!==0)fail('entry_unsafe');
   const entries=fs.readdirSync(path.join(stateDir,name)).sort();
   if(entries.length>256)fail('inventory_limit');
   const data=new Map();
   for(const entry of entries){
    if(!nameOK(entry))fail('entry_unsafe');
    data.set(entry,read(name+'/'+entry));
   }
   function json(file){
    if(!data.has(file))fail('required_file_missing');
    try{return JSON.parse(data.get(file).toString('utf8'));}catch{fail('json_invalid');}
   }
   const manifest=json('manifest.json');
   const story=manifest?.schema==='evercraft.visual-story.manifest.v3';
   const campaign=manifest?.schema==='evercraft.commercial-visual.manifest.v1';
   if(!story&&!campaign)fail('manifest_schema_unsupported');
   const source=json(story?'story.json':'campaign.json');
   if(source?.schema!==(story?'evercraft.visual-story.v1':'evercraft.commercial-attention-campaign.v1')||
      source.slug!==name||manifest.slug!==name)fail('bundle_identity_mismatch');
   const {digest,...core}=source;
   if(!/^[a-f0-9]{64}$/.test(digest||'')||sha(JSON.stringify(stable(core)))!==digest||
     manifest[story?'storyDigest':'campaignDigest']!==digest)fail('source_digest_mismatch');
   if(story&&(!data.has('index.html')||manifest.canonicalUrl!==base+'/'+name+'/'))fail('story_route_mismatch');
   if(campaign&&manifest.publicationAuthority!==false)fail('publication_authority_invalid');
   const assets=manifest.assets;
   if(!assets||typeof assets!=='object'||Array.isArray(assets))fail('assets_invalid');
   for(const key of story?requiredStory:requiredCampaign){
    if(typeof assets[key]!=='string')fail('required_asset_missing');
   }
   const prefix=base+'/'+name+'/';
   function checkAssets(value,depth=0){
    if(depth>4)fail('assets_invalid');
    if(value===null)return;
    if(typeof value==='string'){
     if(!value.startsWith(prefix))fail('asset_origin_mismatch');
     const leaf=value.slice(prefix.length);
     if(!nameOK(leaf)||!data.has(leaf))fail('asset_missing_or_unsafe');
    }else if(value&&typeof value==='object'&&!Array.isArray(value)){
     for(const child of Object.values(value))checkAssets(child,depth+1);
    }else fail('assets_invalid');
   }
   checkAssets(assets);
   bundles.push({slug:name,kind:story?'story':'campaign',sourceDigest:digest,files:entries.length});
   // Derived exclusively from the validated source and local asset references.
   indexEntries.push({slug:name,title:story?String(source.title||''):String(source.product||'')+' • '+String(source.offer||''),
    canonicalUrl:story?manifest.canonicalUrl:assets.site,socialCardUrl:assets.feed,
    motionStageUrl:story?assets.motionStage:assets.motion,evidenceState:story?source.evidenceState:source.truthState,
    storyDigest:digest,publishedAt:story?source.publishedAt||null:null,kind:story?'evidence_story':'commercial_campaign',
    ...(campaign?{offerUrl:source.offerUrl}:{}),publicationAuthority:false});
  }
  if(roots.length&&(!roots.includes('index.html')||!roots.includes('index.json')))fail('root_index_missing');
 }catch(error){
  // Never expose filesystem paths or arbitrary input in a receipt.
  const code=String(error?.message||'');
  issues.push(/^[a-z_]+$/.test(code)?code:'custody_read_failed');
 }
 return result();
}
