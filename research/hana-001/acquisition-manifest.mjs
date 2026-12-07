// HANA-005: manifest consistency gate only; never grants anatomical scoring authority.
function verifyManifest(receipt,inventory){
 const fail=(s)=>{throw Error(s)},hash=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x),safe=x=>typeof x==="string"&&x.length>0&&!x.startsWith("/")&&!x.includes("\\")&&!x.split("/").some(p=>p===".."||p==="."||p==="")&&!x.includes("\0");
 if(receipt?.schema!=="evercraft.hana.forearm-acquisition.v1"||receipt.doi!=="10.5281/zenodo.3728255"||receipt.publisher_md5_verified!==true||receipt.license!=="CC-BY-4.0"||!hash(receipt.archive_sha256)||!Number.isSafeInteger(receipt.archive_bytes)||receipt.archive_bytes<=0||receipt.archive_bytes>20000000||receipt.geometry_units!=="unverified"||receipt.coordinate_frame!=="unverified"||receipt.registration_authorized!==false||receipt.anatomical_scoring_authorized!==false||receipt.clinical_claims_authorized!==false)fail("invalid_acquisition_contract");
 if(inventory?.archive_sha256!==receipt.archive_sha256||inventory.archive_bytes!==receipt.archive_bytes||inventory.publisher_md5!=="2ed767686667e5faeb8c04726776c786")fail("archive_readback_mismatch");
 const rows=receipt.members,obs=inventory.members;
 if(!Array.isArray(rows)||!Array.isArray(obs)||rows.length===0||rows.length>1000||rows.length!==obs.length)fail("member_count_mismatch");
 const map=new Map();
 for(const r of obs){if(!safe(r?.path)||map.has(r.path)||!hash(r.sha256)||!Number.isSafeInteger(r.bytes)||r.bytes<0)fail("invalid_readback_member");map.set(r.path,r)}
 let obj=0;const seen=new Set();
 for(const r of rows){
 if(!safe(r?.path)||seen.has(r.path)||!hash(r.sha256)||!Number.isSafeInteger(r.bytes)||r.bytes<0)fail("invalid_receipt_member");seen.add(r.path);
 const b=map.get(r.path);if(!b||b.sha256!==r.sha256||b.bytes!==r.bytes)fail("member_readback_mismatch");
 if(r.path.toLowerCase().endsWith(".obj")){
 if(!Number.isSafeInteger(r.vertices)||r.vertices<1||!Number.isSafeInteger(r.face_records)||r.face_records<1||!Array.isArray(r.bounds_raw_units)||r.bounds_raw_units.length!==2||!r.bounds_raw_units.every(v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite))||r.bounds_raw_units[0].some((x,i)=>x>r.bounds_raw_units[1][i]))fail("invalid_obj_metadata");obj++;
 }
 }
 if(!obj)fail("no_obj_meshes");
 return {status:"manifest_consistent_with_supplied_readback",members:rows.length,obj_candidates:obj,geometry_units:"unverified",coordinate_frame:"unverified",registration_authorized:false,anatomical_scoring_authorized:false,clinical_claims_authorized:false,warning:"This function compares supplied metadata only. Independent byte-level rehash and geometry review remain required."};
}

function manifestChecks(){
 const hash="a".repeat(64),m={path:"bone.obj",bytes:34,sha256:hash,vertices:3,face_records:1,bounds_raw_units:[[0,0,0],[1,2,3]]};
 const r={schema:"evercraft.hana.forearm-acquisition.v1",doi:"10.5281/zenodo.3728255",publisher_md5_verified:true,license:"CC-BY-4.0",archive_sha256:hash,archive_bytes:100,geometry_units:"unverified",coordinate_frame:"unverified",registration_authorized:false,anatomical_scoring_authorized:false,clinical_claims_authorized:false,members:[m]};
 const o={archive_sha256:hash,archive_bytes:100,publisher_md5:"2ed767686667e5faeb8c04726776c786",members:[m]};
 let passed=0;const ok=v=>{if(!v)throw Error("manifest_check_failed");passed++},bad=f=>{try{f();return false}catch{return true}};
 ok(verifyManifest(r,o).obj_candidates===1);
 ok(bad(()=>verifyManifest({...r,registration_authorized:true},o)));
 ok(bad(()=>verifyManifest({...r,geometry_units:"mm"},o)));
 ok(bad(()=>verifyManifest(r,{...o,archive_sha256:"b".repeat(64)})));
 ok(bad(()=>verifyManifest(r,{...o,publisher_md5:"wrong"})));
 ok(bad(()=>verifyManifest(r,{...o,members:[]})));
 ok(bad(()=>verifyManifest(r,{...o,members:[{...m,sha256:"b".repeat(64)}]})));
 ok(bad(()=>verifyManifest({...r,members:[{...m,path:"../bone.obj"}]},o)));
 ok(bad(()=>verifyManifest({...r,members:[{...m,vertices:0}]},o)));
 ok(bad(()=>verifyManifest({...r,members:[{...m,bounds_raw_units:[[2,0,0],[1,2,3]]}]},o)));
 ok(bad(()=>verifyManifest({...r,members:[m,m]},{...o,members:[m,m]})));
 ok(bad(()=>verifyManifest({...r,members:[{...m,path:"readme.txt"}]},{...o,members:[{...m,path:"readme.txt"}]})));
 return {passed,synthetic:true,actual_archive_used:false,example:verifyManifest(r,o)};
}

export {verifyManifest,manifestChecks};
