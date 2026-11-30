import {createHash} from 'node:crypto';

const KEY=/^[a-z0-9][a-z0-9-]{1,90}$/;
const IDEMPOTENCY=/^[A-Za-z0-9._:-]{8,128}$/;
const ACTIVE=new Set(['pending_payment','confirmed','checked_in','retrieval_requested','staged']);

function fail(code){throw new Error(`skyops_${code}`)}
function integer(value,name,{min=0,max=Number.MAX_SAFE_INTEGER}={}){
 if(!Number.isSafeInteger(value)||value<min||value>max)fail(`invalid_${name}`);
 return value;
}
function instant(value,name){
 const ms=Date.parse(value);
 if(!Number.isFinite(ms))fail(`invalid_${name}`);
 return new Date(ms).toISOString();
}
function canonical(value){return JSON.stringify(value,Object.keys(value).sort())}
function sha(value){return createHash('sha256').update(value).digest('hex')}

export function validateSkyOpsTenant(value){
 if(!value||!KEY.test(value.tenant_key||'')||!KEY.test(value.facility_key||''))
  fail('invalid_tenant_scope');
 const capacity=integer(value.capacity,'capacity',{min:1,max:100000});
 const timezone=String(value.timezone||'');
 try{new Intl.DateTimeFormat('en-US',{timeZone:timezone}).format(new Date())}
 catch{fail('invalid_timezone')}
 return {tenant_key:value.tenant_key,facility_key:value.facility_key,capacity,timezone};
}

export function calculateParkingPrice({arrival_at,departure_at,rate_cents_per_day,
 access_fee_cents=0,tax_basis_points=0}){
 const arrival=instant(arrival_at,'arrival_at');
 const departure=instant(departure_at,'departure_at');
 const duration=Date.parse(departure)-Date.parse(arrival);
 if(duration<=0||duration>366*86400000)fail('invalid_stay_window');
 const days=Math.max(1,Math.ceil(duration/86400000));
 const daily=integer(rate_cents_per_day,'rate_cents_per_day',{min:1,max:10000000});
 const fee=integer(access_fee_cents,'access_fee_cents',{max:10000000});
 const bps=integer(tax_basis_points,'tax_basis_points',{max:10000});
 const subtotal=days*daily+fee;
 const tax=Math.round(subtotal*bps/10000);
 return {currency:'usd',arrival_at:arrival,departure_at:departure,billable_days:days,
  parking_cents:days*daily,access_fee_cents:fee,tax_cents:tax,total_cents:subtotal+tax};
}

export function activeReservationCount({reservations,tenant_key,facility_key,arrival_at,departure_at}){
 if(!Array.isArray(reservations))fail('invalid_reservations');
 const start=Date.parse(instant(arrival_at,'arrival_at'));
 const end=Date.parse(instant(departure_at,'departure_at'));
 return reservations.filter(row=>row?.tenant_key===tenant_key&&row?.facility_key===facility_key&&
  ACTIVE.has(row.status)&&Date.parse(row.arrival_at)<end&&Date.parse(row.departure_at)>start).length;
}

export function admitReservation({tenant,reservations=[],request,pricing}){
 const scope=validateSkyOpsTenant(tenant);
 if(!request||!IDEMPOTENCY.test(request.idempotency_key||''))fail('invalid_idempotency_key');
 if(typeof request.customer_ref!=='string'||request.customer_ref.length<8||request.customer_ref.length>128)
  fail('invalid_customer_ref');
 const duplicate=reservations.find(row=>row?.tenant_key===scope.tenant_key&&
  row?.idempotency_key===request.idempotency_key);
 if(duplicate)return {accepted:true,duplicate:true,reservation:duplicate};
 const price=calculateParkingPrice({...pricing,arrival_at:request.arrival_at,departure_at:request.departure_at});
 const occupied=activeReservationCount({reservations,...scope,
  arrival_at:price.arrival_at,departure_at:price.departure_at});
 if(occupied>=scope.capacity)return {accepted:false,duplicate:false,reason:'sold_out',
  availability:{capacity:scope.capacity,occupied,remaining:0}};
 const identity={tenant_key:scope.tenant_key,facility_key:scope.facility_key,
  idempotency_key:request.idempotency_key,customer_ref:request.customer_ref,
  arrival_at:price.arrival_at,departure_at:price.departure_at};
 const reservation={reservation_id:'sky_'+sha(canonical(identity)).slice(0,24),...identity,
  status:'pending_payment',price,created_at:instant(request.requested_at,'requested_at')};
 return {accepted:true,duplicate:false,reservation,
  availability:{capacity:scope.capacity,occupied,remaining:scope.capacity-occupied-1}};
}

export function authorizeSkyOpsActor({actor,tenant_key,facility_key,allowed_roles}){
 if(!actor||actor.active!==true||!KEY.test(tenant_key||'')||!KEY.test(facility_key||'')||
  !Array.isArray(allowed_roles)||!allowed_roles.includes(actor.role)||
  actor.tenant_key!==tenant_key||!Array.isArray(actor.facility_keys)||
  !actor.facility_keys.includes(facility_key))return {authorized:false,reason:'access_denied'};
 return {authorized:true,role:actor.role,tenant_key,facility_key};
}
