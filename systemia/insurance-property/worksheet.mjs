// Public/synthetic evidence only. Never submits an insurance application.
export const FIELDS=Object.freeze({
  year_built:"year",purchase_date:"date",above_grade_sqft:"area",
  finished_basement_sqft:"area",gross_building_sqft:"area",roof_year:"year",
  roof_material:"text",construction_type:"text",foundation:"text",
  responding_department:"text",fire_district:"text",station_road_miles:"distance",
  hydrant_feet:"distance",protection_class:"text",flood_zone:"text"
});
const allowed=new Set(["official_record","licensed_rating_report","documented_measurement","secondary_record","customer_report"]);
const authoritative=new Set(["official_record","licensed_rating_report","documented_measurement"]);
const valid=(type,v)=>{
  if(type==="text")return typeof v==="string"&&v.trim().length>0&&v.length<=200;
  if(type==="date")return typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
  if(type==="year")return Number.isInteger(v)&&v>=1600&&v<=2100;
  return typeof v==="number"&&Number.isFinite(v)&&v>=0;
};
function evidence(field,row,asOf){
  if(!row||!valid(FIELDS[field],row.value)||!allowed.has(row.kind)||
    typeof row.source_ref!=="string"||!row.source_ref.trim()||
    typeof row.retrieved_at!=="string"||!Number.isFinite(Date.parse(row.retrieved_at))||
    Date.parse(row.retrieved_at)>Date.parse(asOf))return null;
  if(field==="station_road_miles"&&row.method!=="road_route")return null;
  if(field==="hydrant_feet"&&!["mapped_distance","field_measurement","rating_report"].includes(row.method))return null;
  return {value:typeof row.value==="string"?row.value.trim():row.value,kind:row.kind,
    source_ref:row.source_ref,retrieved_at:row.retrieved_at,method:row.method??null};
}
export function preparePropertyWorksheet({observations={},asOf=new Date().toISOString()}={}){
  if(!Number.isFinite(Date.parse(asOf)))throw new TypeError("invalid_as_of");
  const fields={};
  for(const field of Object.keys(FIELDS)){
    const raw=observations[field]??[];
    if(!Array.isArray(raw))throw new TypeError("observations_must_be_arrays");
    const rows=raw.map(r=>evidence(field,r,asOf)).filter(Boolean);
    const distinct=new Set(rows.map(r=>JSON.stringify(r.value)));
    const invalid_count=raw.length-rows.length;
    const official=rows.filter(r=>authoritative.has(r.kind));
    const status=distinct.size>1?"conflict":invalid_count>0?"needs_review":rows.length===0?"missing":official.length?"documented":"needs_review";
    fields[field]={status,value:status==="documented"?official[0].value:null,evidence:rows,invalid_count};
  }
  return {schema:"evercraft.insurance.property-worksheet.v1",as_of:asOf,fields,
    unresolved:Object.keys(fields).filter(k=>fields[k].status!=="documented"),
    human_review_required:true,quote_submission_authorized:false,
    coverage_or_eligibility_decision:null};
}
