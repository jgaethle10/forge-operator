// Isolated contribution attribution arithmetic. Synthetic fixtures only.
// Not a ledger, authenticated adapter, contract, wage calculator or payout service.
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,95}$/.test(v);
const cents=v=>Number.isSafeInteger(v)&&v>=0;
const held=reason=>({schema:'evercraft.contribution.scenario.v1',state:'held',reason,simulation:true,payout_authorized:false});
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const date=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const share=(amount,bps)=>Number(BigInt(amount)*BigInt(bps)/10000n);
export function evaluateContributionScenario(input){
  if(!exact(input,['mode','release','agreements','events'])||input.mode!=='synthetic_fixture_only')return held('simulation_only');
  const {release,agreements,events}=input;
  if(!id(release)||!Array.isArray(agreements)||agreements.length<1||agreements.length>100||!Array.isArray(events)||events.length>10000)return held('invalid_scope');
  const contributors=new Set(),agreementIds=new Set(),contributionIds=new Set();
  let totalBps=0;
  for(const a of agreements){
    if(!exact(a,['id','contributor','contribution','release','from','through','bps','state'])||!id(a.id)||!id(a.contributor)||!id(a.contribution)||a.release!==release||a.state!=='fixture_accepted_terms'||!date(a.from)||!date(a.through)||a.from>a.through||!Number.isInteger(a.bps)||a.bps<1||a.bps>10000)return held('missing_or_invalid_terms');
    if(agreementIds.has(a.id)||contributionIds.has(a.contribution))return held('duplicate_agreement_or_contribution');
    agreementIds.add(a.id);contributionIds.add(a.contribution);contributors.add(a.contributor);totalBps+=a.bps;
  }
  // Conservative first model: total allocation across all supplied agreements must fit.
  if(totalBps>10000)return held('allocation_exceeds_revenue');
  const seen=new Map(),sales=new Map();
  for(const e of events){
    if(!exact(e,['id','kind','line','release','currency','date','amount_cents'])||!id(e.id)||!id(e.line)||e.release!==release||e.currency!=='usd'||!date(e.date)||!cents(e.amount_cents)||e.amount_cents===0||!['sale','refund','dispute'].includes(e.kind))return held('invalid_event');
    const fingerprint=JSON.stringify([e.kind,e.line,e.release,e.currency,e.date,e.amount_cents]);
    if(seen.has(e.id)){if(seen.get(e.id)!==fingerprint)return held('conflicting_event_replay');continue}
    seen.set(e.id,fingerprint);
    if(e.kind==='dispute')return held('disputed_attribution');
    let line=sales.get(e.line);
    if(e.kind==='sale'){
      if(line)return held('duplicate_sale_line');
      const eligible=agreements.filter(a=>a.from<=e.date&&a.through>=e.date);
      if(!eligible.length)return held('no_effective_agreement');
      sales.set(e.line,{gross:e.amount_cents,refund:0,date:e.date,eligible});
    }else{
      if(!line||e.date<line.date||e.amount_cents>line.gross-line.refund)return held('unmatched_or_excess_refund');
      line.refund+=e.amount_cents;
    }
  }
  const amounts=new Map([...contributors].map(c=>[c,{gross:0,adjustment:0,net:0}]));
  for(const line of sales.values())for(const a of line.eligible){
    const row=amounts.get(a.contributor),gross=share(line.gross,a.bps),net=share(line.gross-line.refund,a.bps);
    row.gross+=gross;row.adjustment+=gross-net;row.net+=net;
    if(![row.gross,row.adjustment,row.net].every(cents))return held('amount_overflow');
  }
  return {schema:'evercraft.contribution.scenario.v1',state:'calculated_fixture',simulation:true,payout_authorized:false,currency:'usd',unique_events:seen.size,sale_lines:sales.size,rows:[...amounts].sort(([a],[b])=>a.localeCompare(b)).map(([contributor,v])=>({contributor,gross_share_cents:v.gross,refund_adjustment_cents:v.adjustment,net_share_cents:v.net}))};
}
// Fixture-only per-contributor display. Caller-supplied ID is NOT authentication.
export function projectFixtureContributor(result,contributor){
  if(result?.simulation!==true||result.state!=='calculated_fixture'||!id(contributor)||!Array.isArray(result.rows))return held('projection_unavailable');
  const row=result.rows.find(x=>x.contributor===contributor);
  return row?{schema:'evercraft.contribution.fixture-view.v1',simulation:true,payout_authorized:false,currency:result.currency,...row}:held('projection_unavailable');
}
