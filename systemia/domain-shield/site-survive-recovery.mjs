// SiteSurvive: reusable, read-only website continuity. No DNS or publishing authority.
const MAX_HTML_BYTES=1024*1024;
function safeLocal(value){
 if(typeof value!=='string'||!value.startsWith('/')||value.startsWith('//')||/[\\?#%]/.test(value)||value.split('/').some(x=>x==='.'||x==='..'))throw Error('invalid_local_route');
 return value;
}
function safeRemote(value){
 const u=new URL(value);
 if(u.protocol!=='https:'||u.username||u.password||u.hash||u.search)throw Error('invalid_backup_route');
 return u.href;
}
export function createSiteSurvivePolicy({localRoute,backups,requiredMarkers}){
 if(!Array.isArray(backups)||!Array.isArray(requiredMarkers)||!requiredMarkers.length||requiredMarkers.some(x=>typeof x!=='string'||!x.trim()))throw Error('invalid_recovery_policy');
 const routes=backups.map(({label,url})=>{
  if(typeof label!=='string'||!/^[a-z][a-z0-9_]*$/.test(label))throw Error('invalid_backup_label');
  return Object.freeze({label,url:safeRemote(url)});
 });
 if(new Set(routes.map(x=>x.url)).size!==routes.length)throw Error('duplicate_backup_route');
 return Object.freeze({localRoute:safeLocal(localRoute),backups:Object.freeze(routes),requiredMarkers:Object.freeze([...requiredMarkers])});
}
export function validRecoveryHtml(value,policy){
 return typeof value==='string'&&Buffer.byteLength(value,'utf8')<=MAX_HTML_BYTES&&
  policy.requiredMarkers.every(marker=>value.includes(marker))&&value.includes('</html>')&&!value.includes('[APP UNAVAILABLE]');
}
export async function resolveSiteSurvive({policy,localHtml,fetchImpl=fetch,timeoutMs=2500}){
 // Revalidate trusted operator configuration; request/visitor data never selects a destination.
 const p=createSiteSurvivePolicy(policy);
 if(validRecoveryHtml(localHtml,p))return {state:'local_ready',status:302,location:p.localRoute};
 for(const {label,url} of p.backups){
  try{
   const response=await fetchImpl(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(timeoutMs),headers:{accept:'text/html'}});
   if(response.status!==200||response.redirected||
    (response.url&&response.url!==url)||
    !(response.headers.get('content-type')||'').toLowerCase().includes('text/html')||
    Number(response.headers.get('content-length')||0)>MAX_HTML_BYTES)continue;
   const html=await response.text();
   if(!validRecoveryHtml(html,p))continue;
   return {state:label+'_independent_backup_ready',status:302,location:url};
  }catch{/* fail closed or try the next configured backup */}
 }
 return {state:'no_verified_destination',status:503,location:null};
}
