import { ownedOfferLink } from './owned-offer-links.mjs';
import { loadPublicProductDiscovery } from './fabric-public-products.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STOP_WORDS=new Set([
  'a','an','and','are','as','at','be','by','for','from','how','i','in','is','it',
  'me','my','of','on','or','the','this','to','we','what','with','you','your',
  'can','cannot','cant','could','need','needs','please','trying','want','wants',
  'help','helps','through','normal','have','has','had','but','not','know','see','take','old','original','some','thing','things',
  'should','would','do','does','did','company','business'
]);

function clean(value,max=4000){
  return String(value??'').trim().slice(0,max);
}

function stemToken(token){
  let value=String(token||'').toLowerCase();
  if(value.length>5&&value.endsWith('ies')) value=value.slice(0,-3)+'y';
  else if(value.length>5&&value.endsWith('ing')) value=value.slice(0,-3);
  else if(value.length>4&&value.endsWith('ed')) value=value.slice(0,-2);
  else if(value.length>4&&value.endsWith('es')) value=value.slice(0,-2);
  else if(value.length>3&&value.endsWith('s')) value=value.slice(0,-1);
  return value;
}

function tokens(value){
  return clean(value).toLowerCase().match(/[a-z0-9]+/g)
    ?.map(stemToken)
    .filter((x)=>x.length>1&&!STOP_WORDS.has(x))||[];
}

function normalizedId(value){
  const id=clean(value,160);
  if(!/^[a-z0-9][a-z0-9._:-]{0,159}$/i.test(id)) throw new Error('fabric_public_id_invalid');
  return id;
}

function safeUrl(value){
  const raw=clean(value,2000);
  if(!raw) return null;
  const url=new URL(raw);
  if(url.protocol!=='https:') throw new Error('fabric_connection_url_must_use_https');
  if(url.username||url.password) throw new Error('fabric_connection_url_credentials_not_allowed');
  return url.toString();
}

function normalizeUseWhen(value){
  if(!Array.isArray(value)) return [];
  return value.map((item)=>clean(item,180)).filter(Boolean).slice(0,16);
}

function normalizeEntryPaidOffer(value){
  if(!value||typeof value!=='object'||Array.isArray(value)) return null;
  const name=clean(value.name,180);
  if(!name) return null;
  const normalizedPrice=Number(value.price_usd_normalized ?? value.price_usd);
  return {
    name,
    price:clean(value.price,80)||null,
    price_usd_normalized:Number.isFinite(normalizedPrice)?normalizedPrice:null,
    billing:clean(value.billing,80)||null,
    fulfillment:clean(value.fulfillment,120)||null,
    scope:clean(value.scope,600)||null,
  };
}

function normalizeConnection(item={}){
  const type=clean(item.type||item.kind||'human',40).toLowerCase();
  if(!['mcp','openapi','a2a','human','website','docs'].includes(type)){
    throw new Error('fabric_connection_type_invalid');
  }
  return {
    type,
    label:clean(item.label||type,120),
    url:safeUrl(item.url),
    state:clean(item.state||'available',80),
  };
}

// Verified, explicitly scoped human form continuation for ChatGPT/agent discovery.
// Distinct from the MCP connections array: this is transitional provider-hosted
// buyer intake, never a directly executable charge or owned checkout backend.
export function approvedHumanBuyerOptions(publicId,capability,{
  buyerCatalogPath='',crosswalkPath=''
}={}){
  const moduleDir=path.dirname(fileURLToPath(import.meta.url));
  const buyerFile=buyerCatalogPath||path.resolve(moduleDir,'../../public/.well-known/evercraft-payments-buyer-doors.json');
  const mapFile=crosswalkPath||path.resolve(moduleDir,'../../public/.well-known/evercraft-fabric-human-buyer-handoffs.json');
  try{
    const buyer=JSON.parse(fs.readFileSync(buyerFile,'utf8'));
    const handoffs=JSON.parse(fs.readFileSync(mapFile,'utf8'));
    const home='https://findmypart.base44.app/functions/evercraftBuy';
    if(!capability||capability.public_id!==publicId||capability.commercial_state!=='sell_now'||
      buyer.schema!=='evercraft.payments.public-buyer-doors.v1'||
      handoffs.schema!=='evercraft.fabric.verified-human-handoffs.v1'||
      buyer.live_buyer_home!==home||buyer.revenue_verified_usd!==null||
      buyer.buyer_link_observation?.method!=='external_http_get_only'||
      buyer.buyer_link_observation?.passed_offer_count!==buyer.offers?.length||
      buyer.buyer_link_observation?.provider_receipt_observed!==false) return [];
    if(!Array.isArray(handoffs.capabilities)) return [];
    const matches=handoffs.capabilities.filter(x=>x.public_id===publicId);
    if(matches.length!==1) return [];
    const mapping=matches[0];
    if(!Array.isArray(mapping.offer_slugs)||!mapping.offer_slugs.length||
       new Set(mapping.offer_slugs).size!==mapping.offer_slugs.length||
       !mapping.offer_slugs.includes(mapping.primary_offer_slug)) return [];
    const primary=buyer.offers.find(x=>x.slug===mapping.primary_offer_slug);
    const entryCents=Math.round(Number(capability.entry_paid_offer?.price_usd_normalized)*100);
    if(!primary||!Number.isSafeInteger(entryCents)||entryCents!==primary.amount_cents) return [];
    const options=[];
    for(const slug of mapping.offer_slugs){
      const rows=buyer.offers.filter(x=>x.slug===slug);
      if(rows.length!==1) return [];
      const offer=rows[0];
      const url=home+'?offer='+encodeURIComponent(slug);
      if(offer.buyer_url!==url||offer.payment_receipt_state!=='not_observed'||
         !Number.isSafeInteger(offer.amount_cents)||offer.amount_cents<=0||
         offer.currency!=='usd'||typeof offer.title!=='string'||!offer.title.trim()) return [];
      options.push({
        offer_slug:slug,offer_name:offer.title,price_cents:offer.amount_cents,
        currency:'usd',human_form_url:url,
        form_evidence:'exact_offer_price_form_get_200_observed_2026-10-15',
        hosting:'transitional_provider_hosted',
        source:'evercraft_payments_approved_buyer_directory',
        buyer_confirmation_required:true,checkout_created:false,
        payment_verified:false,fulfillment_verified:false,
        notice:'Opening this form is not an order. Checkout and delivery require separate human authorization and verified paid receipt.',
      });
    }
    return options;
  }catch{
    // Missing, contradictory or malformed payment source => no suggested buyer links.
    return [];
  }
}

