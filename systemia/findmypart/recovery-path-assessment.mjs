// Shared six-path recovery assessment. Planning and reviewed evidence only; never executes a search,
// fetches a file, certifies a design, dispatches fabrication, or authorizes purchasing.
const TRACKS=Object.freeze({
 original:{label:'Original replacement',needs:['OEM number and model','manufacturer or distributor inventory','current total delivered price']},
 interchange:{label:'Compatible alternative',needs:['OEM supersession or cross-reference','dimensions and functional equivalence','material and rating compatibility']},
 salvage:{label:'Salvage or donor component',needs:['donor model and part number','condition and inspection','return policy and availability']},
 repair:{label:'Repair or remanufacture',needs:['failure diagnosis','service manual or repair kit','qualified repair provider and installed quote']},
 cad_fabrication:{label:'Blueprint or fabrication',needs:['dimensioned drawing or STL/STEP/CAD','design provenance and license','measurements, material, tolerances and load/environment','qualified fabrication feasibility and quote']},
 engineered_substitute:{label:'Engineered substitute or reverse engineering',needs:['functional requirements and interfaces','lawful measurements or intact sample','design and engineering validation','installed cost and qualified approval']}
});
const STATES=new Set(['pending','leads_recorded','no_lead','blocked','not_applicable']);
const FORMAT=new Set(['STL','STEP','CAD','DRAWING','3MF','OBJ','IGES']);
const text=(v,n)=>typeof v==='string'?v.trim().slice(0,n):'';
const url=(v)=>{
 const u=new URL(v);
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hostname==='localhost'||u.hostname.endsWith('.local')||!u.hostname.includes('.')||/^\d|^\[/.test(u.hostname))throw Error('public_https_source_required');
 return u.href;
};
export function assessRecoveryPaths(recovery,{useClass='unknown',reviewedObservations=[]}={}){
 if(recovery?.schema!=='evercraft.findmypart.recovery-case.v1'||!Array.isArray(recovery.tracks))throw Error('recovery_case_required');
 if(!['unknown','non_pressure_cosmetic','water_contact_or_pressure','safety_critical'].includes(useClass))throw Error('invalid_use_class');
 if(!Array.isArray(reviewedObservations)||reviewedObservations.length>30)throw Error('bounded_observations_required');
 const rows=Object.entries(TRACKS).map(([id,info])=>{
  const found=recovery.tracks.find(t=>t.type===id);
  return {id,label:info.label,status:found?.candidates?.length?'leads_recorded':'pending',existing_lead_count:found?.candidates?.length||0,
   evidence:[],next_checks:[...info.needs],total_installed_cost_cents:null,fitment:'unverified',availability:'unknown',delivery:'unknown',repair_disruption:'unknown'};
 });
 for(const item of reviewedObservations){
  const row=rows.find(r=>r.id===item?.track);
  if(!row||item.reviewed!==true||!STATES.has(item.status)||!text(item.note,500))throw Error('reviewed_track_observation_required');
  const checkedAt=new Date(item.checked_at);
  if(!Number.isFinite(checkedAt.getTime()))throw Error('observation_timestamp_required');
  const sources=Array.isArray(item.sources)?item.sources:[];
  if(sources.length>8)throw Error('too_many_sources');
  if(['leads_recorded','no_lead'].includes(item.status)&&!sources.length)throw Error('source_evidence_required');
  if(row.existing_lead_count&&['no_lead','not_applicable'].includes(item.status))throw Error('existing_leads_must_be_reconciled');
  const evidence=sources.map(s=>{
   const description=text(s?.description,400);
   if(!description)throw Error('source_description_required');
   const entry={url:url(s.url),description,checked_at:checkedAt.toISOString(),verified_fit:false};
   if(row.id==='cad_fabrication'){
    const format=FORMAT.has(s.format)?s.format:null;
    const license=text(s.license,120)||null;
    const licenseUrl=s.license_url?url(s.license_url):null;
    Object.assign(entry,{format,license,license_url:licenseUrl,license_state:license&&licenseUrl?'rights_claim_requires_review':'rights_unknown',
     dimensions_verified:false,material_verified:false,manufacturability_verified:false,file_downloaded:false});
   }
   return entry;
  });
  if(row.evidence.length+evidence.length>24)throw Error('track_evidence_limit');
  row.status=item.status;
  row.evidence.push(...evidence);
  row.review_note=text(item.note,500);
 }
 const fabricationHold=useClass!=='non_pressure_cosmetic'||recovery.safety?.review_required===true;
 for(const row of rows.filter(r=>['cad_fabrication','engineered_substitute'].includes(r.id))){
  row.fabrication={self_print:'not_authorized',professional_fabrication:'requires_qualified_review',
   safety_hold:fabricationHold,rights_verified:false,engineering_verified:false,
   reason:fabricationHold?'Unknown or potentially hazardous service conditions; no DIY fabrication recommendation.':'Cosmetic classification is not proof of fit, rights, material or design adequacy.'};
 }
 return {schema:'evercraft.findmypart.six-path-assessment.v1',use_class:useClass,paths:rows,
  all_tracks_addressed:rows.length===6,all_tracks_researched:false,external_search_executed:false,
  total_replacement_cost_cents:null,verified_savings_cents:null,production_authorized:false,purchase_authorized:false,
  requires_human_review:true};
}
