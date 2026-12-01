import { createHash, randomUUID } from 'node:crypto';
import { mkdir, lstat, writeFile, readFile, link, unlink } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

const categories = new Set(['Food & drink','Shopping','Services','Community']);
const id = /^[a-z0-9][a-z0-9-]{1,79}$/;
const ref = /^sha256:[a-f0-9]{64}$/;
const keys = ['market_id','location_id','category','business_name','public_website','consent_evidence_ref'];
const hash = value => createHash('sha256').update(value).digest('hex');

function normalize(input, allowedMarkets) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== keys.length || !keys.every(k => Object.hasOwn(input,k)))
    throw Error('invalid_intake_shape');
  for (const k of ['market_id','location_id'])
    if (typeof input[k] !== 'string' || !id.test(input[k])) throw Error('invalid_location');
  if (!allowedMarkets.has(input.market_id)) throw Error('market_not_admitted');
  if (!categories.has(input.category)) throw Error('invalid_category');
  if (typeof input.business_name !== 'string' || input.business_name.length > 120 ||
      !input.business_name.trim() || /[\x00-\x1f\x7f<>@]/.test(input.business_name))
    throw Error('invalid_business_name');
  if (typeof input.public_website !== 'string' || input.public_website.length > 500)
    throw Error('invalid_public_website');
  let url;
  try { url = new URL(input.public_website); } catch { throw Error('invalid_public_website'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      url.port || !url.hostname.includes('.') || /^(?:\d|\[)/.test(url.hostname) ||
      /\.(?:localhost|local|internal|test)$/.test(url.hostname))
    throw Error('invalid_public_website');
  if (typeof input.consent_evidence_ref !== 'string' || !ref.test(input.consent_evidence_ref))
    throw Error('consent_evidence_reference_required');
  return { market_id:input.market_id, location_id:input.location_id,
    category:input.category, business_name:input.business_name.trim(),
    public_website:url.href, consent_evidence_ref:input.consent_evidence_ref };
}

// Operator-local intake only. The caller must already be authorized to prepare
// a record. A supplied evidence reference is NOT proof that consent is valid.
export async function createHeldMerchantIntake({stateDir, allowedMarkets=[], enabled=false}={}) {
  if (enabled !== true || typeof stateDir !== 'string' || !isAbsolute(stateDir) ||
      !Array.isArray(allowedMarkets) || !allowedMarkets.length ||
      allowedMarkets.some(m=>typeof m!=='string'||!id.test(m)))
    throw Error('intake_not_configured');
  const root = join(stateDir,'rewards-merchant-review-v1');
  await mkdir(root,{recursive:true,mode:0o700});
  const st=await lstat(root);
  if (!st.isDirectory() || st.isSymbolicLink() || (st.mode&0o077)!==0)
    throw Error('unsafe_review_directory');
  const markets=new Set(allowedMarkets);
  async function prepare(input) {
    const record=normalize(input,markets);
    const key=hash(JSON.stringify([record.market_id,record.location_id]));
    const digest=hash(JSON.stringify(record));
    const file=join(root,key+'.json');
    const receipt={schema:'evercraft.rewards.held-merchant-intake.v1',
      review_id:key, input_digest:digest, status:'held_for_operator_review',
      consent_verified:false, identity_verified:false, participation_verified:false,
      publication_authorized:false, economic_write_authority:false, outreach_authorized:false};
    const tmp=join(root,randomUUID()+'.tmp');
    await writeFile(tmp,JSON.stringify({receipt,record})+'\n',{flag:'wx',mode:0o600});
    try {
      try { await link(tmp,file); return {...receipt,duplicate:false}; }
      catch(e) {
        if(e.code!=='EEXIST') throw e;
        const stat=await lstat(file);
        if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o077)!==0||stat.size>16000)
          throw Error('unsafe_review_record');
        const prior=JSON.parse(await readFile(file,'utf8'));
        if(prior.receipt?.input_digest!==digest||prior.receipt?.review_id!==key||
           hash(JSON.stringify(prior.record))!==digest)
          throw Error('location_review_conflict');
        return {...receipt,duplicate:true};
      }
    } finally { await unlink(tmp); }
  }
  return {prepare};
}