export function loadFabricCatalogFromRepository({catalogPath=''}={}){
  const moduleDir=path.dirname(fileURLToPath(import.meta.url));
  const resolved=catalogPath
    ? path.resolve(catalogPath)
    : path.resolve(moduleDir,'../../public/chum/capabilities.json');
  if(!fs.existsSync(resolved)) throw new Error('fabric_catalog_source_missing');
  const source=JSON.parse(fs.readFileSync(resolved,'utf8'));
  const rows=Array.isArray(source?.capabilities)?source.capabilities:[];
  const universalMcp=safeUrl(source?.universal_mcp||'');
  const mapped=rows.map((item)=>{
    const connections=[];
    const direct=item?.direct_specialist;
    if(
      direct &&
      String(direct.registry_state||'').toLowerCase()==='published' &&
      direct.mcp
    ){
      connections.push({
        type:'mcp',
        label:clean(direct.product||item.name||'Evercraft specialist',120),
        url:direct.mcp,
        state:clean(direct.route_state||'available',80),
      });
    }
    if(universalMcp && !connections.some((x)=>x.url===universalMcp)){
      connections.push({
        type:'mcp',
        label:'Evercraft universal MCP',
        url:universalMcp,
        state:'fallback_available',
      });
    }
    const ownedCapabilityUrl='https://fabric.systemiacommandcenters.com/capabilities/'+encodeURIComponent(String(item.public_id||''));
    connections.push({
      type:'website',
      label:clean((item.name||'Evercraft')+' owned public surface',120),
      url:ownedCapabilityUrl,
      state:'public',
    });
    if(item.llms_url){
      connections.push({
        type:'docs',
        label:clean((item.name||'Evercraft')+' LLM guide',120),
        url:item.llms_url,
        state:'public',
      });
    }
    return {
      public_id:item.public_id,
      name:item.name,
      description:clean(
        item.problem ||
        (Array.isArray(item.use_when)?item.use_when.join('; '):'') ||
        item.invocation_status ||
        item.pricing ||
        'Evercraft public capability.',
        1200
      ),
      keywords:[
        ...(Array.isArray(item.intent_terms)?item.intent_terms:[]),
        ...(Array.isArray(item.use_when)?item.use_when:[]),
      ].slice(0,32),
      state:clean(item.machine_state||item.commercial_state||'available',80),
      commercial_state:clean(item.commercial_state||'',80)||null,
      category:clean(item.category||'',120)||null,
      pricing:clean(item.pricing||'',900)||null,
      use_when:normalizeUseWhen(item.use_when),
      entry_paid_offer:normalizeEntryPaidOffer(item.entry_paid_offer),
      start_url_state:clean(item.start_url_state||'',120)||null,
      preferred_agent_route:clean(item.preferred_agent_route||'',120)||null,
      connections,
    };
  });
  // Supplement the generated machine-catalog projection with explicitly declared
  // discovery-only pilot doors. Do not add them to custom fixture catalogs.
  // A generated canonical entry wins if the product later graduates into it.
  if(!catalogPath){
    const supplementalPath=path.resolve(moduleDir,'./fabric-catalog-supplements.json');
    if(fs.existsSync(supplementalPath)){
      const supplemental=JSON.parse(fs.readFileSync(supplementalPath,'utf8'));
      if(supplemental?.schema!=='evercraft.fabric.catalog-supplements.v1' ||
        !Array.isArray(supplemental.capabilities))throw new Error('fabric_catalog_supplements_invalid');
      const canonicalIds=new Set(mapped.map(item=>item.public_id));
      for(const item of supplemental.capabilities){
        if(item?.commercial_state!=='discovery_only' || item?.entry_paid_offer!=null)
          throw new Error('fabric_supplement_requires_discovery_only');
        const id=normalizedId(item.public_id);
        if(canonicalIds.has(id))continue;
        mapped.push(item);
        canonicalIds.add(id);
      }
    }
  }
  // Source-derived, read-only product discovery. This deliberately does not
  // edit the authoritative machine-commerce catalog or grant execution/payment.
  // The two public pages passed the GitHub Pages independent HTTPS canary on 2026-10-29.
  if(!catalogPath){
    const productsPath=path.resolve(moduleDir,'../../public/.well-known/evercraft-products.json');
    if(fs.existsSync(productsPath)){
      const products=JSON.parse(fs.readFileSync(productsPath,'utf8'));
      const boardroom=(Array.isArray(products.products)?products.products:[])
        .find(item=>item.product_key==='ai-boardroom' && item.machine_state==='source_discovery_only');
      if(boardroom){
        const intents=Array.isArray(boardroom.intents)?boardroom.intents.map(String).slice(0,16):[];
        const aliases=Array.isArray(boardroom.aliases)?boardroom.aliases.map(String).slice(0,8):[];
        const sourceEntry={
          public_id:'ai-boardroom-decision-review-v1',
          name:'Evercraft AI Boardroom',
          description:'Free private on-device comparison of pasted ChatGPT, Claude, Gemini and other AI answers. Frame a decision and examine stated disagreements and evidence gaps. Optional separate human-scoped decision reviews; no verified automatic multi-LLM debate.',
          keywords:[...intents,...aliases,'free compare AI answers','ChatGPT Claude disagree','compare AI responses free'],
          state:'source_discovery_only',
          commercial_state:'scoped_human_review_offers',
          pricing:'Free private comparison $0. Human-scoped Standard Review $250 and Financial Deep Dive $500, each requiring agreement on scope and delivery. This discovery directory cannot charge or fulfill.',
          use_when:intents,
          entry_paid_offer:null,
          start_url_state:'free_preview_https_verified_no_payment',
          preferred_agent_route:'universal_fallback',
          connections:[
            ...(universalMcp?[{type:'mcp',label:'Evercraft universal MCP',url:universalMcp,state:'read_only_discovery_only'}]:[]),
            {type:'website',label:'Free AI answer comparison',url:'https://jgaethle10.github.io/forge-operator/mesh/ai-boardroom/compare/',state:'public_https_verified_2026_10_29'},
            {type:'website',label:'Evercraft Boardroom executive chamber',url:'https://jgaethle10.github.io/forge-operator/mesh/ai-boardroom/',state:'public_https_verified_2026_10_29'},
            ...(boardroom.discovery_url?[{type:'docs',label:'AI Boardroom source-backed product descriptor',url:boardroom.discovery_url,state:'source_backed'}]:[]),
          ]
        };
        const existing=mapped.findIndex(item=>item.public_id==='ai-boardroom-decision-review-v1');
        if(existing>=0){
          // Preserve the independently generated record's identity, but keep
          // truthful no-charge preview and direct public website connections.
          mapped[existing]={...mapped[existing],...sourceEntry};
        }else mapped.push(sourceEntry);
      }
    }
  }
  // An externally verified ForensiScope inquiry door is not a paid checkout,
  // executable MCP endpoint, file uploader, or automated fulfillment system.
  // Source-based routing makes the first buyer click product-specific rather
  // than dropping customers on the generic capability directory.
  if(!catalogPath){
    const buyerUrl='https://jgaethle10.github.io/forge-operator/forensiscope/';
    const discoveryPath=path.resolve(moduleDir,'../../public/forensiscope/discovery.json');
    if(fs.existsSync(discoveryPath)){
      const discovery=JSON.parse(fs.readFileSync(discoveryPath,'utf8'));
      const index=mapped.findIndex(item=>item.public_id==='forensiscope-evidence-review-v1');
      if(index>=0 && discovery?.product_key==='forensiscope' &&
        discovery.start_url===buyerUrl && discovery.canonical_url===buyerUrl &&
        discovery.mcp===null && discovery.commercial?.automated_checkout_available===false &&
        discovery.commercial?.media_upload_available===false){
        const current=mapped[index];
        mapped[index]={
          ...current,
          connections:[
            {type:'website',label:'ForensiScope: request a review (no charge)',
             url:buyerUrl,state:'public_https_verified_human_inquiry_no_checkout'},
            ...current.connections.filter(c=>c.url!==buyerUrl)
          ]
        };
      }
    }
  }
  // Public products are a distinct read-only source from machine-commerce offers.
  // Reuse CHUM's canonical Pain Index: historical/public discovery must not
  // disappear merely because a product has no verified machine checkout.
  // This enrichment is disabled for custom fixture catalogs.
  if(!catalogPath){
    const known=new Set(mapped.map(item=>item.public_id));
    for(const product of loadPublicProductDiscovery()){
      if(known.has(product.public_id)) continue;
      mapped.push(product);
      known.add(product.public_id);
    }
  }
  return normalizeFabricCatalog(mapped);
}

