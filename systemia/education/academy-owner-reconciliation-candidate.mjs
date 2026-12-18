// Read-only, synthetic contract candidate for the existing Systemia owner projection.
// Does not authenticate upstream, read private records, authorize work, or start a scheduler.
const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,80}$/.test(x);
const digest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const time=x=>typeof x==="string"&&Number.isFinite(Date.parse(x))?Date.parse(x):NaN;
const kinds={lesson:"infinite-classroom",eligibility:"mission-exchange",scope:"mission-exchange",review:"systemia-university",contribution:"project-owner",settlement:"revenue-desk",pay:"compensation-authority"};
const links={scope:["eligibility","lesson"],review:["scope"],contribution:["review"],settlement:["contribution"],pay:["scope"]};
const status={lesson:"published",eligibility:"eligible",scope:"funded_approved",review:"accepted",contribution:"accepted",settlement:"settled",pay:"paid"};
const common=["id","kind","source","status","revision","digest","observedAt","learnerId","workItemId","refs"];
function normalize(r){
 if(!r||!Object.hasOwn(kinds,r.kind)||!id(r.id)||r.source!==kinds[r.kind]||r.status!==status[r.kind]||!id(r.revision)||!digest(r.digest)||!Number.isFinite(time(r.observedAt)))return null;
 if(r.kind!=="lesson"&&!id(r.learnerId))return null;
 if(!["lesson","eligibility"].includes(r.kind)&&!id(r.workItemId))return null;
 if(!Array.isArray(r.refs)||!r.refs.every(id)||new Set(r.refs).size!==r.refs.length||r.refs.length!==(links[r.kind]?.length??0))return null;
 return Object.fromEntries(common.map(k=>[k,k==="refs"?[...r.refs].sort():r[k]??null]));
}
export function reconcileCandidate(receipts,{now,maxAgeMs=300000}={}){
 if(!Number.isFinite(now)||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<1||maxAgeMs>86400000)throw Error("Explicit bounded clock required");
 if(!Array.isArray(receipts)||receipts.length>10000)throw Error("Bounded receipt array required");
 const records=new Map(),conflicts=new Set(),held=new Map();
 let invalid=0;
 for(const raw of receipts){
  const r=normalize(raw);
  if(!r){invalid++;if(id(raw?.id))held.set(raw.id,"invalid_shape");continue}
  if(records.has(r.id)&&JSON.stringify(records.get(r.id))!==JSON.stringify(r))conflicts.add(r.id);
  else records.set(r.id,r);
 }
 for(const r of records.values()){
  if(conflicts.has(r.id))held.set(r.id,"conflicting_receipt");
  else if(time(r.observedAt)>now||now-time(r.observedAt)>maxAgeMs)held.set(r.id,"stale_or_future_snapshot");
 }
 // Two scopes for the same canonical work item are held, even if their learners differ.
 const scopes=new Map();
 for(const r of records.values())if(r.kind==="scope"){
  if(scopes.has(r.workItemId)){held.set(r.id,"duplicate_scope");held.set(scopes.get(r.workItemId),"duplicate_scope")}
  else scopes.set(r.workItemId,r.id);
 }
 // Dependency resolution is ordered, not based on input order.
 const good=new Map();
 for(const kind of Object.keys(kinds))for(const r of records.values())if(r.kind===kind&&!held.has(r.id)){
  const parents=r.refs.map(x=>good.get(x));
  const expected=links[kind]??[];
  if(expected.some(k=>parents.filter(p=>p?.kind===k).length!==1)||parents.some(p=>!p||p.learnerId&&p.learnerId!==r.learnerId||p.workItemId&&p.workItemId!==r.workItemId)){
   held.set(r.id,"missing_conflicting_or_unmatched_dependency");continue;
  }
  good.set(r.id,r);
 }
 const count=k=>[...good.values()].filter(r=>r.kind===k).length;
 return {schema:"evercraft.academy.owner-reconciliation-candidate.v1",scope:"synthetic_untrusted_shape_check_only",candidateCounts:Object.fromEntries(Object.keys(kinds).map(k=>[k,count(k)])),invalid,held:[...held].sort(([a],[b])=>a.localeCompare(b)).map(([receiptId,reason])=>({receiptId,reason})),actualVerifiedWork:null,actualSettledRevenue:null,actualContributorPaid:null,authorityVerified:false,dispatchAuthorized:false,paymentAuthorized:false,schedulerCreated:false};
}
