// SPARK-LIT-002: bounded frozen PubMed canary. No network or scheduler.
// Manifest is supplied by an independently authorized operator; a hash is not a license.
import {createHash} from 'node:crypto';
import {parsePubmedEfetch} from '../organism/medical-abstract-evidence.mjs';
import {buildIndex,rank,verifyPassage} from './spark-retrieval.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const recordHash=r=>sha(JSON.stringify([r.id,r.title,r.text,r.doi,r.correctionReview]));
export function admitPubmed(bytes,manifest) {
  if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>3_000_000)throw Error('invalid_bounded_input');
  if(!manifest||typeof manifest.snapshot!=='string'||!manifest.snapshot.trim()||
    typeof manifest.authorizationRef!=='string'||!manifest.authorizationRef.trim()||
    !/^[a-f0-9]{64}$/.test(manifest.sha256??'')||sha(bytes)!==manifest.sha256)
    throw Error('unverified_manifest_or_hash');
  const ids=manifest.pmids;
  if(!Array.isArray(ids)||!ids.length||ids.length>1000||
    ids.some(id=>typeof id!=='string'||!/^\d{1,12}$/.test(id))||new Set(ids).size!==ids.length)
    throw Error('invalid_expected_ids');
  const xml=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  const n=[...xml.matchAll(/<PubmedArticle(?:\s[^>]*)?>/g)].length;
  const parsed=parsePubmedEfetch(xml,ids);
  if(n!==ids.length||parsed.size!==ids.length)throw Error('corpus_membership_mismatch');
  const records=ids.map(id=>{
    const p=parsed.get(id);
    const r={id,title:p.title,text:p.abstract_sections.map(x=>x.text).join('\n'),
      doi:p.doi,correctionReview:p.needs_correction_review};
    return Object.freeze({...r,recordSha256:recordHash(r)});
  });
  const recordsById=new Map(records.map(r=>[r.id,r]));
  const index=buildIndex(records);
  const snapshot=manifest.snapshot,sourceSha256=manifest.sha256;
  // Closure keeps mutable internal index inaccessible to consumers.
  return Object.freeze({snapshot,sourceSha256,records:Object.freeze(records),
    search:(query,k)=>rank(index,query,k),
    cite:(passage)=>{
      const r=recordsById.get(passage?.id);
      if(!r||r.correctionReview||!verifyPassage(index,passage))return null;
      return Object.freeze({pmid:r.id,doi:r.doi,snapshot,sourceSha256,
        recordSha256:r.recordSha256,start:passage.start,end:passage.end,quote:passage.quote,
        offsetUnit:'normalized_abstract_utf16',status:'exact_span_only_not_entailment'});
    }});
}
