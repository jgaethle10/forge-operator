// Read-only, parcel-ID scoped municipal GIS lookup; no owner or mailing fields.
export const LAYER='https://maps.wenatcheewa.gov/server/rest/services/Parcels/MapServer/0';
const ID='sde_CHELAN_Property_Polygons__2', PID='sde_CHELAN_Property_Polygons_pr';
const ADDRESS='sde_CHELAN_PACS_TABLE_Site_Addr', DATE='pulldate';
export function chelanParcelUrl(parcel){
  if(typeof parcel!=='string'||!/^\d{12}$/.test(parcel))throw new TypeError('12_digit_parcel_required');
  return LAYER+'/query?'+new URLSearchParams({f:'json',where:ID+"='"+parcel+"'",outFields:[ID,PID,ADDRESS,DATE].join(','),returnGeometry:'false',resultRecordCount:'2'});
}
export function parseChelanParcel(parcel,payload){
  chelanParcelUrl(parcel);
  const result=(status,record=null)=>({status,record,source_ref:LAYER,building_point_verified:false,request_persisted:false,human_review_required:true});
  if(!payload||payload.error||!Array.isArray(payload.features)||payload.exceededTransferLimit===true)return result('source_invalid_or_incomplete');
  if(!payload.features.length)return result('not_found');
  if(payload.features.length!==1)return result('ambiguous');
  const a=payload.features[0]?.attributes;
  if(!a||a[ID]!==parcel||!Number.isSafeInteger(a[PID])||a[PID]<=0||typeof a[ADDRESS]!=='string'||!a[ADDRESS].trim())return result('identity_unverified');
  const d=a[DATE];
  const pulled_at=typeof d==='number'&&Number.isFinite(d)&&Math.abs(d)<=8.64e15?new Date(d).toISOString():null;
  return result('parcel_candidate',{parcel_number:parcel,property_id:a[PID],site_address:a[ADDRESS].trim(),pulled_at});
}
export async function lookupChelanParcel(parcel,{fetchImpl=globalThis.fetch}={}){
  const url=chelanParcelUrl(parcel);
  try{
    const r=await fetchImpl(url,{redirect:'error',signal:AbortSignal.timeout(12000),headers:{accept:'application/json'}});
    if(!r.ok)throw Error('source_http');
    const raw=await r.text();
    if(raw.length>100000)throw Error('source_too_large');
    return parseChelanParcel(parcel,JSON.parse(raw));
  }catch{return {status:'source_unavailable',record:null,source_ref:LAYER,building_point_verified:false,request_persisted:false,human_review_required:true};}
}
