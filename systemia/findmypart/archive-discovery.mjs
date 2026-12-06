// Explicitly reviewed public product terms only. Metadata is discovery, not fitment.
import {ingestProviderResults} from './provider-ingest.mjs';
const ENDPOINT='https://archive.org/advancedsearch.php';
const LIMIT=8;
const tracks=new Set(['original','interchange','cad_fabrication','repair']);
function publicTerms(value){
 if(!Array.isArray(value)||value.length<2||value.length>6)throw Error('reviewed_public_terms_required');
 return value.map(v=>{
  if(typeof v!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,49}$/.test(v)||/\b[A-HJ-NPR-Z0-9]{17}\b/i.test(v))throw Error('invalid_public_product_term');
  return '"'+v.trim()+'"';
 }).join(' AND ');
}
export async function discoverArchiveMetadata({recovery,terms,track='original',publicTermsReviewed=false,fetchImpl=fetch}={}){
 if(publicTermsReviewed!==true)throw Error('public_query_review_required');
 if(recovery?.schema!=='evercraft.findmypart.recovery-case.v1'||!tracks.has(track))throw Error('invalid_archive_recovery_scope');
 const url=new URL(ENDPOINT);
 url.searchParams.set('q',publicTerms(terms)+' AND mediatype:texts');
 for(const field of ['identifier','title','mediatype'])url.searchParams.append('fl[]',field);
 url.searchParams.set('rows',String(LIMIT));
 url.searchParams.set('page','1');
 url.searchParams.set('output','json');
 const receipt={schema:'evercraft.findmypart.archive-discovery.v1',source:'internet_archive_metadata',state:'held',returned:null,accepted:0,skipped:0,full_search_verified:false,fitment_verified:false,availability_verified:false,rights_verified:false,purchase_authorized:false};
 let body;
 try{
  const response=await fetchImpl(url.href,{method:'GET',redirect:'error',headers:{accept:'application/json'},signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error('archive_http_failure');
  body=await response.json();
  if(!Array.isArray(body?.response?.docs)||body.response.docs.length>LIMIT)throw Error('archive_response_invalid');
 }catch{return {recovery,receipt}};
 const docs=body.response.docs;
 const seen=new Set(),results=[];
 for(const row of docs){
  const id=row?.identifier;
  const raw=Array.isArray(row?.title)?row.title[0]:row?.title;
  if(typeof id!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$/.test(id)||seen.has(id)||row.mediatype!=='texts'||typeof raw!=='string'||!raw.trim())continue;
  seen.add(id);
  const title=raw.replace(/[\u0000-\u001f\u007f<>]/g,' ').trim().slice(0,200);
  if(!title)continue;
  results.push({track,url:'https://archive.org/details/'+encodeURIComponent(id),description:'Public archive metadata lists a possible technical document: '+title+'. Contents, relevance, rights and fitment require independent review.'});
 }
 const applied=ingestProviderResults(recovery,{id:'internet-archive-metadata',approved:true},results);
 return {recovery:applied.recovery,receipt:{...receipt,state:docs.length===0?'no_metadata_returned':'metadata_review_required',returned:docs.length,accepted:applied.receipt.accepted.length,skipped:docs.length-applied.receipt.accepted.length}};
}
