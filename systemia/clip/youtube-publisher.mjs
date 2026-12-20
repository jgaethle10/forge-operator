import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLIP_JOURNAL_CLAIM_SCHEMA,claimJournalPublish,completeJournalPublishClaim } from '../evercraft-home/clip-journal-claim.mjs';

const REPO_ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const CHANNEL_ID=/^UC[A-Za-z0-9_-]{22}$/;
const CHANNEL_URL='https://www.googleapis.com/youtube/v3/channels?part=id&mine=true&maxResults=50';

const UPLOAD_PATH='/upload/youtube/v3/videos';
const GOOGLE_HOSTS=new Set(['www.googleapis.com','youtube.googleapis.com']);
function trustedUploadUrl(raw,{session=false}={}){
  const u=new URL(raw);
  if(u.protocol!=='https:'||!GOOGLE_HOSTS.has(u.hostname)||u.port||u.username||u.password||u.hash||
     u.pathname!==UPLOAD_PATH||(!session&&u.search)||(session&&!u.searchParams.get('upload_id'))){
    throw new Error('youtube_upload_origin_untrusted');
  }
  return u.toString();
}

function claimStateRoot(value){
  if(typeof value!=='string'||!path.isAbsolute(value)) throw new Error('youtube_durable_state_root_required');
  const root=path.resolve(value);
  const stat=fs.lstatSync(root);
  if(!stat.isDirectory()||stat.isSymbolicLink()||fs.realpathSync(root)!==root||
    (stat.mode&0o777)!==0o700||(typeof process.getuid==='function'&&stat.uid!==process.getuid())){
    throw new Error('youtube_durable_state_root_not_private');
  }
  return root;
}

function flushDirectory(root){
  const fd=fs.openSync(root,'r');
  try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
}

const DOCS=[
  'https://developers.google.com/youtube/v3/docs/videos/insert',
  'https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol',
];

const RETRIABLE=new Set([500,502,503,504]);

function sleep(ms){
  return new Promise(resolve=>setTimeout(resolve,ms));
}

