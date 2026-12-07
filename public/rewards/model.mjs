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

const cityNotes = Object.freeze({
  'sandbox-yakima': { theme:'orchard', title:'A little valley postcard', note:'Orchard colors, warm sunshine, and a slower kind of afternoon.', motif:'orchard' },
  'sandbox-seattle': { theme:'rain', title:'A little city postcard', note:'Rainy-day discoveries, market mornings, and cozy corners.', motif:'rain' },
  'sandbox-tillamook': { theme:'coast', title:'A little coastal postcard', note:'Coastal colors, ocean air, and small-town adventures.', motif:'coast' }
});
export function marketPostcard(market) {
  if (!Object.hasOwn(cityNotes,market)) return null;
  return {...cityNotes[market], market, illustrative:true};
}
const stampLabels = Object.freeze({
  'sandbox-cafe': ['Coffee corner','☕'],
  'sandbox-library': ['Story seeker','✦'],
  'sandbox-repair': ['Fix-it friend','⚒'],
  'sandbox-market': ['Market wanderer','❋'],
  'sandbox-trail': ['Community helper','♡']
});
export function passportPages(stamps, {demo=false}={}) {
  if(demo!==true || !Array.isArray(stamps)) return [];
  const selected = new Set(stamps);
  return markets.map(market => ({
    market:market.id, name:market.name,
    stamps:fixtures.filter(f=>f.market===market.id && selected.has(f.id)).map(f=>({
      id:f.id, label:stampLabels[f.id][0], symbol:stampLabels[f.id][1],
      synthetic:true, economic_value:false
    }))
  })).filter(page=>page.stamps.length);
}
