// Bounded, untrusted public CSV fields. Digest binds the retained excerpt, not
// the complete notice or independent authenticity. No contact or buying authority.
import {createHash} from 'node:crypto';
const dataset='https://canadabuys.canada.ca/opendata/pub/openTenderNotice-ouvertAvisAppelOffres.csv';
const schema='evercraft.kaidance.ca-description-evidence.v1';
const limit=3500;
const digest=(c,e)=>createHash('sha256').update(JSON.stringify([schema,dataset,c.candidate_ref,c.source_url,c.title,e.en,e.fr,e.en_truncated,e.fr_truncated])).digest('hex');
export function makeCanadaEvidence(c,en,fr){
 const e={schema,dataset,en:en.slice(0,limit),fr:fr.slice(0,limit),en_truncated:en.length>limit,fr_truncated:fr.length>limit};
 return {...e,sha256:digest(c,e)};
}
export function validateCanadaEvidence(c){
 const e=c?.source_evidence;
 if(!e||e.schema!==schema||e.dataset!==dataset||!/^ca:[a-f0-9]{40}$/.test(c.candidate_ref||'')||
 typeof e.en!=='string'||typeof e.fr!=='string'||e.en.length>limit||e.fr.length>limit||
 typeof e.en_truncated!=='boolean'||typeof e.fr_truncated!=='boolean'||
 (e.en_truncated&&e.en.length!==limit)||(e.fr_truncated&&e.fr.length!==limit)||
 e.sha256!==digest(c,e))throw Error('ca_description_evidence_held');
 return {schema,dataset,en:e.en,fr:e.fr,en_truncated:e.en_truncated,fr_truncated:e.fr_truncated,sha256:e.sha256};
}
