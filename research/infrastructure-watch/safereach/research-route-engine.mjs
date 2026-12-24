// SafeReach synthetic research only; real-world routing is intentionally locked.
export function evaluateResearchRoutes(graph,request){
  const hold=reason=>({status:"HOLD",reason,routes:[]});
  if(graph?.mode!=="SYNTHETIC_RESEARCH_ONLY")return hold("REAL_WORLD_ROUTING_NOT_ADMITTED");
  if(!Array.isArray(graph.nodes)||!Array.isArray(graph.edges)||graph.nodes.length>10000||graph.edges.length>50000)return hold("INVALID_GRAPH");
  if(!request||!["walking","step_free"].includes(request.mobility)||!Number.isFinite(request.speedMps)||request.speedMps<=0||request.speedMps>3||!Array.isArray(request.blockedEdges)||request.blockedEdges.some(x=>typeof x!=="string"))return hold("INVALID_REQUEST");
  const nodes=new Map(),edges=new Map(),adj=new Map();
  for(const n of graph.nodes){
    if(!n||typeof n.id!=="string"||!n.id||nodes.has(n.id)||!["junction","exit","refuge"].includes(n.kind)||typeof n.reviewed!=="boolean")return hold("INVALID_NODE");
    nodes.set(n.id,n);adj.set(n.id,[]);
  }
  for(const e of graph.edges){
    if(!e||typeof e.id!=="string"||!e.id||edges.has(e.id)||!nodes.has(e.from)||!nodes.has(e.to)||e.from===e.to||!Number.isFinite(e.meters)||e.meters<=0||!["reviewed","unknown","closed"].includes(e.state)||!["step_free","stairs","unknown"].includes(e.access)||!Number.isFinite(e.grade)||Math.abs(e.grade)>1)return hold("INVALID_EDGE");
    edges.set(e.id,e);
  }
  if(!nodes.has(request.start)||!nodes.get(request.start).reviewed)return hold("START_NOT_REVIEWED");
  if(request.blockedEdges.some(id=>!edges.has(id)))return hold("UNKNOWN_BLOCKAGE");
  const blocked=new Set(request.blockedEdges);
  for(const e of edges.values()){
    if(e.state!=="reviewed"||blocked.has(e.id)||!nodes.get(e.from).reviewed||!nodes.get(e.to).reviewed)continue;
    if(request.mobility==="step_free"&&(e.access!=="step_free"||Math.abs(e.grade)>0.0833))continue;
    if(e.access==="unknown")continue;
    adj.get(e.from).push(e);
  }
  const targets=new Set([...nodes.values()].filter(n=>n.reviewed&&(n.kind==="exit"||n.kind==="refuge")&&n.id!==request.start).map(n=>n.id));
  if(!targets.size)return hold("NO_REVIEWED_DESTINATION");
  function search(exclude){
    const distances=new Map([[request.start,0]]),prev=new Map(),done=new Set();
    while(true){
      let u=null,best=Infinity;
      for(const [id,cost] of distances)if(!done.has(id)&&cost<best){u=id;best=cost;}
      if(u===null)return null;
      if(targets.has(u)){
        const path=[];let cursor=u;
        while(cursor!==request.start){const e=prev.get(cursor);if(!e)return null;path.unshift(e.id);cursor=e.from;}
        return {destination:u,edgeIds:path,distanceM:path.reduce((sum,id)=>sum+edges.get(id).meters,0),modeledSeconds:Math.round(best)};
      }
      done.add(u);
      for(const e of adj.get(u)){
        if(exclude.has(e.id)||done.has(e.to))continue;
        // Research-only illustrative slope penalty, not calibrated to evacuation or accessibility standards.
        const cost=best+e.meters/request.speedMps*(1+4*Math.abs(e.grade));
        if(cost<(distances.get(e.to)??Infinity)){distances.set(e.to,cost);prev.set(e.to,e);}
      }
    }
  }
  const primary=search(new Set());
  if(!primary)return hold("NO_REVIEWED_PATH_IN_GRAPH");
  const alternate=search(new Set(primary.edgeIds));
  return {status:"SYNTHETIC_RESEARCH_RESULT",routes:alternate?[primary,alternate]:[primary],alternativeStatus:alternate?"DIRECTED_EDGE_DISJOINT_ONLY":"NO_EDGE_DISJOINT_ALTERNATIVE_IN_GRAPH",limits:["Not a real evacuation route or safety assessment.","Times are uncalibrated model estimates, not tsunami arrival or survival estimates.","Edge-disjoint routes may share physical corridors, structures or hazards. Step-free test is illustrative and not accessibility certification."]};
}
