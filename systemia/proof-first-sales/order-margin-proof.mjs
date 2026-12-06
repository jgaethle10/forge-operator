// One row per order, normalized merchant-authorized amounts, USD cents only.
export function reconcile(rows) {
 if (!Array.isArray(rows) || rows.length>100000) throw Error('invalid rows');
 const seen=new Set(); const out=[];
 const fields=['gross','discount','refund','net_cogs','payment_fee','net_shipping_cost','campaign_fee'];
 for(const r of rows){
  if(!r || typeof r.id!=='string'||!r.id.trim()||seen.has(r.id)) throw Error('missing or duplicate order id'); seen.add(r.id);
  for(const f of fields) if(!Number.isSafeInteger(r[f])||r[f]<0||r[f]>100000000) throw Error('missing or invalid '+f);
  if(r.discount+r.refund>r.gross) throw Error('discount/refund exceeds gross');
  const revenue=r.gross-r.discount-r.refund;
  const costs=r.net_cogs+r.payment_fee+r.net_shipping_cost+r.campaign_fee;
  const contribution=revenue-costs;
  out.push({id:r.id,revenue,contribution,overlap:r.discount>0&&r.campaign_fee>0,negative:contribution<0,discount_headroom:Math.max(0,contribution),existing_discount:r.discount,campaign_fee:r.campaign_fee});
 }
 return {orders:out,summary:{count:out.length,overlap_count:out.filter(r=>r.overlap).length,negative_count:out.filter(r=>r.negative).length,negative_overlap_count:out.filter(r=>r.overlap&&r.negative).length,contribution:out.reduce((a,r)=>a+r.contribution,0),negative_overlap_contribution:out.filter(r=>r.overlap&&r.negative).reduce((a,r)=>a+r.contribution,0)}};
}