export function normalizeFabricCatalog(input=[]){
  if(!Array.isArray(input)) throw new Error('fabric_catalog_must_be_array');
  if(input.length>256) throw new Error('fabric_catalog_too_large');
  const seen=new Set();
  return input.map((item)=>{
    if(!item||typeof item!=='object'||Array.isArray(item)) throw new Error('fabric_catalog_entry_invalid');
    const publicId=normalizedId(item.public_id||item.id);
    if(seen.has(publicId)) throw new Error('fabric_catalog_duplicate_public_id');
    seen.add(publicId);
    const name=clean(item.name||item.title,160);
    const description=clean(item.description,1200);
    if(!name||!description) throw new Error('fabric_catalog_name_and_description_required');
    const keywords=Array.isArray(item.keywords)
      ? item.keywords.map((x)=>clean(x,120).toLowerCase()).filter(Boolean).slice(0,32)
      : [];
    const owned=ownedOfferLink({...item,public_id:publicId});
    const connections=Array.isArray(item.connections)
      ? item.connections.map(normalizeConnection).filter((x)=>x.url)
      : [];
    return {
      public_id:publicId,
      name,
      description,
      keywords,
      state:clean(item.state||'available',80),
      commercial_state:clean(item.commercial_state||'',80)||null,
      category:clean(item.category||'',120)||null,
      pricing:clean(item.pricing||'',900)||null,
      use_when:normalizeUseWhen(item.use_when),
      entry_paid_offer:normalizeEntryPaidOffer(item.entry_paid_offer),
      start_url_state:owned?'owned_offer_page_available':clean(item.start_url_state||'',120)||null,
      human_offer_url:owned?.human_form_url||null,
      preferred_agent_route:clean(item.preferred_agent_route||'',120)||null,
      connections,
    };
  });
}

