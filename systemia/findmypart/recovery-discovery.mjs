// Public catalog identifiers only. An approved search adapter is injected by the owner runtime.
// No customer narrative, photos, addresses, credentials, purchases, or supplier messages.
const TRACKS=Object.freeze({
 original:'OEM original part authorized distributor',
 interchange:'OEM supersession replacement interchange compatibility',
 salvage:'used salvage donor refurbished remanufactured',
 repair:'manufacturer service manual rebuild repair kit',
 cad_fabrication:'dimensioned drawing STEP STL CAD license',
 engineered_substitute:'functional replacement technical specifications professional fabrication'
});
const validToken=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9 .-]{0,39}$/.test(v)&&!v.includes('..');
export function buildRecoveryQueries({manufacturer,partNumber}={}){
 if(!validToken(manufacturer)||!validToken(partNumber)||!/[0-9]/.test(partNumber))throw Error('reviewed_public_catalog_identity_required');
 const identity=manufacturer.trim()+' '+partNumber.trim();
 return Object.entries(TRACKS).map(([track,suffix])=>({track,query:identity+' '+suffix}));
}
export async function discoverRecoverySources(identity,{adapter,approvedProvider,maxPerTrack=5}={}){
 if(!adapter||typeof adapter.search!=='function'||approvedProvider?.approved!==true||typeof approvedProvider.id!=='string'||!approvedProvider.id||adapter.id!==approvedProvider.id)throw Error('approved_read_only_provider_required');
 if(!Number.isInteger(maxPerTrack)||maxPerTrack<1||maxPerTrack>10)throw Error('invalid_result_limit');
 const queries=buildRecoveryQueries(identity),results=[];
 for(const {track,query} of queries){
  const controller=new AbortController();
  let timer;
  try{
   const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('provider_timeout'))},8000)});
   const hits=await Promise.race([Promise.resolve().then(()=>adapter.search({query,limit:maxPerTrack,signal:controller.signal})),timeout]);
   if(!Array.isArray(hits))throw Error('invalid_provider_result');
   const sources=[];
   for(const hit of hits.slice(0,maxPerTrack)){
    try{
     const u=new URL(hit.url);
     if(u.protocol!=='https:'||u.username||u.password||u.port||!u.hostname.includes('.')||/^\d|^\[/.test(u.hostname)||/\.(local|localhost|internal|test)$/.test(u.hostname))continue;
     const title=typeof hit.title==='string'?hit.title.trim().slice(0,180):'';
     if(!title||sources.some(s=>s.url===u.href))continue;
     sources.push({url:u.href,title,fitment:'unverified',availability:'unknown',license:'unverified',requires_review:true});
    }catch{}
   }
   results.push({track,status:sources.length?'candidate_links':'no_accepted_results',sources});
  }catch{results.push({track,status:'provider_failed',sources:[]})}
  finally{clearTimeout(timer)}
 }
 return {schema:'evercraft.findmypart.discovery-receipt.v1',provider_id:approvedProvider.id,results,queries_attempted:results.length,all_tracks_addressed:true,
 source_count:results.reduce((n,r)=>n+r.sources.length,0),verified_fitment:false,verified_stock:false,download_authorized:false,purchase_authorized:false,requires_human_review:true};
}
