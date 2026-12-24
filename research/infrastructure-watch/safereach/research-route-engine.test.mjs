import {evaluateResearchRoutes} from "./research-route-engine.mjs";
const graph={
  "mode": "SYNTHETIC_RESEARCH_ONLY",
  "nodes": [
    {
      "id": "start",
      "kind": "junction",
      "reviewed": true
    },
    {
      "id": "a",
      "kind": "junction",
      "reviewed": true
    },
    {
      "id": "b",
      "kind": "junction",
      "reviewed": true
    },
    {
      "id": "exit",
      "kind": "exit",
      "reviewed": true
    },
    {
      "id": "refuge",
      "kind": "refuge",
      "reviewed": false
    }
  ],
  "edges": [
    {
      "id": "stairs",
      "from": "start",
      "to": "a",
      "meters": 40,
      "grade": 0.02,
      "state": "reviewed",
      "access": "stairs"
    },
    {
      "id": "a-exit",
      "from": "a",
      "to": "exit",
      "meters": 40,
      "grade": 0,
      "state": "reviewed",
      "access": "step_free"
    },
    {
      "id": "ramp",
      "from": "start",
      "to": "b",
      "meters": 70,
      "grade": 0.04,
      "state": "reviewed",
      "access": "step_free"
    },
    {
      "id": "b-exit",
      "from": "b",
      "to": "exit",
      "meters": 70,
      "grade": 0,
      "state": "reviewed",
      "access": "step_free"
    },
    {
      "id": "shortcut",
      "from": "start",
      "to": "refuge",
      "meters": 5,
      "grade": 0,
      "state": "reviewed",
      "access": "step_free"
    },
    {
      "id": "unknown",
      "from": "start",
      "to": "exit",
      "meters": 1,
      "grade": 0,
      "state": "unknown",
      "access": "step_free"
    }
  ]
};
function runTests(engine,g){
  const req={start:"start",mobility:"walking",speedMps:1,blockedEdges:[]};
  const run=(patch={},graphPatch={})=>engine({...g,...graphPatch},{...req,...patch});
  const cases=[
    ["fastest reviewed route",()=>run().routes[0].edgeIds.join(",")==="stairs,a-exit"],
    ["edge-disjoint alternate",()=>run().routes[1].edgeIds.join(",")==="ramp,b-exit"],
    ["step-free excludes stairs",()=>run({mobility:"step_free"}).routes[0].edgeIds[0]==="ramp"],
    ["blocked primary reroutes",()=>run({blockedEdges:["stairs"]}).routes[0].edgeIds[0]==="ramp"],
    ["both paths blocked fails closed",()=>run({blockedEdges:["stairs","ramp"]}).reason==="NO_REVIEWED_PATH_IN_GRAPH"],
    ["unreviewed refuge never selected",()=>run().routes.every(r=>r.destination==="exit")],
    ["unknown edge excluded",()=>run().routes.every(r=>!r.edgeIds.includes("unknown"))],
    ["real graph locked",()=>run({}, {mode:"REAL"}).reason==="REAL_WORLD_ROUTING_NOT_ADMITTED"],
    ["unknown start held",()=>run({start:"missing"}).reason==="START_NOT_REVIEWED"],
    ["unknown blockage held",()=>run({blockedEdges:["missing"]}).reason==="UNKNOWN_BLOCKAGE"],
    ["invalid speed held",()=>run({speedMps:0}).reason==="INVALID_REQUEST"],
    ["no reviewed destination held",()=>run({}, {nodes:g.nodes.map(n=>n.kind==="exit"?{...n,reviewed:false}:n)}).reason==="NO_REVIEWED_DESTINATION"],
    ["one-way graph not reversed",()=>run({start:"exit"}).reason==="NO_REVIEWED_DESTINATION"],
    ["step-free grade excluded",()=>run({mobility:"step_free"},{edges:g.edges.map(e=>e.id==="ramp"?{...e,grade:.12}:e)}).reason==="NO_REVIEWED_PATH_IN_GRAPH"],
    ["malformed edge rejected",()=>run({}, {edges:[...g.edges,{...g.edges[0]}]}).reason==="INVALID_EDGE"],
    ["directed alternate absent labeled",()=>run({blockedEdges:["stairs"]}).alternativeStatus==="NO_EDGE_DISJOINT_ALTERNATIVE_IN_GRAPH"],
    ["slower profile increases modeled time",()=>run({speedMps:.5}).routes[0].modeledSeconds>run().routes[0].modeledSeconds]
  ];
  return cases.map(([name,fn])=>{try{return {name,pass:fn()===true}}catch(e){return {name,pass:false,error:String(e)}}});
}
const results=runTests(evaluateResearchRoutes,graph); console.log(JSON.stringify({status:results.every(r=>r.pass)?'SYNTHETIC_PASS':'HOLD',results},null,2)); if(results.some(r=>!r.pass))process.exitCode=1;
