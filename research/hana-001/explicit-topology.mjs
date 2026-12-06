// HANA-004 synthetic explicit graph geometry. Never infer biological connections from spatial proximity.
function topologyMetrics(g){
 const {frame,units,sourceKind,nodes,edges}=g??{};
 if(typeof frame!=="string"||!frame||units!=="mm"||sourceKind!=="synthetic_fixture"||!Array.isArray(nodes)||nodes.length<1||nodes.length>250||!Array.isArray(edges)||edges.length>3000)throw Error("graph_unadmitted");
 const n=new Map(),adj=new Map(),seen=new Set(),paths=[];
 for(const x of nodes){
 if(!x||typeof x.id!=="string"||!x.id||n.has(x.id)||!Array.isArray(x.xyz)||x.xyz.length!==3||!x.xyz.every(v=>Number.isFinite(v)&&Math.abs(v)<=1e6))throw Error("node_invalid");
 n.set(x.id,x.xyz);adj.set(x.id,[]);
 }
 const norm=v=>Math.hypot(...v),sub=(a,b)=>a.map((x,i)=>x-b[i]);
 for(const e of edges){
 if(!e||!n.has(e.a)||!n.has(e.b)||e.a===e.b||e.provenance!=="explicit_fixture_connection")throw Error("edge_invalid");
 const k=JSON.stringify([e.a,e.b].sort());if(seen.has(k))throw Error("edge_duplicate");seen.add(k);
 const d=norm(sub(n.get(e.a),n.get(e.b)));
 if(d<=0)throw Error("zero_length_edge");
 adj.get(e.a).push(e.b);adj.get(e.b).push(e.a);paths.push({a:e.a,b:e.b,straight_length_mm:d});
 }
 const components=[],visited=new Set();
 for(const id of n.keys())if(!visited.has(id)){
 const q=[id];visited.add(id);for(let i=0;i<q.length;i++)for(const v of adj.get(q[i]))if(!visited.has(v)){visited.add(v);q.push(v)}components.push(q);
 }
 const centrality=new Map([...n.keys()].map(id=>[id,0]));
 // Brandes unweighted undirected graph betweenness; no flow weights inferred.
 for(const s of n.keys()){
 const stack=[],pred=new Map([...n.keys()].map(v=>[v,[]])),sigma=new Map([...n.keys()].map(v=>[v,0])),dist=new Map([...n.keys()].map(v=>[v,-1])),q=[s];
 sigma.set(s,1);dist.set(s,0);
 for(let i=0;i<q.length;i++){
 const v=q[i];stack.push(v);
 for(const w of adj.get(v)){
 if(dist.get(w)<0){dist.set(w,dist.get(v)+1);q.push(w)}
 if(dist.get(w)===dist.get(v)+1){sigma.set(w,sigma.get(w)+sigma.get(v));pred.get(w).push(v)}
 }
 }
 const delta=new Map([...n.keys()].map(v=>[v,0]));
 while(stack.length){
 const w=stack.pop();for(const v of pred.get(w))delta.set(v,delta.get(v)+sigma.get(v)/sigma.get(w)*(1+delta.get(w)));
 if(w!==s)centrality.set(w,centrality.get(w)+delta.get(w));
 }
 }
 const rows=[...n.keys()].map(id=>{
 const nbr=adj.get(id),angles=[];
 if(nbr.length>=3)for(let i=0;i<nbr.length;i++)for(let j=i+1;j<nbr.length;j++){
 const u=sub(n.get(nbr[i]),n.get(id)),v=sub(n.get(nbr[j]),n.get(id));
 const cos=u.reduce((s,x,k)=>s+x*v[k],0)/(norm(u)*norm(v));
 angles.push(Math.acos(Math.min(1,Math.max(-1,cos)))*180/Math.PI);
 }
 return {id,degree:nbr.length,betweenness_unweighted_unnormalized:centrality.get(id)/2,branch_angles_deg:angles};
 });
 return {schema:"evercraft.hana.explicit-topology.v1",components,rows,edges:paths,sourceKind,clinical_claims_authorized:false,warning:"Explicit synthetic topology only. Straight edge lengths are not anatomical path lengths; betweenness is not physiological flow."};
}

function topologyChecks(){
 const base={frame:"fixture",units:"mm",sourceKind:"synthetic_fixture",nodes:[{id:"c",xyz:[0,0,0]},{id:"a",xyz:[1,0,0]},{id:"b",xyz:[0,1,0]},{id:"d",xyz:[-1,0,0]},{id:"isolated",xyz:[0,0,0]}],edges:["a","b","d"].map(b=>({a:"c",b,provenance:"explicit_fixture_connection"}))};
 let passed=0;const ok=v=>{if(!v)throw Error("topology_check_failed");passed++},bad=f=>{try{f();return false}catch{return true}};
 const r=topologyMetrics(base),c=r.rows.find(x=>x.id==="c");
 ok(c.degree===3);ok(c.betweenness_unweighted_unnormalized===3);ok(c.branch_angles_deg.sort((a,b)=>a-b).join(",")==="90,90,180");
 ok(r.components.length===2);ok(r.rows.find(x=>x.id==="isolated").degree===0);ok(r.rows.find(x=>x.id==="a").betweenness_unweighted_unnormalized===0);
 ok(bad(()=>topologyMetrics({...base,sourceKind:"human"})));
 ok(bad(()=>topologyMetrics({...base,edges:[...base.edges,{a:"c",b:"a",provenance:"explicit_fixture_connection"}]})));
 ok(bad(()=>topologyMetrics({...base,edges:[{a:"c",b:"a",provenance:"proximity_inferred"}]})));
 ok(bad(()=>topologyMetrics({...base,edges:[{a:"c",b:"isolated",provenance:"explicit_fixture_connection"}]})));
 ok(bad(()=>topologyMetrics({...base,edges:[{a:"c",b:"missing",provenance:"explicit_fixture_connection"}]})));
 ok(bad(()=>topologyMetrics({...base,nodes:[...base.nodes,base.nodes[0]]})));
 return {passed,example:r};
}

export {topologyMetrics,topologyChecks};