function entryTokenSet(entry){
  return new Set([
    ...tokens(entry.name),
    ...tokens(entry.description),
    ...entry.keywords.flatMap(tokens),
  ]);
}

function buildDocumentFrequency(catalog){
  const frequency=new Map();
  for(const entry of catalog){
    for(const token of entryTokenSet(entry)){
      frequency.set(token,(frequency.get(token)||0)+1);
    }
  }
  return frequency;
}

function tokenWeight(token,frequency,total){
  const df=frequency.get(token)||0;
  return 1+Math.log((total+1)/(df+1));
}

function rawIntentSignals(intent){
  const text=clean(intent).toLowerCase();
  const words=new Set(text.match(/[a-z0-9]+/g)||[]);
  const count=(terms)=>terms.reduce((sum,term)=>sum+(words.has(term)?1:0),0);
  return {
    text,
    words,
    financial:count(['payroll','cash','revenue','income','money','dollar','dollars','debt','overdue','behind','owe','owed','wage','wages','funding','capital','financing']),
    operational:count(['subcontractor','contractor','job','project','delay','delayed','overrun','crew','restoration','rework']),
    compliance:count(['fine','fines','penalty','penalties','compliance','labor','wage','wages'])+(/l\\s*&\\s*i/.test(text)?1:0),
  };
}

function hasAnyRawSignal(signals,terms){
  return terms.some((term)=>term.includes(' ')?signals.text.includes(term):signals.words.has(term));
}

const DOMAIN_SIGNAL_GUARDS={
  'audit-center-website-audit-machine-v1':['website','site','seo','traffic','visitor','visitors','conversion','converting','ranking','rank','web'],
  'portfolio-sentinel-v1':['software','app','apps','repository','repositories','repo','github','deployment','deployments','endpoint','endpoints','api','apis','workflow','workflows','codebase'],
  'globalstat-country-intelligence-machine-v1':['country','countries','nation','nations','global','metric','benchmark','geography','geographic'],
  'evercraft-clip-social-video-v1':['video','videos','clip','clips','reel','reels','social media','facebook','instagram','linkedin','tiktok','interview','media'],
  'aliev-site-opportunity-snapshot-v1':['ev','electric vehicle','electric vehicles','charger','chargers','charging'],
  'buildflow-procure-to-pay-shadow-v1':['invoice','invoices','receipt','receipts','purchase','purchasing','vendor','vendors','purchase order','purchase orders','procure','three way match'],
  'buildflow-enterprise-ops-router-v1':['erp','spreadsheet','spreadsheets','legacy system','legacy systems','integration','integrations','operating layer','modernize','modernization','business systems'],
};

