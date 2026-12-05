// Review-only World Engine handoff. Never applies a transaction or stores an asset.
import {createHash} from 'node:crypto';
import {inspectDenseReview,exportDensePly} from '../../public/worlds/perception-lab/dense-review.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const safeId=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,159}$/.test(x);
export function proposeReconstructedAsset(packet,{worldId,baseWorldDigest,baseAssetManifestDigest}={}){
 if(!safeId(worldId)||!digest(baseWorldDigest)||!digest(baseAssetManifestDigest))throw Error('reconstructed_asset_target');
 const review=inspectDenseReview(packet);
 if(review.triangleCount===0)throw Error('reconstructed_asset_empty_surface');
 const ply=exportDensePly(packet),assetSha=sha(ply);
 const packetSha=sha(JSON.stringify(packet));
 const assetCandidate={id:'geometry:reconstruction:'+assetSha,kind:'geometry',revision:1,sha256:assetSha,
  uri:'urn:sha256:'+assetSha,contentType:'application/octet-stream',
  provenance:{sourceRef:'urn:sha256:'+packetSha,rightsState:'unknown',license:'unreviewed'},
  metadata:{evidenceKind:review.evidenceKind,vertexCount:review.vertexCount,triangleCount:review.triangleCount,
   format:'ply_ascii_vertex_rgb',claimedRgbArraySha256:review.claimedRgbArraySha256,claimedDepthArraySha256:review.claimedDepthArraySha256,
   sourceMediaVerified:false,poseVerified:false,metricAccuracyVerified:false,collisionAuthority:false,persistenceAuthorized:false,reviewRequired:true}};
 const proposal={schema:'evercraft.world-engine.reconstructed-asset-review.v1',worldId,baseWorldDigest,baseAssetManifestDigest,
  proposalId:'reconstruction:'+sha(JSON.stringify([worldId,baseWorldDigest,baseAssetManifestDigest,assetSha,packetSha])),
  assetCandidate,packetSha256:packetSha,plyByteLength:Buffer.byteLength(ply,'utf8'),
  reviewStatus:'held_for_review',blockers:['source_rights_unverified','source_media_unverified','physical_calibration_unverified','asset_storage_unverified','systemia_admission_required'],
  transaction:null,storageAuthorized:false,persistenceAuthorized:false,collisionAuthority:false,publicationAuthorized:false,reviewRequired:true};
 return {proposal,ply};
}
export function verifyReconstructedAssetProposal(packet,proposal,ply){
 try{
  if(typeof ply!=='string'||typeof proposal!=='object'||proposal===null)return false;
  const expected=proposeReconstructedAsset(packet,{worldId:proposal.worldId,baseWorldDigest:proposal.baseWorldDigest,baseAssetManifestDigest:proposal.baseAssetManifestDigest});
  return sha(ply)===expected.proposal.assetCandidate.sha256&&ply===expected.ply&&JSON.stringify(proposal)===JSON.stringify(expected.proposal);
 }catch{return false;}
}
