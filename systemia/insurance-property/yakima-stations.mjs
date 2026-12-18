// Official station directory snapshot, checked 2026-12-18. Not a dispatch assignment.
const D="Yakima County Fire District 5",Y="Yakima Fire Department";
const ds=(n,name,address,city,slug,shared=null)=>({id:"ycfd5-"+n,name:"District 5 Station "+n+" - "+name,address:address+", "+city+", WA, USA",department:D,shared_department:shared,source_ref:"https://www.ycfd5.org/"+slug});
const ys=(n,address)=>({id:"yfd-"+n,name:"Yakima Station "+n,address:address+", Yakima, WA, USA",department:Y,shared_department:null,source_ref:"https://yakimafire.com/contact-yakima-fire-department/"});
export const STATIONS=Object.freeze([
 ds(1,"White Swan","240 Curtis Street","White Swan","station1whiteswan"),
 ds(3,"Harrah","4111 Harrah Road","Harrah","station3harrah"),
 ds(4,"Gamache","8080 Ashue Road","Toppenish","station4gamache"),
 ds(5,"Parker","360 Columbia Street","Parker","station5parker"),
 ds(6,"Wapato","205 Frontage Road","Wapato","station6wapato","Wapato Fire Department"),
 ds(7,"Sawyer","6801 Yakima Valley Highway","Wapato","station7sawyer"),
 ds(9,"Toppenish","9 Buena Way","Toppenish","station9toppenish"),
 ds(10,"Zillah","717 1st Avenue","Zillah","station10zillah","Zillah Fire Department"),
 ds(11,"Granger","499 Main Street","Granger","station11granger","Granger Fire Department"),
 ds(12,"Outlook","3720 Van Belle Road","Outlook","station12outlook"),
 ds(13,"Sunnyside","511 S 8th Street","Sunnyside","station13sunnyside","Sunnyside Fire Department"),
 ds(14,"Grandview","110 Avenue A","Grandview","station14grandview","Grandview Fire Department"),
 ds(15,"Mabton","315 North Street","Mabton","station15mabton"),
 ds(16,"Satus","871 S Satus Road","Toppenish","station16satus"),
 ys(91,"401 North Front Street"),ys(92,"7707 Tieton Drive"),ys(93,"511 North 40th Avenue"),
 ys(94,"2404 West Washington Avenue"),ys(95,"807 East Nob Hill Boulevard")
].map(Object.freeze));
export function stationCandidates(department){
 return STATIONS.filter(s=>s.department===department||s.shared_department===department);
}
const nonempty=x=>typeof x==="string"&&x.trim().length>0;
export function reviewStationRoutes({department,property_point_ref,receipts=[]}={}){
 const candidates=stationCandidates(department);
 const allowed=new Set(candidates.map(s=>s.id));
 const routes=[],rejected=[];
 if(!Array.isArray(receipts))throw TypeError("receipts_required");
 for(const r of receipts){
  if(!r||!allowed.has(r.station_id)||!nonempty(property_point_ref)||r.property_point_ref!==property_point_ref||
    r.method!=="road_route"||r.direction!=="station_to_property"||!nonempty(r.source_ref)||
    !nonempty(r.station_point_ref)||!Number.isFinite(r.distance_meters)||r.distance_meters<=0||
    !nonempty(r.retrieved_at)||!Number.isFinite(Date.parse(r.retrieved_at))){
   rejected.push(r?.station_id??null);continue;
  }
  routes.push({station_id:r.station_id,distance_miles:r.distance_meters/1609.344,source_ref:r.source_ref,retrieved_at:r.retrieved_at,station_point_ref:r.station_point_ref});
 }
 routes.sort((a,b)=>a.distance_miles-b.distance_miles);
 const unique=new Set(routes.map(r=>r.station_id));
 const complete=candidates.length>0&&unique.size===candidates.length&&routes.length===unique.size&&rejected.length===0;
 return {directory_scope:"partial_official_snapshot",candidates,routes,rejected,
  comparison_complete_for_listed_candidates:complete,
  nearest_listed_route_candidate:complete?routes[0]:null,
  responding_department:null,responding_station:null,station_road_miles:null,protection_class:null,
  human_review_required:true,request_persisted:false};
}