function digestFile(filePath){
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function responseHeader(response,name){
  return response?.headers?.get?.(name) ?? response?.headers?.get?.(name.toLowerCase()) ?? null;
}

async function responsePayload(response){
  const text=await response.text();
  if(!text) return {};
  try{return JSON.parse(text);}catch{return {raw:text};}
}

function nextOffsetFromRange(value,total){
  // An absent Range on HTTP 308 means no bytes have been acknowledged.
  if(value==null||value==='') return 0;
  const match=String(value).match(/^(?:bytes=)?\s*0-(\d+)$/i);
  const next=match?Number(match[1])+1:NaN;
  if(!Number.isSafeInteger(next)||next<1||next>total){
    throw new Error('youtube_acknowledged_range_invalid');
  }
  return next;
}

function contentTypeFor(filePath){
  const ext=path.extname(filePath).toLowerCase();
  if(ext==='.mp4') return 'video/mp4';
  if(ext==='.mov') return 'video/quicktime';
  if(ext==='.webm') return 'video/webm';
  return 'application/octet-stream';
}

function validateChunkSize(value){
  const unit=256*1024;
  if(!Number.isInteger(value)||value<unit||value%unit!==0){
    throw new Error('youtube_chunk_size_must_be_256kb_multiple');
  }
}

function youtubeMetadata(config,input){
  const requestedPrivacy=input.metadata.privacyStatus??config.defaultPrivacyStatus??'private';
  if(!['private','unlisted','public'].includes(requestedPrivacy)){
    throw new Error('youtube_privacy_status_invalid');
  }

  const metadata={
    snippet:{
      title:input.metadata.title,
      description:input.metadata.description||'',
      tags:input.metadata.tags||[],
      categoryId:String(config.categoryId??'22'),
    },
    status:{
      privacyStatus:requestedPrivacy,
    },
  };

  return {metadata,requestedPrivacy};
}

function attemptIdentity(accountId,observedDigest,input,metadata){
  const slug='youtube-'+crypto.createHash('sha256').update(JSON.stringify([accountId,observedDigest])).digest('hex');
  const handoff={platform:'youtube',accountId,mediaSha256:observedDigest,
    requestId:String(input.requestId??''),authorizationRef:String(input.authorizationRef??''),metadata};
  return {slug,handoff};
}

function readPrivateClaim(root,slug){
  const relative=path.relative(REPO_ROOT,root),reverse=path.relative(root,REPO_ROOT);
  if(!relative.startsWith('..'+path.sep)||!reverse.startsWith('..'+path.sep)){
    // Sibling paths may have multiple parent segments; neither root may contain the other.
    const inside=r=>r===''||(!path.isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+path.sep));
    if(inside(relative)||inside(reverse)) throw new Error('clip_journal_state_must_be_outside_repository');
  }
  const fd=fs.openSync(path.join(root,slug+'.json'),fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  try{
    const s=fs.fstatSync(fd);
    if(!s.isFile()||(s.mode&0o777)!==0o600||s.nlink!==1||s.size>16384||
      (typeof process.getuid==='function'&&s.uid!==process.getuid()))throw new Error('youtube_claim_not_private');
    return JSON.parse(fs.readFileSync(fd,'utf8'));
  }finally{fs.closeSync(fd);}
}

export function createYouTubePublisherAdapter(config){
  const fetchImpl=config.fetchImpl??globalThis.fetch;
  if(!fetchImpl) throw new Error('youtube_fetch_unavailable');
  const base=trustedUploadUrl(config.baseUrl??'https://www.googleapis.com/upload/youtube/v3/videos');
  const chunkSizeBytes=config.chunkSizeBytes??8*1024*1024;
  validateChunkSize(chunkSizeBytes);
  const maxRetries=config.maxRetries??5;
  const retryBaseMs=config.retryBaseMs??500;

  async function queryStatus(sessionUrl,total,token){
    const response=await fetchImpl(sessionUrl,{
      method:'PUT',redirect:'manual',
      headers:{
        Authorization:'Bearer '+token,
        'Content-Length':'0',
        'Content-Range':'bytes */'+total,
      },
    });
    if(response.status===200||response.status===201){
      return {done:true,payload:await responsePayload(response)};
    }
    if(response.status===308){
      const offset=nextOffsetFromRange(responseHeader(response,'Range'),total);
      return {done:false,offset};
    }
    throw new Error('youtube_status_query_failed:'+response.status+':'+JSON.stringify(await responsePayload(response)).slice(0,500));
  }

  async function uploadChunks({sessionUrl,filePath,total,mimeType,token}){
    const handle=fs.openSync(filePath,'r');
    let offset=0;
    let retry=0;
    let stalled=0;
    const acknowledge=(next,max)=>{
      if(next<offset||next>max) throw new Error('youtube_acknowledged_range_inconsistent');
      if(next===offset){
        if(++stalled>maxRetries) throw new Error('youtube_upload_no_progress');
      }else{
        stalled=0;
        retry=0;
      }
      offset=next;
    };
    try{
      while(offset<total){
        const length=Math.min(chunkSizeBytes,total-offset);
        const buffer=Buffer.allocUnsafe(length);
        const bytesRead=fs.readSync(handle,buffer,0,length,offset);
        if(bytesRead<=0) throw new Error('youtube_media_read_failed');
        const body=bytesRead===buffer.length?buffer:buffer.subarray(0,bytesRead);
        const end=offset+bytesRead-1;

        let response;
        try{
          response=await fetchImpl(sessionUrl,{
            method:'PUT',redirect:'manual',
            headers:{
              Authorization:'Bearer '+token,
              'Content-Type':mimeType,
              'Content-Length':String(bytesRead),
              'Content-Range':`bytes ${offset}-${end}/${total}`,
            },
            body,
          });
        }catch(error){
          if(retry>=maxRetries) throw error;
          await sleep(retryBaseMs*Math.pow(2,retry));
          retry+=1;
          const status=await queryStatus(sessionUrl,total,token);
          if(status.done) return status.payload;
          acknowledge(status.offset,end+1);
          continue;
        }

        if(response.status===200||response.status===201){
          return await responsePayload(response);
        }
        if(response.status===308){
          const observed=nextOffsetFromRange(responseHeader(response,'Range'),total);
          acknowledge(observed,end+1);
          if(observed===0||observed<=end) await sleep(retryBaseMs);
          continue;
        }
        if(RETRIABLE.has(response.status)){
          if(retry>=maxRetries){
            throw new Error('youtube_upload_retry_exhausted:'+response.status);
          }
          await sleep(retryBaseMs*Math.pow(2,retry));
          retry+=1;
          const status=await queryStatus(sessionUrl,total,token);
          if(status.done) return status.payload;
          acknowledge(status.offset,end+1);
          continue;
        }
        throw new Error('youtube_upload_failed:'+response.status+':'+JSON.stringify(await responsePayload(response)).slice(0,500));
      }
      const status=await queryStatus(sessionUrl,total,token);
      if(status.done) return status.payload;
      throw new Error('youtube_upload_incomplete_after_all_bytes');
    }finally{
      fs.closeSync(handle);
    }
  }

  return {
    id:'youtube-data-api-v3-resumable',
    destination:'youtube',
    verified:config.verified===true,
    // Explicit read-only observation. Never change the claim or upload again.
    async reconcile(input){
      if(config.allowReconcile!==true)throw new Error('youtube_reconciliation_not_authorized');
      if(!config.accessToken?.trim())throw new Error('youtube_access_token_missing');
      const accountId=String(config.expectedChannelId??'').trim();
      if(!CHANNEL_ID.test(accountId))throw new Error('youtube_expected_channel_required');
      const observedDigest=digestFile(input.mediaPath);
      if(observedDigest!==input.mediaSha256)throw new Error('youtube_media_digest_mismatch');
      const {metadata,requestedPrivacy}=youtubeMetadata(config,input);
      const root=claimStateRoot(config.publishStateRoot);
      const {slug,handoff}=attemptIdentity(accountId,observedDigest,input,metadata);
      const prior=readPrivateClaim(root,slug);
      const expected=crypto.createHash('sha256').update(JSON.stringify(handoff)).digest('hex');
      if(prior?.schema!==CLIP_JOURNAL_CLAIM_SCHEMA||prior.slug!==slug||
        prior.handoff_sha256!==expected||prior.state!=='reconciliation_required'||
        prior.automatic_retry_allowed!==false)throw new Error('youtube_reconciliation_claim_mismatch');
      const remoteId=String(prior.remote_id??'').trim();
      const held={state:'reconciliation_required',remoteId:remoteId||null,
        mediaSha256:observedDigest,automaticRetryAllowed:false,
        claimModified:false,publicationAuthorityGranted:false};
      if(!remoteId)return {...held,reason:'youtube_remote_id_unknown'};
      try{
        const identityResponse=await fetchImpl(CHANNEL_URL,{method:'GET',redirect:'error',headers:{Authorization:'Bearer '+config.accessToken}});
        const identity=await responsePayload(identityResponse);
        if(identityResponse.status!==200||identity?.nextPageToken||!Array.isArray(identity?.items)||
          identity.items.length!==1||identity.items[0]?.id!==accountId)return {...held,reason:'youtube_channel_identity_mismatch'};
        const response=await fetchImpl('https://www.googleapis.com/youtube/v3/videos?part=snippet%2Cstatus&id='+encodeURIComponent(remoteId),
          {method:'GET',redirect:'error',headers:{Authorization:'Bearer '+config.accessToken}});
        const payload=await responsePayload(response);
        const item=payload?.items?.[0];
        if(response.status!==200||!Array.isArray(payload?.items)||payload.items.length!==1||
          item?.id!==remoteId||item?.snippet?.channelId!==accountId)return {...held,reason:'youtube_video_readback_unconfirmed'};
        const observed={...held,observedPrivacyStatus:item.status?.privacyStatus??null,
          observedUploadStatus:item.status?.uploadStatus??null,observedAt:new Date().toISOString(),
          sourceRefs:['provider:youtube-videos-list-readback']};
        if(item.status?.privacyStatus!==requestedPrivacy||item.status?.uploadStatus!=='processed')
          return {...observed,reason:'youtube_video_readback_unconfirmed'};
        return {...observed,state:'processed_observed',providerReadbackVerified:true,
          claimResolutionRequired:true};
      }catch{return {...held,reason:'youtube_video_readback_unavailable'};}
    },
    async publish(input){
      if(config.allowPublish!==true) throw new Error('youtube_publish_not_authorized');
      if(!config.accessToken?.trim()) throw new Error('youtube_access_token_missing');
      if(!fs.existsSync(input.mediaPath)) throw new Error('youtube_media_missing');
      const observedDigest=digestFile(input.mediaPath);
      if(observedDigest!==input.mediaSha256) throw new Error('youtube_media_digest_mismatch');

      const total=fs.statSync(input.mediaPath).size;
      if(total<=0) throw new Error('youtube_media_empty');
      const mimeType=contentTypeFor(input.mediaPath);
      const {metadata,requestedPrivacy}=youtubeMetadata(config,input);

      // Confirm the token belongs to the one explicitly configured channel before
      // acquiring a durable account/media claim. No implicit default account.
      const accountId=String(config.expectedChannelId??'').trim();
      if(!CHANNEL_ID.test(accountId)) throw new Error('youtube_expected_channel_required');
      const stateRoot=claimStateRoot(config.publishStateRoot);
      const identityResponse=await fetchImpl(CHANNEL_URL,{
        method:'GET',redirect:'error',headers:{Authorization:'Bearer '+config.accessToken},
      });
      const identity=await responsePayload(identityResponse);
      if(identityResponse.status!==200||identity?.nextPageToken||
        !Array.isArray(identity?.items)||identity.items.length!==1||
        identity.items[0]?.id!==accountId) throw new Error('youtube_channel_identity_mismatch');

      // Reuse the existing exclusive-create claim primitive. The identity deliberately
      // excludes request ID, title and brand so a renamed retry cannot bypass it.
      const {slug,handoff}=attemptIdentity(accountId,observedDigest,input,metadata);
      const claim=claimJournalPublish({repoRoot:REPO_ROOT,stateRoot,slug,handoff});
      const reconciliation=(remoteId=null,reason='youtube_upload_outcome_unconfirmed')=>({
        state:'reconciliation_required',remoteId,reason,providerMayHavePublished:true,
        automaticRetryAllowed:false,mediaSha256:observedDigest,sourceRefs:['provider:youtube-data-api-v3'],
      });
      if(claim.state!=='claimed') return reconciliation(claim.prior_remote_id||null,'youtube_existing_attempt_held');
      // Persist directory entry before any network write. If this throws, the claim
      // remains and no upload is initiated.
      flushDirectory(stateRoot);

      let result;
      let remoteId=null;
      try{
      const sessionResponse=await fetchImpl(base+'?uploadType=resumable&part=snippet%2Cstatus',{
        method:'POST',redirect:'error',
        headers:{
          Authorization:'Bearer '+config.accessToken,
          'Content-Type':'application/json; charset=UTF-8',
          'X-Upload-Content-Length':String(total),
          'X-Upload-Content-Type':mimeType,
        },
        body:JSON.stringify(metadata),
      });
      if(sessionResponse.status!==200&&sessionResponse.status!==201){
        throw new Error('youtube_session_create_failed:'+sessionResponse.status+':'+JSON.stringify(await responsePayload(sessionResponse)).slice(0,500));
      }
      const sessionLocation=responseHeader(sessionResponse,'Location');
      if(!sessionLocation) throw new Error('youtube_session_location_missing');
      const sessionUrl=trustedUploadUrl(sessionLocation,{session:true});

      const finalPayload=await uploadChunks({
        sessionUrl,filePath:input.mediaPath,total,mimeType,token:config.accessToken,
      });
      const videoId=String(finalPayload?.id??'').trim();
      if(!videoId) throw new Error('youtube_video_id_missing');
      remoteId=videoId;
      // A successful upload response is not evidence of the requested visibility.
      // Read the provider's current video resource independently; never retry a write
      // merely because processing/readback is incomplete.
      const readback=await fetchImpl('https://www.googleapis.com/youtube/v3/videos?part=snippet%2Cstatus&id='+encodeURIComponent(videoId),{
        method:'GET',redirect:'error',headers:{Authorization:'Bearer '+config.accessToken},
      });
      const readbackBody=await responsePayload(readback);
      const item=readbackBody?.items?.[0];
      if(readback.status!==200||!Array.isArray(readbackBody?.items)||readbackBody.items.length!==1||
        item?.id!==videoId||item?.snippet?.channelId!==accountId||
        item?.status?.privacyStatus!==requestedPrivacy||item?.status?.uploadStatus!=='processed'){
        result={...reconciliation(videoId,'youtube_video_readback_unconfirmed'),
          observedPrivacyStatus:item?.status?.privacyStatus??null};
      }else result={
        state:'published',
        remoteId:videoId,
        providerRequestId:videoId,
        url:'https://www.youtube.com/watch?v='+encodeURIComponent(videoId),
        mediaSha256:observedDigest,
        observedPrivacyStatus:item.status.privacyStatus,
        providerReadbackVerified:true,
        sourceRefs:[
          ...DOCS.map(url=>'provider-doc:'+url),
          'provider:youtube-data-api-v3',
          'provider:youtube-videos-list-readback',
        ],
      };
      }catch{
        // A provider write may have succeeded. Keep even ambiguous failures held.
        result=reconciliation(remoteId);
      }
      try{
        completeJournalPublishClaim({claim,receipt:{...result,status:result.state}});
        flushDirectory(stateRoot);
      }catch{
        return reconciliation(remoteId,'youtube_claim_completion_unconfirmed');
      }
      return result;
    },
  };
}
