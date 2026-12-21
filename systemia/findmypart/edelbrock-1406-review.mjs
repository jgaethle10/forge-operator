// Reviewed public evidence for the 1406. No customer details, automatic delivery or purchasing.
import {createRecoveryCase,addRecoveryEvidence} from './recovery-engine.mjs';
import {assessRecoveryPaths} from './recovery-path-assessment.mjs';
import {EDELBROCK_1406} from './edelbrock-1406-benchmark.mjs';
const SOURCE='https://www.summitracing.com/part/edelbrock/1406/35065/replacementparts';
const DIAGRAM='https://edelbrock-instructions-v1.s3.amazonaws.com/edelbrock/1477.pdf#page=4';
const COMPONENTS=Object.freeze([
 {id:'rebuild',sku:'1477',label:'Rebuild kit'},
 {id:'accelerator_pump',sku:'1470',label:'Accelerator pump assembly'},
 {id:'choke',sku:'1474',label:'Choke cap kit'},
 {id:'gaskets',sku:'1472',label:'Gasket kit'},
 {id:'float',sku:'1469',label:'Float kit'},
 {id:'linkage',sku:'1473',label:'Linkage kit'}
]);
export function buildEdelbrockReview({scope='unknown',component=null}={}){
 if(!['unknown','complete','component'].includes(scope))throw Error('invalid_scope');
 if(component!==null&&!COMPONENTS.some(c=>c.id===component))throw Error('component_not_in_reference_set');
 if(component!==null&&scope!=='component')throw Error('component_scope_required');
 let recovery=createRecoveryCase({description:'Edelbrock 1406 gasoline carburetor',equipment:'Public catalog model 1406'});
 for(const s of EDELBROCK_1406.sources)recovery=addRecoveryEvidence(recovery,{...s,sourceType:'public_reference'});
 recovery=addRecoveryEvidence(recovery,{track:'repair',url:SOURCE,claim:'Supplier lists replacement components under model EDL-1406.',sourceType:'reviewed_supplier_page'});
 const questions=scope==='unknown'?['Complete carburetor or individual failed component?']:
 scope==='complete'?['What vehicle, engine and intake manifold must it fit?','Is new, remanufactured or used acceptable?']:
 ['What failed, and can the component be identified on the manufacturer diagram?','Can a qualified mechanic confirm the appropriate kit?'];
 return {
 schema:'evercraft.findmypart.automotive-review.v1',identity:EDELBROCK_1406.identity,scope,
 state:scope==='unknown'?'awaiting_scope':'review_required',questions,
 complete_unit:scope==='component'?null:{sku:'1406',seller:'Summit Racing',url:SOURCE,observed_price_cents:48599,currency:'USD',observed_date:'2026-12-04',price_status:'page_observation_recheck_required',current_stock:'unknown',shipping:'unknown'},
 component_catalog:(scope==='complete'?[]:COMPONENTS.filter(c=>component===null||c.id===component)).map(c=>({...c,url:SOURCE,listed_date:'2026-12-04',fitment:'unverified',price_cents:null,stock:'unknown'})),
 diagram:{url:DIAGRAM,type:'exploded_service_diagram',manufacturing_blueprint:false,license_verified:false},
 recovery_assessment:assessRecoveryPaths(recovery,{useClass:'safety_critical'}),
 safety_note:'Gasoline system: no DIY printed replacement; qualified mechanic to confirm compatibility and safe repair.',
 customer_delivery_authorized:false,purchase_authorized:false,verified_savings_cents:null
 };
}
