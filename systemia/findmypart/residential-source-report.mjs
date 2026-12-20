// Public sourcing references only. No private customer fields, network calls, or stock guarantees.
// Observed via public web index on 2026-12-04; index age may differ from observation date.
import {addRecoveryEvidence,summarizeRecovery} from './recovery-engine.mjs';
import {assessRecoveryPaths} from './recovery-path-assessment.mjs';
const CATALOG=Object.freeze({
 RP19804:[{sku:'RP19804',brand:'Delta',kind:'OEM',url:'https://www.supplyhouse.com/Delta-RP19804-13-14-Series-Cartridge-Assembly',index_price_cents:7993,index_age:'approximately two months'},{sku:'10347',brand:'Danco',kind:'aftermarket_claim',url:'https://www.supplyhouse.com/Danco-10347-Replacement-Cartridge-for-Delta-Monitor-Faucet-Replaces-RP19804',index_price_cents:3898,index_age:'approximately two months'}],
 RP46074:[{sku:'RP46074',brand:'Delta',kind:'OEM',url:'https://www.supplyhouse.com/Delta-RP46074-MultiChoice-13-14-Series-Cartridge-Assembly',index_price_cents:7352,index_age:'approximately two months'},{sku:'46-6074',brand:'Kissler',kind:'aftermarket_claim',url:'https://www.supplyhouse.com/Kissler-46-6074-Delta-Delex-Cartridge-OEM-Replacement-for-Delta-Delex-Part-RP46074',index_price_cents:null,index_age:'approximately two months'}],
 '1225':[{sku:'1225',brand:'Moen',kind:'OEM',url:'https://www.supplyhouse.com/Moen-1225-Single-Handle-Replacement-Cartridge',index_price_cents:null,index_age:'approximately two months'}]
});
export function buildResidentialSourceReport(plan,{now=Date.now(),reviewedObservations=[]}={}){
 if(plan?.schema!=='evercraft.findmypart.residential-investigation.v1'||plan.fee_cents!==0||
 !Array.isArray(plan.candidates)||plan.requires_human_review!==true)throw Error('reviewed_pilot_plan_required');
 const candidates=plan.observed?.reviewed===true&&plan.state==='manufacturer_candidate_requires_fit_check'?plan.candidates:[];
 let recovery=plan.recovery;
 const listings=[];
 for(const candidate of candidates){
  if(!Object.hasOwn(CATALOG,candidate.part))continue;
  for(const source of CATALOG[candidate.part]){
   const alternative=source.kind!=='OEM';
   recovery=addRecoveryEvidence(recovery,{track:alternative?'interchange':'original',url:source.url,
    claim:alternative?'Supplier markets '+source.brand+' '+source.sku+' as an alternative to '+candidate.part+'; compatibility is not established.':'Supplier lists '+source.brand+' '+source.sku+' with the candidate OEM number.',
    sourceType:'indexed_supplier_listing'});
   listings.push({...source,target_oem:candidate.part,index_observed_date:'2026-12-04',
    price_currency:'USD',price_state:'historical_index_only',current_price_cents:null,
    current_stock:'unknown',fitment:'unverified',requires_supplier_recheck:true,
    delivery:'unknown',returns:'unknown',purchase_authorized:false});
  }
 }
 return {schema:'evercraft.findmypart.residential-source-report.v1',created_at:new Date(now).toISOString(),
   outcome:listings.length?'supplier_listings_located_recheck_required':'more_evidence_required',
   candidates:candidates.map(({part,url})=>({part,manufacturer_reference:url,fitment:'unverified'})),listings,
   questions:plan.questions,summary:summarizeRecovery(recovery),
   recovery_assessment:assessRecoveryPaths(recovery,{useClass:['cartridge','valve','diverter','showerhead','shower arm'].includes(plan.observed?.kind)?'water_contact_or_pressure':'unknown',reviewedObservations}),live_supplier_search_completed:false,
   research_fee_cents:0,repair_confirmed:false,customer_delivery_authorized:false,
   recommendation:listings.length?'Confirm fixture identity with a qualified plumber; open the supplier link and verify current price, stock, shipping and returns before purchase.':'Obtain additional fixture evidence before suggesting purchases.',
   safety_note:plan.safety_note};
}
