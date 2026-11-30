// Local review fixture, never a production merchant registry.
export const markets = Object.freeze([
  { id:'sandbox-yakima', name:'Yakima, WA' },
  { id:'sandbox-seattle', name:'Seattle, WA' },
  { id:'sandbox-tillamook', name:'Tillamook, OR' }
]);
const fixtures = Object.freeze([
  { id:'sandbox-cafe', market:'sandbox-yakima', category:'Food & drink', name:'Example neighborhood café', activity:'Discover a local coffee shop' },
  { id:'sandbox-library', market:'sandbox-yakima', category:'Community', name:'Example library event', activity:'Explore a community event' },
  { id:'sandbox-repair', market:'sandbox-yakima', category:'Services', name:'Example repair shop', activity:'Discover a repair service' },
  { id:'sandbox-market', market:'sandbox-seattle', category:'Shopping', name:'Example neighborhood market', activity:'Discover a local shop' },
  { id:'sandbox-trail', market:'sandbox-tillamook', category:'Community', name:'Example community cleanup', activity:'Explore a volunteer opportunity' }
]);
const validMarket = id => markets.some(m => m.id === id);
export function discover({market, category='All', demo=false}={}) {
  if (!validMarket(market) || demo !== true) return [];
  return fixtures.filter(row => row.market === market && (category === 'All' || row.category === category))
    .map(row => ({...row, synthetic:true, participating:false, offer_active:false}));
}
export function addPassportStamp(stamps, {market, id, demo=false}={}) {
  if (!Array.isArray(stamps) || demo !== true) return [];
  const entry = discover({market,demo}).find(row => row.id === id);
  const safe = [...new Set(stamps.filter(s => fixtures.some(f => f.id === s)))];
  return entry ? [...new Set([...safe,entry.id])] : safe;
}
export function merchantDraft({market,category,demo=false}={}) {
  if (demo !== true || !validMarket(market) || !['Food & drink','Shopping','Services','Community'].includes(category))
    return null;
  return { schema:'evercraft.rewards.merchant-enrollment-preview.v1', market, category,
    status:'synthetic_draft_not_submitted', publication_authorized:false,
    partner_activated:false, economic_write_authority:false };
}
