// Manufacturer-grounded residential pilot triage. No network, image recognition, or purchasing.
// Observations are explicitly reviewed by a human; photos alone never establish a model.
import {createRecoveryCase,addRecoveryEvidence,summarizeRecovery} from './recovery-engine.mjs';
const DELTA='https://www.deltafaucet.com/service-parts/find-parts-and-identify-product/common-parts/tub-shower/leaks/tub-shower-cartridges';
const MOEN='https://solutions.moen.com/Article_Library/Faucet_Cartridges%3A_Shower';
const CATALOG=Object.freeze([
 {brand:'Delta',family:'1300/1400 legacy valve',part:'RP19804',url:DELTA,claim:'Manufacturer identifies RP19804 for legacy 1300/1400 valves (April 2006 and earlier).'},
 {brand:'Delta',family:'MultiChoice 13/14 valve',part:'RP46074',url:DELTA,claim:'Manufacturer identifies RP46074 for MultiChoice Universal 13/14 valves; not a substitute for legacy RP19804.'},
 {brand:'Moen',family:'standard single-handle valve',part:'1225',url:'https://solutions.moen.com/Article_Library/1225_Cartridge%3A_Single_Handle_Shower-Standard_Valve',claim:'Manufacturer identifies 1225 for its standard single-handle shower valve.'},
]);
const KINDS=['showerhead','shower arm','trim','cartridge','diverter','valve','unknown'];
export function planResidentialInvestigation(record,observation={}){
 if(record?.schema!=='evercraft.findmypart.customer-inquiry.v1'||record.state!=='NEW_FREE_PILOT_REVIEW_REQUIRED'||
 record.consent!==true||record.pilot?.photo_consent!==true||record.pilot?.research_fee_cents!==0||
 !Array.isArray(record.pilot.photos)||record.pilot.photos.length<1||record.pilot.photos.length>3||
 record.payment_created!==false||record.agent_execution_authorized!==false)throw Error('private_free_pilot_required');
 const recovery=createRecoveryCase({description:record.part_description,equipment:record.equipment_context,
 references:record.pilot.photos.map((_,i)=>({kind:'photo',label:'Private photo '+(i+1)}))});
 const reviewed=observation.reviewed===true&&Number.isInteger(observation.photo_index)&&observation.photo_index>=1&&observation.photo_index<=record.pilot.photos.length;
 const kind=reviewed&&KINDS.includes(observation.kind)?observation.kind:'unknown';
 const brand=reviewed&&['Delta','Moen'].includes(observation.brand)?observation.brand:null;
 const family=reviewed&&CATALOG.some(x=>x.brand===brand&&x.family===observation.family)?observation.family:null;
 const exact=kind==='cartridge'&&brand&&family?CATALOG.filter(x=>x.brand===brand&&x.family===family):[];
 let state=recovery;
 for(const candidate of exact)state=addRecoveryEvidence(state,{track:'original',url:candidate.url,claim:candidate.claim,sourceType:'manufacturer_reference'});
 const questions=[];
 if(kind==='unknown')questions.push('Which component failed: showerhead, arm, handle/trim, diverter, cartridge or valve?');
 if(!brand)questions.push('Is there a visible brand or manufacturer marking?');
 if(kind==='cartridge'||kind==='valve'||kind==='unknown')questions.push('Can a qualified plumber confirm the valve family, existing cartridge markings and relevant dimensions without unnecessary demolition?');
 if(!exact.length)questions.push('What model or part number, if any, appears on the existing component or manufacturer paperwork?');
 const researchLinks=kind==='cartridge'&&brand==='Delta'?[DELTA]:kind==='cartridge'&&brand==='Moen'?[MOEN]:[];
 return {schema:'evercraft.findmypart.residential-investigation.v1',state:exact.length?'manufacturer_candidate_requires_fit_check':'more_evidence_required',
  observed:{kind,brand,family,reviewed},photo_count:record.pilot.photos.length,automated_photo_recognition:false,
  candidates:exact.map(({part,url,claim})=>({part,url,claim,fitment:'unverified',availability:'unverified',price:'unverified'})),
  research_links:researchLinks,questions,recovery:state,summary:summarizeRecovery(state),
  live_supplier_search_completed:false,repair_confirmed:false,fee_cents:0,requires_human_review:true,
  safety_note:'No fabricated pressure-bearing or potable-water components. Verify valve identity and compatibility with a qualified plumber before purchase or disassembly.'};
}