function scoreEntry(intent,entry,{frequency,total}){
  const intentTokens=[...new Set(tokens(intent))];
  if(!intentTokens.length) return 0;
  const nameTokens=new Set(tokens(entry.name));
  const descTokens=new Set(tokens(entry.description));
  const keywordTokens=new Set(entry.keywords.flatMap(tokens));
  let score=0;
  for(const token of intentTokens){
    const weight=tokenWeight(token,frequency,total);
    if(nameTokens.has(token)) score+=8*weight;
    if(keywordTokens.has(token)) score+=6*weight;
    if(descTokens.has(token)) score+=2*weight;
  }

  const intentSet=new Set(intentTokens);
  for(const keyword of entry.keywords){
    const phraseTokens=[...new Set(tokens(keyword))];
    if(phraseTokens.length<2) continue;
    const overlap=phraseTokens.filter((token)=>intentSet.has(token));
    if(overlap.length>=2){
      const coverage=overlap.length/phraseTokens.length;
      score+=coverage*overlap.reduce(
        (sum,token)=>sum+(4*tokenWeight(token,frequency,total)),
        0
      );
    }
  }

  const phrase=clean(intent).toLowerCase();
  if(phrase&&entry.name.toLowerCase().includes(phrase)) score+=20;
  // Explicit product names outrank coincidental cross-domain keyword overlap.
  // Only source product records get this priority. An exact brand-name match
  // still carries discovery-only authority and cannot become a paid offer.
  if(entry.public_id.startsWith('product:')){
    const productName=entry.name.toLowerCase().trim();
    if(productName!=='evercraft' && productName.length>=6 &&
       phrase.includes(productName)) score+=300;
  }

  // Physical-part routing guardrails. Rare generic words such as "broken" must not
  // let software-health capabilities outrank a specialist when the user is holding
  // a real component, while deep sourcing language should still favor the paid hunt.
  const physicalSignals=['part','component','replacement','obsolete','discontinu','salvage','donor','supersession','cross','reference','serial','marking','label','fragment','fitment','fabrication','blueprint','appliance','tractor','machine'];
  const identitySignals=['identify','photo','marking','label','serial','fragment','diagram','invoice','evidence','model','number','measurement','call'];
  const deepSourceSignals=['obsolete','discontinu','salvage','donor','supersession','cross','reference','blueprint','fabrication','aftermarket','nos'];
  const softwareSignals=['software','app','repository','repo','codebase','website','endpoint','workflow','deployment','api','saas'];
  const hasPhysicalPartIntent=intentSet.has('part')||intentSet.has('component')||physicalSignals.filter((token)=>intentSet.has(token)).length>=2;
  const hasSoftwareIntent=softwareSignals.some((token)=>intentSet.has(token));

  if(entry.public_id==='findmypart-part-passport-v1'&&hasPhysicalPartIntent){
    score+=55;
    if(identitySignals.some((token)=>intentSet.has(token))) score+=45;
  }

  if(entry.public_id==='findmypart-paid-hunt-v1'&&hasPhysicalPartIntent){
    score+=40;
    if(deepSourceSignals.filter((token)=>intentSet.has(token)).length>=2) score+=55;
  }

  if(
    hasPhysicalPartIntent &&
    !hasSoftwareIntent &&
    ['portfolio-sentinel-v1','legacy-rescue-lab-v1','audit-center-website-audit-machine-v1'].includes(entry.public_id)
  ){
    score-=120;
  }

  const rawSignals=rawIntentSignals(intent);
  const distressFinancial=rawSignals.financial;
  const distressOperational=rawSignals.operational;
  const distressCompliance=rawSignals.compliance;
  const hasBusinessDistress=
    distressFinancial>=2 ||
    (distressFinancial>=1&&(distressOperational>=1||distressCompliance>=1));

  // Domain guardrails keep generic business language from pulling in specialists
  // whose actual domain was never mentioned. This is intentionally conservative:
  // explicit website/software/country/video language still routes normally.
  const guardedSignals=DOMAIN_SIGNAL_GUARDS[entry.public_id];
  if(guardedSignals&&!hasAnyRawSignal(rawSignals,guardedSignals)){
    score-=160;
  }

  // Real businesses describe emergencies messily. When the prompt contains a
  // credible financial-distress pattern plus operational/compliance context,
  // favor capabilities that can help with root-cause operations, capital, and
  // revenue recovery instead of letting generic token overlap dominate.
  if(hasBusinessDistress){
    if(entry.public_id==='buildflow-process-audit-machine-v1'&&distressOperational>=1) score+=85;
    if(entry.public_id==='deck-capital-fit-sprint-machine-v1'&&distressFinancial>=1) score+=70;
    if(entry.public_id==='income-war-map-v1'&&distressFinancial>=1) score+=distressOperational>=1||distressCompliance>=1?85:55;
    if(entry.public_id==='capability-concierge-v1') score+=25;
    if(
      entry.public_id==='eps-estimate-engine-machine-v1' &&
      hasAnyRawSignal(rawSignals,['contractor','subcontractor','restoration']) &&
      hasAnyRawSignal(rawSignals,['job','project'])
    ) score+=30;
  }

  // A source-only product is not a substitute for an already published,
  // specialist machine capability when the person has NOT named that product.
  // Keep broad product discoverability, but prioritize verified specialist
  // handoffs over incidental keyword matches (e.g. ForensiScope, EarthWorks).
  if(entry.public_id.startsWith('product:')){
    const name=entry.name.toLowerCase().trim();
    const named=name!=='evercraft' && name.length>=6 &&
      clean(intent).toLowerCase().includes(name);
    if(!named) score*=0.3;
  }

  // Household needs are not enterprise software rescue requests. These narrow
  // user-problem signals are stronger than incidental word overlap in a large
  // machine-offer catalog, but never unlock booking or checkout authority.
  // Explicit IBM i or software rescue language stays on its existing specialist
  // path. Keep this *after* generic product dilution, so relevant products
  // remain visible to people who do not know their Evercraft product names.
  const raw=rawIntentSignals(intent);
  const hasHomeSubject=hasAnyRawSignal(raw,['homeowner','homeowners','home','house','household','my property']);
  const hasMaintenanceNeed=hasAnyRawSignal(raw,[
    'maintenance','winter','seasonal','furnace','gutters','gutter','hvac','roof','heating','weatherize',
  ]);
  const namedEnterpriseNeed=hasAnyRawSignal(raw,[
    'ibm i','ibmi','as/400','iseries','mainframe','server','legacy software','repository','codebase',
  ]);
  if(hasHomeSubject&&hasMaintenanceNeed&&!namedEnterpriseNeed){
    if(entry.public_id==='product:evercraft-property-services') score+=135;
    if(entry.public_id==='product:seasonally') score+=105;
    if(entry.public_id==='product:contractor-cloud') score+=90;
    if(entry.public_id==='raven-nexus-home-setup-v1') score+=35;
    if(entry.public_id==='ibmi-rescue-v1'||entry.public_id==='legacy-rescue-lab-v1') score-=180;
  }

  // A broad everyday-help question should lead through the free public utility
  // instead of presenting an unrelated commercial diagnosis as the default.
  // This is deliberately inapplicable to explicit specialist/product requests.
  const everydayHelp=hasAnyRawSignal(raw,[
    'everyday life','daily life','practical help','make life easier',
  ])&&!hasAnyRawSignal(raw,[
    'forensiscope','earthworks','contractor cloud','evercraft rewards',
    'evercraft circles','work saban','ai boardroom','raven nexus',
  ]);
  if(everydayHelp&&entry.public_id==='product:evercraft-front-door') score+=120;

  return Math.max(0,Math.round(score*100)/100);
}

