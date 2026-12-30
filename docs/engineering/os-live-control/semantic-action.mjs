// Synthetic browser activation gate: one reviewed target, one local click event.
// No native input, arbitrary page automation, production grants or carrier access.
import {locateProcedureControl} from './semantic-grounding.mjs';
export function createGroundedFixtureSession(root){
 if(!root||root.id!=='live-control-grounding-fixture'||!root.isConnected)throw Error('fixture_required');
 const win=root.ownerDocument.defaultView;
 let pending=null,stopped=false,revision=0;
 const observer=new win.MutationObserver(records=>{if(records.length)revision++;});
 observer.observe(root,{subtree:true,childList:true,attributes:true,characterData:true});
 const sync=()=>{if(observer.takeRecords().length)revision++;};
 const flags={native_input_authorized:false,external_action_authorized:false,production_execution_verified:false};
 const result=(status,extra={})=>({status,...extra,...flags});
 const observe=kind=>{
   const found=locateProcedureControl(root,kind);
   if(found.status!=='located')return null;
   const b=root.ownerDocument.elementFromPoint(found.point.x,found.point.y)?.closest('button');
   if(!b||!root.contains(b)||b.type==='submit'&&b.form)return null;
   return {b,found};
 };
 return Object.freeze({
   propose(kind='open_coverage_editor'){
     pending=null;sync();
     if(stopped)return result('stopped');
     const observation=observe(kind);
     if(!observation)return result('held_target_not_located');
     const ticket=Object.freeze({kind,label:observation.found.label,revision,
       point:Object.freeze({...observation.found.point}),requires_explicit_confirmation:true});
     pending={ticket,element:observation.b};
     return result('proposed',{ticket});
   },
   confirm(ticket,choice){
     sync();
     const saved=pending;pending=null;
     if(stopped||!saved||saved.ticket!==ticket)return result('held_no_current_ticket');
     if(choice!=='confirm_fixture_click')return result('held_confirmation_required');
     if(saved.ticket.revision!==revision)return result('held_fixture_changed');
     const current=observe(ticket.kind);
     if(!current||current.b!==saved.element||current.found.label!==ticket.label||
       current.found.point.x!==ticket.point.x||current.found.point.y!==ticket.point.y)
       return result('held_target_changed');
     // Synchronous programmatic click on a test-only button. Its actual result
     // must be independently checked by the fixture observer; not inferred here.
     current.b.click();
     return result('fixture_click_dispatched',{outcome_verified:false});
   },
   stop(){stopped=true;pending=null;observer.disconnect();}
 });
}
