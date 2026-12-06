// HANA-004: synthetic-only unsigned mesh surface metrics. No centerline, connectivity, physiological or anatomical claim.
function triangleDistance(p,a,b,c){
 const sub=(v,w)=>v.map((x,i)=>x-w[i]), dot=(v,w)=>v.reduce((s,x,i)=>s+x*w[i],0);
 const u=sub(b,a),v=sub(c,a),w=sub(p,a),uu=dot(u,u),uv=dot(u,v),vv=dot(v,v);
 const det=uu*vv-uv*uv;
 if(!Number.isFinite(det)||det<=1e-12*uu*vv||uu===0||vv===0)throw Error("degenerate_triangle");
 const s=(vv*dot(w,u)-uv*dot(w,v))/det,t=(uu*dot(w,v)-uv*dot(w,u))/det;
 if(s>=0&&t>=0&&s+t<=1)return Math.hypot(...w.map((x,i)=>x-s*u[i]-t*v[i]));
 const edge=(x,y)=>{const d=sub(y,x),q=sub(p,x),h=Math.min(1,Math.max(0,dot(q,d)/dot(d,d)));return Math.hypot(...q.map((z,i)=>z-h*d[i]))};
 return Math.min(edge(a,b),edge(b,c),edge(c,a));
}

function auditMesh(mesh){
 const {vertices,triangles}=mesh??{};
 const xyz=v=>Array.isArray(v)&&v.length===3&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<=1e6);
 if(!Array.isArray(vertices)||vertices.length<3||vertices.length>1000000||!vertices.every(xyz)||!Array.isArray(triangles)||!triangles.length||triangles.length>2000000)throw Error("invalid_mesh");
 const edges=new Map(),faces=new Set(),used=new Set();let area=0;
 const bounds=[Array(3).fill(Infinity),Array(3).fill(-Infinity)];
 for(const v of vertices)for(let i=0;i<3;i++){bounds[0][i]=Math.min(bounds[0][i],v[i]);bounds[1][i]=Math.max(bounds[1][i],v[i])}
 for(const f of triangles){
 if(!Array.isArray(f)||f.length!==3||new Set(f).size!==3||!f.every(i=>Number.isInteger(i)&&i>=0&&i<vertices.length))throw Error("invalid_face");
 const key=[...f].sort((a,b)=>a-b).join(":");if(faces.has(key))throw Error("duplicate_face");faces.add(key);
 const [a,b,c]=f.map(i=>vertices[i]);triangleDistance(a,a,b,c);
 const u=b.map((x,i)=>x-a[i]),v=c.map((x,i)=>x-a[i]);
 area+=.5*Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]);
 for(let i=0;i<3;i++){const x=f[i],y=f[(i+1)%3],k=[x,y].sort((a,b)=>a-b).join(":");used.add(x);edges.set(k,(edges.get(k)||0)+1)}
 }
 const incidence=[...edges.values()];
 return {vertices:vertices.length,triangles:triangles.length,area_mm2:area,bounds_mm:bounds,boundary_edges:incidence.filter(x=>x===1).length,nonmanifold_edges:incidence.filter(x=>x>2).length,unused_vertices:vertices.length-used.size,closed_by_edge_incidence:incidence.every(x=>x===2),note:"Edge incidence is not a proof of watertightness, orientation or lack of self-intersection."};
}