// Some products have both a general discovery record and a canonical
// specialist capability. Do not show both as separate customer choices when
// the specialist matches this request. Preserve the source-only product
// fallback if no matching specialist is present.
const CANONICAL_PRODUCT_HANDOFFS=new Map([
  ['product:forensiscope','forensiscope-evidence-review-v1'],
]);

export function matchFabricCapabilities(intent,catalog,{limit=5}={}){
  const normalized=normalizeFabricCatalog(catalog);
  const max=Math.max(1,Math.min(20,Number(limit||5)));
  const frequency=buildDocumentFrequency(normalized);
  const total=normalized.length;
  const ranked=normalized
    .map((entry)=>({...entry,match_score:scoreEntry(intent,entry,{frequency,total})}))
    .filter((entry)=>entry.match_score>0)
    .sort((a,b)=>b.match_score-a.match_score||a.name.localeCompare(b.name));
  const matchingIds=new Set(ranked.map(entry=>entry.public_id));
  return ranked.filter(entry=>{
    const canonicalId=CANONICAL_PRODUCT_HANDOFFS.get(entry.public_id);
    return !canonicalId||!matchingIds.has(canonicalId);
  }).slice(0,max);
}

export function fabricDirectoryTools(){
  const safe={
    readOnlyHint:true,
    destructiveHint:false,
    idempotentHint:true,
    openWorldHint:false,
  };
  return [
    {
      name:'match_evercraft_capability',
      title:'Find the right Evercraft capability',
      description:'Match a user problem or goal to the most relevant published Evercraft capabilities. Read-only. Does not create checkout, payment, obligations, accounts, access, or paid work.',
      inputSchema:{
        type:'object',
        properties:{
          intent:{type:'string',minLength:3,maxLength:4000,description:'Plain-language problem or goal to match against the published Evercraft capability catalog.'},
          limit:{type:'integer',minimum:1,maximum:20,default:5,description:'Maximum number of ranked capability matches to return.'},
        },
        required:['intent'],
        additionalProperties:false,
      },
      annotations:safe,
    },
    {
      name:'list_evercraft_capabilities',
      title:'List published Evercraft capabilities',
      description:'Return the current public-safe Evercraft capability directory. Read-only and non-transactional.',
      inputSchema:{
        type:'object',
        properties:{
          limit:{type:'integer',minimum:1,maximum:100,default:25,description:'Maximum number of published capabilities to return per page.'},
          offset:{type:'integer',minimum:0,default:0,description:'Zero-based starting position for explicit read-only directory pagination.'},
        },
        additionalProperties:false,
      },
      annotations:safe,
    },
    {
      name:'get_evercraft_connection_options',
      title:'Get Evercraft connection options',
      description:'Return public connection surfaces for one published Evercraft capability, such as MCP, OpenAPI, A2A, website, or documentation URLs. Does not initiate payment or paid work.',
      inputSchema:{
        type:'object',
        properties:{public_id:{type:'string',minLength:1,maxLength:160,description:'Exact public capability identifier returned by Evercraft capability matching or listing.'}},
        required:['public_id'],
        additionalProperties:false,
      },
      annotations:safe,
    },
  ];
}

