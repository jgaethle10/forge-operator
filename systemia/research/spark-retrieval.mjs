// SPARK-LIT-001: offline, deterministic lexical canary; not an official submission.
// Shared retrieval logic accepts normalized records, not source credentials or network access.
// Existing PubMed parser: ../organism/medical-abstract-evidence.mjs
const tokens = s => String(s ?? '').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0;
export function buildIndex(records) {
  if (!Array.isArray(records) || !records.length) throw Error('empty_corpus');
  const docs = new Map(), postings = new Map();
  let total = 0;
  for (const r of records) {
    if (typeof r.id !== 'string' || !r.id.trim() || docs.has(r.id)) throw Error('invalid_or_duplicate_id');
    if (typeof r.text !== 'string' || typeof r.title !== 'string') throw Error('invalid_text');
    const words = tokens(r.title + ' ' + r.text);
    if (!words.length) throw Error('empty_record');
    docs.set(r.id,{id:r.id,title:r.title,text:r.text,len:words.length});
    total += words.length;
    for (const w of words) {
      if (!postings.has(w)) postings.set(w,new Map());
      const p=postings.get(w); p.set(r.id,(p.get(r.id) ?? 0)+1);
    }
  }
  return {docs,postings,avg:total/docs.size};
}
export function rank(index,query,k=10) {
  if (!Number.isSafeInteger(k)||k<1) throw Error('invalid_k');
  const scores=new Map(), {docs,postings,avg}=index, k1=1.2,b=0.75;
  for (const w of new Set(tokens(query))) {
    const p=postings.get(w); if (!p) continue;
    const idf=Math.log1p((docs.size-p.size+0.5)/(p.size+0.5));
    for (const [id,tf] of p) {
      const score=idf*tf*(k1+1)/(tf+k1*(1-b+b*docs.get(id).len/avg));
      scores.set(id,(scores.get(id)??0)+score);
    }
  }
  return [...scores].map(([id,score])=>({id,score})).sort((a,b)=>b.score-a.score||compare(a.id,b.id)).slice(0,k);
}
// This establishes exact passage existence only, never entailment or clinical validity.
export function verifyPassage(index,{id,start,end,quote}={}) {
  const d=index.docs.get(id);
  return !!d && Number.isSafeInteger(start) && Number.isSafeInteger(end) &&
    start>=0 && end>start && end<=d.text.length && typeof quote==='string' &&
    d.text.slice(start,end)===quote;
}
export function evaluateKnownItems(index,queries,k=10) {
  if (!Array.isArray(queries)||!queries.length) throw Error('empty_queries');
  let rr=0,hits=0;
  for (const q of queries) {
    if (!Array.isArray(q.relevant)||!q.relevant.length||q.relevant.some(id=>!index.docs.has(id))) throw Error('invalid_gold');
    const i=rank(index,q.query,k).findIndex(x=>q.relevant.includes(x.id));
    if(i>=0){rr+=1/(i+1);hits++;}
  }
  return {queries:queries.length,k,mrr:rr/queries.length,hitRate:hits/queries.length};
}
