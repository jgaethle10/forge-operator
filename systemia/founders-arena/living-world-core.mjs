// Pure source-only prototype. The host must authenticate actors and serialize mutations.
function livingWorldCore(){
 const MAX_RADIUS=24, MAX_PLAYERS=128;
 const fail=(code)=>{throw new Error(code)};
 const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
 const key=(q,r)=>`${q},${r}`;
 const distance=(q,r)=>Math.max(Math.abs(q),Math.abs(r),Math.abs(q+r));
 const clone=x=>JSON.parse(JSON.stringify(x));
 const hash=(seed,q,r)=>{let h=(seed^Math.imul(q,374761393)^Math.imul(r,668265263))>>>0;h=Math.imul(h^(h>>>13),1274126177);return (h^(h>>>16))>>>0};
 function terrain(seed,q,r){const n=hash(seed,q,r)%100;return n<16?'water':n<28?'mountain':n<52?'forest':'plains'}
 function expand(world,radius){
   if(!integer(radius,world.radius,MAX_RADIUS))fail('radius_limit');
   for(let q=-radius;q<=radius;q++)for(let r=-radius;r<=radius;r++){
     if(distance(q,r)>radius)continue;
     const id=key(q,r);if(!Object.hasOwn(world.tiles,id))world.tiles[id]={q,r,terrain:terrain(world.seed,q,r),owner:null,settlement:false};
   }
   world.radius=radius;
 }
 function createWorld(seed=42){
   if(!integer(seed,0,0xffffffff))fail('invalid_seed');
   const w={schema:'evercraft.founders-arena.living-world.v1',seed,radius:0,revision:0,tick:0,players:{},tiles:{},history:[],offers:[],shipments:[],expeditions:[]};
   expand(w,4);return w;
 }
 // Fixed modern-Earth scenario. Grid centers sample generalized land polygons.
 // q/r remain axial coordinates; longitude seam is intentionally not wrapped.
 function createEarthWorld(atlas,seed=42){
   if(atlas?.schema!=='evercraft.founders-arena.research-atlas.v1'||atlas.version!==1||!Array.isArray(atlas.geometry?.rings))fail('earth_atlas_required');
   const w=createWorld(seed);w.tiles={};w.radius=24;
   w.geography={id:'earth-coastline-v1',atlasVersion:1,sourceBlob:atlas.geometry.upstreamBlob,landMask:'Natural Earth 1:110m modern center samples',terrain:'synthetic gameplay classes',longitudeWrap:false,cellDegrees:7.5};
   const inside=(lon,lat,ring)=>{let hit=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const [x,y]=ring[i],[u,v]=ring[j];if((y>lat)!==(v>lat)&&lon<(u-x)*(lat-y)/(v-y)+x)hit=!hit;
   }return hit};
   for(let r=-12;r<12;r++)for(let q=-31;q<=31;q++){
     const lon=(q+r/2+.5)*7.5,lat=(r+.5)*7.5;
     if(lon< -180||lon>=180)continue;
     const land=atlas.geometry.rings.some(ring=>inside(lon,lat,ring));
     const n=hash(seed,q,r)%100;
     const kind=!land?'water':n<15?'mountain':n<45?'forest':'plains';
     w.tiles[key(q,r)]={q,r,lon,lat,cellId:'earth-v1:'+q+':'+r,terrain:kind,owner:null,settlement:false};
   }
   return w;
 }
 // Separate fresh-world experiments only. Modern relief plus a global
 // offset is a sensitivity scenario, NOT a dated paleogeographic reconstruction.
 function createReliefWorld(atlas,relief,seaLevelM=0,seed=42){
   if(!integer(seaLevelM,-150,100))fail('invalid_sea_level');
   if(relief?.schema!=='evercraft.founders-arena.relief-samples.v1'||!['synthetic_fixture','owner_reviewed_etopo2022'].includes(relief.evidence)||!Array.isArray(relief.samples)||relief.samples.length!==1152)fail('invalid_relief_samples');
   if(relief.evidence==='owner_reviewed_etopo2022'&&(!/^[a-f0-9]{64}$/.test(relief.sourceSha256||'')||relief.source!=='NOAA ETOPO 2022'||relief.crs!=='EPSG:4326'||relief.verticalUnits!=='m'||relief.reviewed!==true))fail('relief_provenance_required');
   const w=createEarthWorld(atlas,seed),seen=new Set();
   for(const s of relief.samples){
     const t=w.tiles[key(s?.q,s?.r)];
     if(!t||seen.has(t.cellId)||s.lon!==t.lon||s.lat!==t.lat||!integer(s.elevationM,-12000,10000))fail('invalid_relief_sample');
     seen.add(t.cellId);t.elevationM=s.elevationM;t.relativeElevationM=s.elevationM-seaLevelM;
     t.terrain=t.relativeElevationM<=0?'water':t.relativeElevationM>=1500?'mountain':hash(seed,t.q,t.r)%100<35?'forest':'plains';
   }
   w.geography={...w.geography,id:'earth-relief-v1',source:relief.evidence,reliefSha256:relief.sourceSha256??null,seaLevelM,landMask:'relief center samples compared with uniform sea-level offset',terrain:'sampled elevation; simulated vegetation and mountain threshold',historicalReconstruction:false};
   return w;
 }
 // Abstract district plots, not geographic parcels. Zero reserved for settlement.
 // Existing saves derive deterministic positions without changing stored state.
 function districtLayout(t){
   const rows=[];
   if(t.settlement||t.construction?.kind==='town')rows.push({plot:0,kind:t.construction?'town':t.town?'town':t.colony?'colony':'capital',state:t.construction?'constructing':'built'});
   const kinds=[['farm',1],['housing',2],[t.facility,3],['rail',4],['port',5],['road',6]].filter(([kind])=>kind&&(kind===t.facility||t[kind]===true));
   const used=new Set([0]);
   for(const [kind] of kinds){const plot=t.plots?.[kind];if(integer(plot,1,11)&&!used.has(plot)){rows.push({plot,kind,state:'built'});used.add(plot)}}
   for(const [kind,preferred] of kinds){if(rows.some(x=>x.kind===kind))continue;let plot=preferred;if(used.has(plot))plot=Array.from({length:11},(_,i)=>i+1).find(i=>!used.has(i));rows.push({plot,kind,state:'built'});used.add(plot)}
   return rows.sort((a,b)=>a.plot-b.plot);
 }
 const validateActor=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,48}$/.test(id)&&!['__proto__','constructor','prototype'].includes(id);
 function claimable(tile){return tile&&tile.owner===null&&!tile.settlement&&(tile.terrain==='forest'||tile.terrain==='plains')}
 function available(w){
   const settlements=Object.values(w.tiles).filter(t=>t.settlement);
   return Object.values(w.tiles).filter(t=>(!!w.geography||distance(t.q,t.r)>=Math.max(1,w.radius-1))&&claimable(t)&&settlements.every(p=>distance(t.q-p.q,t.r-p.r)>=3)).sort((a,b)=>distance(b.q,b.r)-distance(a.q,a.r)||a.q-b.q||a.r-b.r);
 }
 // Rail network is anchored at the capital, and never crosses another
 // civilization's land. Connectivity is recomputed from authoritative tiles.
 function railNetwork(w,actor){
   const p=w.players[actor],reached=new Set();
   if(!p)return reached;
   const capital=w.tiles[key(p.q,p.r)];
   if(!capital||capital.owner!==actor)return reached;
   reached.add(key(capital.q,capital.r));
   const queue=[capital];
   const dirs=[[1,0],[-1,0],[0,1],[0,-1],[1,-1],[-1,1]];
   for(let i=0;i<queue.length;i++)for(const [dq,dr] of dirs){
     const k=key(queue[i].q+dq,queue[i].r+dr),t=w.tiles[k];
     if(t?.owner===actor&&t.rail===true&&!reached.has(k)){reached.add(k);queue.push(t)}
   }
   return reached;
 }
 // Peaceful pilot freight permits dry-land transit; sea entry/exit requires
 // respectively seller and buyer ports. Integer edge costs: rail/sea 1, land 2, port transfer 3.
 function freightRoute(w,seller,buyer,maritime=false,landing=null){
   const a=w.players[seller],b=w.players[buyer],start=key(a.q,a.r),end=landing?key(landing.q,landing.r):key(b.q,b.r);
   const begin='0|'+start;
   const dist=new Map([[begin,0]]),prev=new Map(),buckets=[[begin]];
   const dirs=[[1,0],[-1,0],[0,1],[0,-1],[1,-1],[-1,1]];
   const networks=new Map();
   const linked=t=>{if(!t.owner)return false;if(!networks.has(t.owner))networks.set(t.owner,railNetwork(w,t.owner));return networks.get(t.owner).has(key(t.q,t.r))};
   for(let d=0;d<buckets.length;d++){
     for(const state of buckets[d]||[]){
       if(dist.get(state)!==d)continue;
       const [phaseText,k]=state.split('|'),phase=Number(phaseText);
       if(k===end&&(!maritime||phase===2)){
         const route=[];let v=state;
         while(v!==undefined){const [p,loc]=v.split('|'),t=w.tiles[loc];route.push({q:t.q,r:t.r,...(maritime?{mode:Number(p)===1?'sea':'land'}:{})});v=prev.get(v)}
         return {route:route.reverse(),travelTicks:Math.max(1,Math.ceil(d/4)),travelCost:d};
       }
       const t=w.tiles[k];
       for(const [dq,dr] of dirs){
         const next=key(t.q+dq,t.r+dr),n=w.tiles[next];
         if(!n)continue;
         let nextPhase=phase,cost;
         if(n.terrain==='water'){
           if(!maritime||phase===2)continue;
           if(phase===0&&!(t.port===true&&t.owner===seller))continue;
           nextPhase=1;cost=phase===0?3:1;
         }else if(phase===1){
           if(landing?next!==end:!(n.port===true&&n.owner===buyer))continue;
           nextPhase=2;cost=3;
         }else{
           const rail=t.owner&&t.owner===n.owner&&linked(t)&&linked(n);
           cost=rail?1:2;
         }
         const ns=nextPhase+'|'+next,nd=d+cost;
         if(nd>=(dist.get(ns)??Infinity))continue;
         dist.set(ns,nd);prev.set(ns,state);(buckets[nd]??=[]).push(ns);
       }
     }
   }
   fail('freight_route_unavailable');
 }
 function apply(world,command,actor){
   if(!command||typeof command!=='object')fail('invalid_command');
   if(command.expectedRevision!==world.revision)fail('revision_conflict');
   if(!validateActor(actor))fail('invalid_actor');
   const w=clone(world);
   w.offers=(w.offers||[]).filter(o=>o.expires>w.tick);
   w.shipments??=[];w.expeditions??=[];
   for(const p of Object.values(w.players)){p.timber??=0;p.ore??=0;p.iron??=0;}
   const log={revision:w.revision+1,tick:w.tick,actor,type:command.type};
   if(command.type==='join'){
     if(Object.hasOwn(w.players,actor))fail('already_joined');
     if(Object.keys(w.players).length>=MAX_PLAYERS)fail('world_capacity');
     if(typeof command.name!=='string'||! /^[A-Za-z0-9][A-Za-z0-9 _-]{0,31}$/.test(command.name))fail('invalid_name');
     if(Object.values(w.players).some(p=>p.name.toLowerCase()===command.name.toLowerCase()))fail('name_taken');
     let candidates=available(w);
     if(!!w.geography&&(command.q!==undefined||command.r!==undefined)){
       const chosen=candidates.find(t=>t.q===command.q&&t.r===command.r);if(!chosen)fail('founding_site_unavailable');candidates=[chosen];
     }
     if(!w.geography&&candidates.length<3&&w.radius<MAX_RADIUS){expand(w,Math.min(MAX_RADIUS,w.radius+2));candidates=available(w)}
     if(!candidates.length)fail('frontier_full');
     const t=candidates[0];
     t.owner=actor;t.settlement=true;
     w.players[actor]={name:command.name,q:t.q,r:t.r,food:10,gold:5,timber:0,ore:0,iron:0,lastActionTick:-1};
     log.q=t.q;log.r=t.r;log.radius=w.radius;
   }else if(command.type==='claim'){
     if(!Object.hasOwn(w.players,actor))fail('not_joined');
     const p=w.players[actor];
     if(p.lastActionTick===w.tick)fail('action_already_used');
     if(!integer(command.q,w.geography?-31:-MAX_RADIUS,w.geography?31:MAX_RADIUS)||!integer(command.r,-MAX_RADIUS,MAX_RADIUS))fail('invalid_coordinates');
     const t=w.tiles[key(command.q,command.r)];
     if(!t||t.owner!==null||t.settlement||!['forest','plains','mountain'].includes(t.terrain))fail('tile_unavailable');
     if(!Object.values(w.tiles).some(n=>n.owner===actor&&distance(n.q-t.q,n.r-t.r)===1))fail('not_adjacent');
     if(p.gold<3)fail('insufficient_gold');
     t.owner=actor;p.gold-=3;p.lastActionTick=w.tick;log.q=t.q;log.r=t.r;
   }else if(command.type==='build'){
     if(!Object.hasOwn(w.players,actor))fail('not_joined');
     const p=w.players[actor];
     if(p.lastActionTick===w.tick)fail('action_already_used');
     if(!integer(command.q,w.geography?-31:-MAX_RADIUS,w.geography?31:MAX_RADIUS)||!integer(command.r,-MAX_RADIUS,MAX_RADIUS))fail('invalid_coordinates');
     const t=w.tiles[key(command.q,command.r)];
     if(!t||t.owner!==actor)fail('facility_site_unavailable');
     const kind=command.facility;
     const priorLayout=districtLayout(t);let plot=null;
     if(['farm','housing','mine','smelter','rail','port','road'].includes(kind)){
       const taken=new Set(priorLayout.map(x=>x.plot));taken.add(0);
       if(command.plot!==undefined){if(!integer(command.plot,1,11))fail('invalid_plot');if(taken.has(command.plot))fail('plot_occupied');plot=command.plot;}
       else{const preferred={farm:1,housing:2,mine:3,smelter:3,rail:4,port:5,road:6}[kind];plot=taken.has(preferred)?Array.from({length:11},(_,i)=>i+1).find(i=>!taken.has(i)):preferred;}
       if(plot===undefined)fail('plot_occupied');
     }else if(command.plot!==undefined&&(kind!=='town'||command.plot!==0))fail('invalid_plot');
     if(kind==='road'){
       if(!p.civic)fail('civic_charter_required');
       if(t.road||!t.settlement||!['forest','plains'].includes(t.terrain))fail('road_site_unavailable');
       if(p.gold<3)fail('insufficient_gold');
       if(p.timber<1)fail('insufficient_goods');
       p.gold-=3;p.timber--;t.road=true;p.lastActionTick=w.tick;
       Object.assign(log,{q:t.q,r:t.r,facility:kind,goldCost:3,timberCost:1});
     }else if(kind==='town'){
       if(!p.civic)fail('civic_charter_required');
       if(t.settlement||t.construction||!['plains','forest'].includes(t.terrain))fail('town_site_unavailable');
       if(!Object.values(w.tiles).some(n=>n.owner===actor&&n.settlement&&distance(n.q-t.q,n.r-t.r)<=2))fail('town_network_required');
       if(Object.values(w.tiles).some(n=>n.owner===actor&&n.construction))fail('construction_capacity');
       if(p.gold<10)fail('insufficient_gold');
       if(p.timber<5||p.food<4)fail('insufficient_goods');
       p.gold-=10;p.timber-=5;p.food-=4;p.lastActionTick=w.tick;
       t.construction={kind:'town',started:w.tick,complete:w.tick+2};
       Object.assign(log,{q:t.q,r:t.r,facility:'town',complete:w.tick+2,goldCost:10,timberCost:5,foodCost:4});
     }else if(kind==='farm'||kind==='housing'){
       if(!p.civic)fail('civic_charter_required');
       if(!['plains','forest'].includes(t.terrain)||t[kind])fail('civic_site_unavailable');
       const gold=kind==='farm'?4:5,timber=kind==='farm'?1:3;
       if(p.gold<gold)fail('insufficient_gold');
       if(p.timber<timber)fail('insufficient_goods');
       p.gold-=gold;p.timber-=timber;t[kind]=true;p.lastActionTick=w.tick;
       Object.assign(log,{q:t.q,r:t.r,facility:kind,goldCost:gold,timberCost:timber});
     }else if(kind==='port'){
       if(t.port||!['forest','plains'].includes(t.terrain)||!Object.values(w.tiles).some(n=>n.terrain==='water'&&distance(n.q-t.q,n.r-t.r)===1))fail('port_site_unavailable');
       if(p.gold<8)fail('insufficient_gold');
       if(p.timber<4)fail('insufficient_goods');
       p.gold-=8;p.timber-=4;t.port=true;p.lastActionTick=w.tick;
       Object.assign(log,{q:t.q,r:t.r,facility:'port',goldCost:8,timberCost:4});
     }else if(kind==='rail'){
       if(t.rail||t.settlement||t.terrain==='water')fail('rail_site_unavailable');
       const network=railNetwork(w,actor);
       if(!Object.values(w.tiles).some(n=>network.has(key(n.q,n.r))&&distance(n.q-t.q,n.r-t.r)===1))fail('rail_disconnected');
       if(p.gold<4)fail('insufficient_gold');
       if(p.iron<2||p.timber<1)fail('insufficient_goods');
       p.gold-=4;p.iron-=2;p.timber--;t.rail=true;p.lastActionTick=w.tick;
       Object.assign(log,{q:t.q,r:t.r,facility:'rail',goldCost:4,timberCost:1,ironCost:2});
     }else{
     if(t.facility)fail('facility_site_unavailable');
     if(!['mine','smelter'].includes(kind))fail('invalid_facility');
     if(kind==='mine'?t.terrain!=='mountain':t.terrain!=='plains')fail('facility_terrain');
     const gold=kind==='mine'?6:8,timber=kind==='mine'?2:3;
     if(p.gold<gold)fail('insufficient_gold');
     if(p.timber<timber)fail('insufficient_goods');
     p.gold-=gold;p.timber-=timber;t.facility=kind;p.lastActionTick=w.tick;
     Object.assign(log,{q:t.q,r:t.r,facility:kind,goldCost:gold,timberCost:timber});
     }
     if(plot!==null){t.plots??={};for(const row of priorLayout){if(row.plot!==0)t.plots[row.kind]=row.plot}t.plots[kind]=plot;log.plot=plot;}
   }else if(command.type==='research_space'){
     if(!Object.hasOwn(w.players,actor))fail('not_joined');
     const p=w.players[actor];
     if(!p.civic)fail('civic_charter_required');
     if(p.lastActionTick===w.tick)fail('action_already_used');
     p.space??={level:0,mission:null,habitat:null};
     const costs=[{gold:12,iron:2},{gold:20,iron:4},{gold:30,iron:6}];
     const cost=costs[p.space.level];
     if(!cost)fail('space_research_complete');
     if(p.gold<cost.gold)fail('insufficient_gold');
     if(p.iron<cost.iron)fail('insufficient_goods');
     p.gold-=cost.gold;p.iron-=cost.iron;p.space.level++;p.lastActionTick=w.tick;
     Object.assign(log,{level:p.space.level,technology:['orbital engineering','closed-loop life support','planetary settlement'][p.space.level-1],goldCost:cost.gold,ironCost:cost.iron});
   }else if(command.type==='launch_ark'){
     if(!Object.hasOwn(w.players,actor))fail('not_joined');
     const p=w.players[actor],s=p.space;
     if(!p.civic||!s||s.level!==3)fail('space_technology_required');
     if(p.lastActionTick===w.tick)fail('action_already_used');
     if(s.mission||s.habitat)fail('ark_already_launched');
     if(p.civic.population<6)fail('insufficient_population');
     if(p.gold<40)fail('insufficient_gold');
     if(p.iron<12||p.timber<8||p.food<16)fail('insufficient_goods');
     p.gold-=40;p.iron-=12;p.timber-=8;p.food-=16;p.civic.population-=2;p.lastActionTick=w.tick;
     s.mission={planet:'Aster',depart:w.tick,arrive:w.tick+6,crew:2,food:16};
     Object.assign(log,{planet:'Aster',crew:2,arrive:s.mission.arrive});
   }else if(command.type==='civic_charter'){
     if(!Object.hasOwn(w.players,actor))fail('not_joined');
     const p=w.players[actor];
     if(p.civic)fail('charter_already_adopted');
     // Explicit, one-way pilot opt-in. Existing worlds retain legacy economy.
     p.civic={population:4,wellbeing:70,shortageStreak:0,lastFoodDemand:0,lastFoodConsumed:0};
     log.population=4;
   }else if(command.type==='expedition'){
     if(!Object.hasOwn(w.players,actor))fail('not_joined');
     const p=w.players[actor];
     if(p.lastActionTick===w.tick)fail('action_already_used');
     if(!integer(command.q,w.geography?-31:-MAX_RADIUS,w.geography?31:MAX_RADIUS)||!integer(command.r,-MAX_RADIUS,MAX_RADIUS))fail('invalid_coordinates');
     const t=w.tiles[key(command.q,command.r)];
     if(!claimable(t)||!Object.values(w.tiles).some(n=>n.terrain==='water'&&distance(n.q-t.q,n.r-t.r)===1))fail('expedition_site_unavailable');
     if(Object.values(w.tiles).some(n=>n.settlement&&distance(n.q-t.q,n.r-t.r)<3))fail('settlement_spacing');
     if(w.expeditions.length>=128||w.expeditions.some(e=>e.actor===actor))fail('expedition_capacity');
     if(w.expeditions.some(e=>e.q===t.q&&e.r===t.r))fail('expedition_site_unavailable');
     if(p.gold<12)fail('insufficient_gold');
     if(p.timber<6||p.food<8)fail('insufficient_goods');
     const route=freightRoute(w,actor,actor,true,t);
     p.gold-=12;p.timber-=6;p.food-=8;p.lastActionTick=w.tick;
     w.expeditions.push({id:w.revision+1,actor,q:t.q,r:t.r,depart:w.tick,arrive:w.tick+route.travelTicks,route:route.route});
     Object.assign(log,{expeditionId:w.revision+1,q:t.q,r:t.r,arrive:w.tick+route.travelTicks,goldCost:12,timberCost:6,foodCost:8});
   }else if(command.type==='survey'){
     if(!Object.hasOwn(w.players,actor))fail('not_joined');
     const p=w.players[actor];
     if(p.lastActionTick===w.tick)fail('action_already_used');
     if(w.geography)fail('fixed_earth_geography');
     if(w.radius>=MAX_RADIUS)fail('radius_limit');
     if(!Object.values(w.tiles).some(t=>t.owner===actor&&t.port&&distance(t.q,t.r)>=w.radius-1))fail('frontier_port_required');
     if(p.gold<10)fail('insufficient_gold');
     if(p.timber<4)fail('insufficient_goods');
     p.gold-=10;p.timber-=4;p.lastActionTick=w.tick;
     const before=w.radius;expand(w,Math.min(MAX_RADIUS,w.radius+2));
     Object.assign(log,{previousRadius:before,radius:w.radius,goldCost:10,timberCost:4});
   }else if(command.type==='offer'){
     if(!Object.hasOwn(w.players,actor))fail('not_joined');
     const {goods,quantity,price}=command;
     if(!['food','timber','ore','iron'].includes(goods)||!integer(quantity,1,100)||!integer(price,1,1000))fail('invalid_offer');
     if(w.offers.filter(o=>o.seller===actor).length>=4)fail('offer_capacity');
     if(w.players[actor][goods]<quantity)fail('insufficient_goods');
     // Non-escrow listing. Settlement rechecks both balances; no promised inventory.
     const id=w.revision+1;
     w.offers.push({id,seller:actor,goods,quantity,price,expires:w.tick+8});
     Object.assign(log,{offerId:id,goods,quantity,price});
   }else if(command.type==='buy'||command.type==='cancel_offer'){
     if(!Object.hasOwn(w.players,actor))fail('not_joined');
     if(!integer(command.offerId,1,Number.MAX_SAFE_INTEGER))fail('invalid_offer');
     const o=w.offers.find(o=>o.id===command.offerId);
     if(!o)fail('offer_unavailable');
     if(command.type==='cancel_offer'){
       if(o.seller!==actor)fail('offer_authority_required');
     }else{
       if(o.seller===actor)fail('self_trade_denied');
       const seller=w.players[o.seller],buyer=w.players[actor];
       if(!seller||seller[o.goods]<o.quantity)fail('insufficient_goods');
       if(buyer.gold<o.price)fail('insufficient_gold');
       if(seller.gold+o.price>10000||buyer[o.goods]+o.quantity>10000)fail('resource_capacity');
       if(command.delivery!==undefined&&!['instant','freight','maritime'].includes(command.delivery))fail('invalid_delivery');
       if(command.delivery==='freight'||command.delivery==='maritime'){
         if(w.shipments.length>=512||w.shipments.filter(s=>s.buyer===actor).length>=4)fail('freight_capacity');
         const route=freightRoute(w,o.seller,actor,command.delivery==='maritime');
         seller[o.goods]-=o.quantity;buyer.gold-=o.price;seller.gold+=o.price;
         w.shipments.push({id:w.revision+1,seller:o.seller,buyer:actor,goods:o.goods,quantity:o.quantity,price:o.price,depart:w.tick,arrive:w.tick+route.travelTicks,route:route.route,travelCost:route.travelCost,transport:command.delivery});
         log.delivery=command.delivery;log.shipmentId=w.revision+1;log.arrive=w.tick+route.travelTicks;
       }else{
         seller[o.goods]-=o.quantity;buyer[o.goods]+=o.quantity;
         buyer.gold-=o.price;seller.gold+=o.price;
       }
     }
     w.offers=w.offers.filter(x=>x.id!==o.id);
     Object.assign(log,{offerId:o.id,sellerName:w.players[o.seller].name,goods:o.goods,quantity:o.quantity,price:o.price});
   }else if(command.type==='governor'){
     if(!Object.hasOwn(w.players,actor))fail('not_joined');
     if(!['manual','growth','reserve'].includes(command.mode))fail('invalid_governor');
     if(command.mode==='manual'){
       w.players[actor].governor={mode:'manual',until:w.tick};
     }else{
       if(!integer(command.duration,1,12))fail('invalid_governor_duration');
       w.players[actor].governor={mode:command.mode,until:w.tick+command.duration};
     }
     log.mode=command.mode;log.until=w.players[actor].governor.until;
   }else if(command.type==='advance'){
     // This identity must be bound by a trusted server to an authorized operator,
     // never copied from an untrusted client request.
     if(actor!=='world-clock')fail('clock_authority_required');
     // Delegation runs once at the close of the old tick, only if no human
     // land claim occurred this tick. No conflict, war, transfer, or diplomacy.
     const stewardship=[];
     for(const id of Object.keys(w.players).sort()){
       const p=w.players[id],g=p.governor;
       if(!g||g.mode!=='growth'||g.until<=w.tick||p.lastActionTick===w.tick||p.gold<8)continue;
       const owned=Object.values(w.tiles).filter(t=>t.owner===id);
       const target=Object.values(w.tiles).filter(t=>claimable(t)&&owned.some(n=>distance(n.q-t.q,n.r-t.r)===1)).sort((a,b)=>(a.terrain==='plains'?0:1)-(b.terrain==='plains'?0:1)||a.q-b.q||a.r-b.r)[0];
       if(!target)continue;
       target.owner=id;p.gold-=3;p.lastActionTick=w.tick;
       stewardship.push({civilization:p.name,q:target.q,r:target.r,action:'claim',cost:3});
     }
     w.tick++;
     for(const p of Object.values(w.players))if(p.governor&&p.governor.mode!=='manual'&&p.governor.until<=w.tick)p.governor={mode:'manual',until:w.tick};
     log.stewardship=stewardship;
     const completedConstruction=[];
     for(const t of Object.values(w.tiles)){
       if(t.construction?.kind!=='town'||t.construction.complete>w.tick)continue;
       if(t.owner&&w.players[t.owner]&&!t.settlement&&['plains','forest'].includes(t.terrain)){
         t.settlement=true;t.town=true;
         completedConstruction.push({civilization:w.players[t.owner].name,q:t.q,r:t.r,kind:'town',housingAdded:8});
       }
       delete t.construction;
     }
     log.completedConstruction=completedConstruction;
     const industrial=[],logistics=[];
     for(const [id,p] of Object.entries(w.players)){
       const tiles=Object.values(w.tiles).filter(t=>t.owner===id);
       p.food=Math.min(10000,p.food+tiles.length+2*tiles.filter(t=>t.farm===true).length);p.gold=Math.min(10000,p.gold+1+tiles.filter(t=>t.terrain==='plains').length+tiles.filter(t=>t.road===true&&t.settlement).length);
       const network=railNetwork(w,id);
       const railTimber=tiles.filter(t=>t.rail&&network.has(key(t.q,t.r))&&t.terrain==='forest').length;
       const railOre=tiles.filter(t=>t.rail&&network.has(key(t.q,t.r))&&t.facility==='mine').length;
       const baseTimber=tiles.filter(t=>t.terrain==='forest').length;
       const baseOre=2*tiles.filter(t=>t.facility==='mine').length;
       const extraTimber=Math.min(railTimber,Math.max(0,10000-p.timber-baseTimber));
       const extraOre=Math.min(railOre,Math.max(0,10000-p.ore-baseOre));
       p.timber=Math.min(10000,p.timber+baseTimber+extraTimber);
       const oreBefore=p.ore;
       p.ore=Math.min(10000,p.ore+baseOre+extraOre);
       if(network.size>1)logistics.push({civilization:p.name,connectedRailHexes:network.size-1,extraTimber,extraOre});
       const mined=p.ore-oreBefore;
       const batches=Math.min(tiles.filter(t=>t.facility==='smelter').length,Math.floor(p.ore/2),p.timber,10000-p.iron);
       p.ore-=2*batches;p.timber-=batches;p.iron+=batches;
       if(mined||batches)industrial.push({civilization:p.name,oreProduced:mined,oreConsumed:2*batches,timberConsumed:batches,ironProduced:batches});
     }
     // Deliver after production. Cargo waits intact when storage is full.
     const delivered=[];
     w.shipments=w.shipments.filter(s=>{
       if(s.arrive>w.tick)return true;
       const p=w.players[s.buyer];
       if(!p||p[s.goods]+s.quantity>10000)return true;
       p[s.goods]+=s.quantity;
       delivered.push({shipmentId:s.id,buyerName:p.name,sellerName:w.players[s.seller].name,goods:s.goods,quantity:s.quantity});
       return false;
     });
     // Citizens eat after freight arrives; all arithmetic uses integer game units.
     const demographics=[];
     for(const [id,p] of Object.entries(w.players)){
       if(!p.civic)continue;
       const c=p.civic,tiles=Object.values(w.tiles).filter(t=>t.owner===id);
       const housing=Math.min(10000,8*tiles.filter(t=>t.settlement).length+4*tiles.filter(t=>t.housing===true).length);
       const before=c.population,demand=Math.ceil(before/4),consumed=Math.min(p.food,demand);
       p.food-=consumed;c.lastFoodDemand=demand;c.lastFoodConsumed=consumed;
       if(consumed<demand){
         c.shortageStreak=Math.min(3,c.shortageStreak+1);c.wellbeing=Math.max(0,c.wellbeing-8);
         if(c.shortageStreak>=3)c.population=Math.max(1,before-1);
       }else{
         c.shortageStreak=0;c.wellbeing=Math.min(100,c.wellbeing+2);
         if(w.tick%4===0&&p.food>=demand*2&&before<housing&&c.wellbeing>=60)c.population=before+1;
       }
       demographics.push({civilization:p.name,population:c.population,change:c.population-before,housing,foodDemand:demand,foodConsumed:consumed,wellbeing:c.wellbeing});
     }
     // Aster is an abstract second planetary home, with its own isolated
     // closed-loop stocks. No Earth resource credit or automatic evacuation.
     const spaceEvents=[];
     for(const p of Object.values(w.players)){
       const s=p.space;if(!s)continue;
       if(s.mission&&s.mission.arrive<=w.tick){
         s.habitat={planet:s.mission.planet,population:s.mission.crew,food:s.mission.food,capacity:8,established:w.tick};
         s.mission=null;spaceEvents.push({civilization:p.name,event:'habitat_founded',planet:'Aster',population:s.habitat.population});
       }else if(s.habitat){
         const h=s.habitat,demand=Math.ceil(h.population/2);
         h.food=Math.min(100,Math.max(0,h.food+2-demand));
         if(w.tick%6===0&&h.food>=12&&h.population<4&&h.population<h.capacity)h.population++;
         spaceEvents.push({civilization:p.name,event:'habitat_cycle',planet:h.planet,population:h.population,food:h.food});
       }
     }
     log.spaceEvents=spaceEvents;
     log.demographics=demographics;
     const landings=[];
     w.expeditions=w.expeditions.filter(e=>{
       if(e.arrive>w.tick)return true;
       const t=w.tiles[key(e.q,e.r)];
       const success=!!(w.players[e.actor]&&claimable(t)&&!Object.values(w.tiles).some(n=>n.settlement&&distance(n.q-t.q,n.r-t.r)<3));
       if(success){t.owner=e.actor;t.settlement=true;t.colony=true;t.port=true}
       landings.push({expeditionId:e.id,civilization:w.players[e.actor].name,q:e.q,r:e.r,outcome:success?'founded':'site_lost'});
       return false;
     });
     log.industry=industrial;log.logistics=logistics;log.delivered=delivered;log.landings=landings;
     w.offers=w.offers.filter(o=>o.expires>w.tick);
     log.tick=w.tick;
   }else fail('unknown_command');
   if(command.type==='join'&&actor==='world-clock')fail('reserved_identity');
   w.revision++;w.history.push(log);return w;
 }
 function publicSnapshot(world){
   return {schema:world.schema,seed:world.seed,radius:world.radius,...(world.geography?{geography:clone(world.geography)}:{}),revision:world.revision,tick:world.tick,tiles:clone(Object.values(world.tiles).map(t=>({...t,...(t.owner?{district:districtLayout(t)}:{}),owner:t.owner===null?null:world.players[t.owner].name}))),civilizations:Object.values(world.players).map(p=>({name:p.name,q:p.q,r:p.r,...(p.civic?{population:p.civic.population,wellbeing:p.civic.wellbeing}:{}) ,...(p.space?{space:clone(p.space)}:{})})),offers:(world.offers||[]).filter(o=>o.expires>world.tick).map(({seller,...o})=>({...o,sellerName:world.players[seller].name})),shipments:(world.shipments||[]).map(({seller,buyer,...s})=>({...s,sellerName:world.players[seller].name,buyerName:world.players[buyer].name,status:world.tick>=s.arrive?'awaiting_storage':'in_transit'})),expeditions:(world.expeditions||[]).map(({actor,...e})=>({...e,civilization:world.players[actor].name})),history:world.history.slice(-30).map(({actor,...e})=>({...e,civilization:world.players[actor]?.name??'World clock'}))};
 }
 return {createWorld,createEarthWorld,createReliefWorld,apply,publicSnapshot};
}
export const {createWorld,createEarthWorld,createReliefWorld,apply,publicSnapshot}=livingWorldCore();