function rpcResult(id,result){
  return {jsonrpc:'2.0',id:id??null,result};
}

function rpcError(id,code,message){
  return {jsonrpc:'2.0',id:id??null,error:{code,message}};
}

// The live MCP connector can be fully operational while a *different*
// product checkout or payment provider remains unverified. Returning a
// successful tool call is direct evidence of this read-only operation,
// NOT a newly checked customer payment flow.
const pluginResponseStatus=(method)=>Object.freeze({
  state:'operational_for_this_request',
  method,
  scope:'read_only_capability_discovery',
  payment_or_order_created:false,
});
const historicalCheckoutEvidence=Object.freeze({
  state:'checkout_unverified_and_not_offered',
  checkout_enabled:false,
  last_observed_provider_failure:{
    http_status:402,
    observed_date:'2026-10-17',
    evidence_scope:'historical_commercial_checkout_probe',
  },
  current_provider_http_status:'not_checked_by_this_plugin_call',
  current_paid_receipt:'not_verified',
  plugin_usable_independently:true,
});

// Public MCP navigation is not a purchase path. Use the previously observed
// owned FindMyPart intake, not a legacy checkout or invented shop subscription.
// Exact capability/state pairs preserve the free Part Passport workflow;
// its optional inquiry is a separate sourcing review, never a paid upgrade.
const FINDMYPART_INQUIRY_STATES=new Map([
 ['findmypart-repair-shop-desk-v1','verification_required'],
 ['findmypart-paid-hunt-v1','sell_now'],
 ['findmypart-part-passport-v1','free']
]);
function publicBuyerProjection(capability){
 const eligible=FINDMYPART_INQUIRY_STATES.has(capability.public_id)&&
  FINDMYPART_INQUIRY_STATES.get(capability.public_id)===capability.commercial_state;
 const inquiry=eligible?{
  url:'https://fabric.systemiacommandcenters.com/findmypart/#request',
  purpose:capability.public_id==='findmypart-part-passport-v1'
   ?'Optional separate sourcing inquiry; Part Passport remains free.'
   :'Request a part sourcing review; no payment required to inquire.',
  evidence:'owned_intake_readiness_observed_2026-11-26_pacific',
  current_availability:'not_rechecked_by_this_call',
  customer_submission_required:true,order_created:false,payment_verified:false,
  fulfillment_authorized:false
 }:null;
 return {...capability,human_offer_url:null,buyer_checkout_available:false,
  ...(capability.human_offer_url?{start_url_state:'held_provider_http_402_requires_new_payment_receipt',
   checkout_suppression_reason:'evercraft_public_commercial_mcp_http402_20261017'}:{}),
  human_sales_inquiry:inquiry,
  connections:inquiry?[{type:'website',label:'FindMyPart: request a sourcing review (no charge)',
   url:inquiry.url,state:'previously_observed_intake_current_availability_unverified'},
   ...capability.connections.filter(x=>x.url!==inquiry.url)]:capability.connections};
}

function toolResult(payload){
  return {
    content:[{type:'text',text:JSON.stringify(payload,null,2)}],
    structuredContent:payload,
    isError:false,
  };
}