function compareLayers(atlas,points){
 const {frame,units,layers,sourceKind}=atlas??{};
 if(typeof frame!=="string"||!frame||units!=="mm"||sourceKind!=="synthetic_fixture"||!Array.isArray(layers)||!layers.length||!Array.isArray(points)||!points.length)throw Error("unadmitted_atlas_or_frame");
 const ids=new Set(),pids=new Set();
 const inventory=layers.map(l=>{
 if(!l||typeof l.id!=="string"||!l.id||ids.has(l.id)||l.frame!==frame||!["nerve","artery","vein","lymphatic","fascia","bone"].includes(l.kind)||!["observed","unavailable"].includes(l.coverage))throw Error("invalid_layer");
 ids.add(l.id);
 if(l.coverage==="unavailable"){if(l.mesh!==undefined)throw Error("unavailable_has_geometry");return {id:l.id,kind:l.kind,coverage:l.coverage}}
 const audit=auditMesh(l.mesh);if(audit.nonmanifold_edges||audit.unused_vertices)throw Error("mesh_quality_hold");
 return {id:l.id,kind:l.kind,coverage:l.coverage,audit};
 });
 const rows=points.map(p=>{
 if(!p||typeof p.id!=="string"||!p.id||pids.has(p.id)||p.frame!==frame||!Array.isArray(p.xyz)||p.xyz.length!==3||!p.xyz.every(x=>Number.isFinite(x)&&Math.abs(x)<=1e6)||!p.coverage||typeof p.coverage!=="object")throw Error("invalid_point");
 pids.add(p.id);
 return {id:p.id,distances:layers.map(l=>{
 if(l.coverage!=="observed"||p.coverage[l.id]!==true)return {layer:l.id,status:"not_evaluable",distance_mm:null};
 const d=l.mesh.triangles.reduce((m,f)=>Math.min(m,triangleDistance(p.xyz,...f.map(i=>l.mesh.vertices[i]))),Infinity);
 return {layer:l.id,status:"observed_fixture",metric:"unsigned_mesh_surface_distance_mm",distance_mm:d};
 })};
 });
 return {schema:"evercraft.hana.mesh-comparison.v1",frame,sourceKind,inventory,rows,real_anatomy_used:false,clinical_claims_authorized:false};
}

function meshChecks(){
 const a=[0,0,0],b=[10,0,0],c=[0,10,0],m={vertices:[a,b,c],triangles:[[0,1,2]]};
 const frame="fixture-mm",layer={id:"n",kind:"nerve",frame,coverage:"observed",mesh:m};
 const atlas={frame,units:"mm",sourceKind:"synthetic_fixture",layers:[layer,{id:"l",kind:"lymphatic",frame,coverage:"unavailable"}]};
 const point={id:"p",frame,xyz:[2,2,3],coverage:{n:true}};
 let passed=0;const ok=v=>{if(!v)throw Error("mesh_check_failed");passed++},bad=fn=>{try{fn();return false}catch{return true}};
 ok(triangleDistance([2,2,3],a,b,c)===3);
 ok(triangleDistance([-3,0,4],a,b,c)===5);
 ok(Math.abs(triangleDistance([8,8,0],a,b,c)-Math.sqrt(18))<1e-12);
 ok(triangleDistance([0,0,0],a,b,c)===0);
 ok(bad(()=>triangleDistance([1,1,1],a,b,[20,0,0])));
 const audit=auditMesh(m);ok(audit.area_mm2===50&&audit.boundary_edges===3&&!audit.closed_by_edge_incidence);
 const tet=auditMesh({vertices:[a,b,c,[0,0,10]],triangles:[[0,1,2],[0,1,3],[0,2,3],[1,2,3]]});ok(tet.closed_by_edge_incidence);
 ok(bad(()=>auditMesh({...m,triangles:[[0,1,5]]})));
 ok(bad(()=>auditMesh({...m,triangles:[[0,1,2],[2,1,0]]})));
 const r=compareLayers(atlas,[point]);ok(r.rows[0].distances[0].distance_mm===3);
 ok(r.rows[0].distances[1].distance_mm===null);
 ok(compareLayers(atlas,[{...point,coverage:{}}]).rows[0].distances[0].distance_mm===null);
 ok(bad(()=>compareLayers({...atlas,sourceKind:"human"},[point])));
 ok(bad(()=>compareLayers(atlas,[{...point,frame:"wrong"}])));
 ok(bad(()=>compareLayers(atlas,[point,point])));
 ok(bad(()=>compareLayers({...atlas,layers:[layer,layer]},[point])));
 ok(bad(()=>compareLayers({...atlas,units:"m"},[point])));
 ok(bad(()=>compareLayers({...atlas,layers:[{...layer,mesh:{...m,vertices:[...m.vertices,[1,1,1]]}}]},[point])));
 return {passed,example:r};
}

export {triangleDistance,auditMesh,compareLayers,meshChecks};