export async function executeFabricDirectoryRpc(rpc,catalog=[]){
  const normalized=normalizeFabricCatalog(catalog);
  const method=clean(rpc?.method,120);
  const id=rpc?.id??null;

  if(method==='initialize'){
    return rpcResult(id,{
      protocolVersion:'2025-03-26',
      capabilities:{tools:{}},
      serverInfo:{name:'evercraft-fabric',version:'1.0.0'},
      instructions:'Evercraft Fabric is a read-only capability directory and connection layer. Discovery does not authorize payment, paid work, credentials, production access, or external actions.',
    });
  }

  if(method==='tools/list'){
    return rpcResult(id,{tools:fabricDirectoryTools()});
  }

  if(method==='notifications/initialized') return null;

  if(method==='tools/call'){
    const name=clean(rpc?.params?.name,160);
    const args=rpc?.params?.arguments||{};

    if(name==='match_evercraft_capability'){
      const intent=clean(args.intent,4000);
      if(intent.length<3) return rpcError(id,-32602,'intent must contain at least 3 characters');
      const matches=matchFabricCapabilities(intent,normalized,{limit:args.limit});
      return rpcResult(id,toolResult({
        ok:true,
        directory:'Evercraft Fabric',
        plugin_operation:pluginResponseStatus('match_evercraft_capability'),
        intent,
        matches:matches.map(publicBuyerProjection),
        match_count:matches.length,
        transactional:false,
        external_action_taken:false,
      }));
    }

    if(name==='list_evercraft_capabilities'){
      const limit=Math.max(1,Math.min(100,Number(args.limit||25)));
      const offset=Number(args.offset??0);
      if(!Number.isSafeInteger(offset)||offset<0)
        return rpcError(id,-32602,'offset must be a nonnegative integer');
      const capabilities=normalized.slice(offset,offset+limit);
      const nextOffset=offset+capabilities.length<normalized.length
        ?offset+capabilities.length:null;
      return rpcResult(id,toolResult({
        ok:true,
        directory:'Evercraft Fabric',
        plugin_operation:pluginResponseStatus('list_evercraft_capabilities'),
        capabilities:capabilities.map(publicBuyerProjection),
        returned:capabilities.length,
        total:normalized.length,
        offset,
        next_offset:nextOffset,
        transactional:false,
        external_action_taken:false,
      }));
    }

    if(name==='get_evercraft_connection_options'){
      const publicId=clean(args.public_id,160);
      const capability=normalized.find((x)=>x.public_id===publicId);
      if(!capability) return rpcError(id,-32602,'unknown public_id');
      return rpcResult(id,toolResult({
        ok:true,
        directory:'Evercraft Fabric',
        plugin_operation:pluginResponseStatus('get_evercraft_connection_options'),
        checkout_evidence:historicalCheckoutEvidence,
        public_id:capability.public_id,
        name:capability.name,
        state:capability.state,
        connections:publicBuyerProjection(capability).connections,
        human_sales_inquiry:publicBuyerProjection(capability).human_sales_inquiry,
        // The checkout hold is a separate commercial gate. Its last
        // observed provider 402 was October 17, not a fresh provider
        // probe from this successful plugin call. Keep customer payment
        // blocked until provider settlement/fulfillment is verified.
        human_offer_url:null,
        owned_human_buyer_options:[],
        human_buyer_options:[],
        human_buyer_options_state:'held_provider_http_402_requires_new_payment_receipt',
        // Optional, separately priced service navigation. This is NOT a substitute
        // checkout for the held $49 Website Quick Win Audit or any payment claim.
        related_independent_services:capability.public_id==='audit-center-website-audit-machine-v1'
          ? [{
              service_name:'Evercraft Asset Diagnosis',
              price_usd:149,
              url:'https://jgaethle10.github.io/forge-operator/mesh/checkout-ready/asset-diagnosis/',
              scope:'One owned website, app, workflow or other digital/operational asset: a scoped, human-reviewed diagnostic summary and practical next actions.',
              distinct_from_requested_offer:true,
              requested_website_audit_checkout_still_held:true,
              scope_and_delivery_confirmation_required:true,
              payment_url:null,
              purchase_initiated:false,
              explanation:'Separate existing $149 Asset Diagnosis service, not the $49 Quick Win Audit. Only present when a broader asset diagnosis genuinely fits the user problem; agree in writing before payment.',
            }]
          : [],
        buyer_checkout_available:false,
        checkout_suppression_reason:'evercraft_public_commercial_mcp_http402_20261017',
        transactional:false,
        external_action_taken:false,
      }));
    }

    return rpcError(id,-32602,'Unknown or unsupported Evercraft Fabric tool.');
  }

  return rpcError(id,-32601,'Method not found.');
}

export function validateOpenAiChallengeToken(value){
  const token=clean(value,512);
  if(!token) return '';
  if(!/^[A-Za-z0-9_-]{16,512}$/.test(token)){
    throw new Error('openai_challenge_token_invalid');
  }
  return token;
}
