// Current-user read-only graph. Visible Jira status is not release authorization.
async function inspectDependencyGraph(root, request, options={}) {
 const limit=options.limit??30, maxDepth=options.depth??5;
 const keyOk=k=>typeof k==="string"&&/^[A-Z][A-Z0-9_]*-\d+$/.test(k);
 if(!keyOk(root)||!Number.isSafeInteger(limit)||limit<1||limit>50||!Number.isSafeInteger(maxDepth)||maxDepth<0||maxDepth>8)return {state:"unavailable",reads:0,blockers:[],unknown:["Invalid review settings"],cycles:[]};
 const cache=new Map(),active=new Set(),done=new Set(),blockers=new Set(),unknown=new Set(),cycles=new Set();let reads=0,rootStatus=null;
 async function visit(key,depth){
  if(!keyOk(key)){unknown.add("Invalid dependency reference");return;}
  if(active.has(key)){cycles.add(key);return;}
  if(done.has(key))return;
  if(depth>maxDepth){unknown.add("Depth limit reached");return;}
  if(reads>=limit){unknown.add("Request budget reached");return;}
  active.add(key);
  try {
   let data=cache.get(key);
   if(!data){reads++;const r=await request(`/rest/api/3/issue/${encodeURIComponent(key)}?fields=status,issuelinks,subtasks`);if(r?.status!==200){unknown.add("Issue or dependency inaccessible");return;}data=await r.json();cache.set(key,data);}
   const f=data?.fields,s=f?.status?.statusCategory?.key;
   if(data?.key!==key||!["new","indeterminate","done"].includes(s)||!Array.isArray(f.issuelinks)||!Array.isArray(f.subtasks)){unknown.add("Issue data incomplete");return;}
   if(key===root)rootStatus=s;else if(s!=="done")blockers.add(key);
   for(const link of f.issuelinks){
    if(link?.inwardIssue){
     if(link.type?.outward==="blocks"&&link.type?.inward==="is blocked by")await visit(link.inwardIssue.key,depth+1);
     else unknown.add("Unmapped inward relationship");
    }
   }
   for(const sub of f.subtasks)await visit(sub?.key,depth+1);
  }catch{unknown.add("Issue read failed");}
  finally{active.delete(key);done.add(key);}
 }
 await visit(root,0);
 const state=rootStatus===null?"unavailable":blockers.size||cycles.size?"blocked":unknown.size?"incomplete":rootStatus==="done"?"done_no_visible_blockers":"open_no_visible_blockers";
 return {state,reads,blockers:[...blockers].sort(),unknown:[...unknown].sort(),cycles:[...cycles].sort(),rootStatus};
}

async function graphTests(){
 const ck=[];const check=(name,pass)=>ck.push({name,pass:!!pass});
 const item=(key,status="done",children=[],links=[])=>({key,fields:{status:{statusCategory:{key:status}},issuelinks:links,subtasks:children.map(key=>({key}))}});
 const request=items=>async path=>{const k=path.split("/issue/")[1].split("?")[0];return{status:items[k]?200:403,json:async()=>items[k]};};
 const base={"X-1":item("X-1","done",["X-2"]),"X-2":item("X-2","done",["X-3"]),"X-3":item("X-3","new")};
 let r=await inspectDependencyGraph("X-1",request(base));check("transitive blocker",r.state==="blocked"&&r.blockers.includes("X-3"));
 r=await inspectDependencyGraph("X-1",request({...base,"X-3":item("X-3")}));check("all visible done",r.state==="done_no_visible_blockers");
 r=await inspectDependencyGraph("X-1",request({...base,"X-3":item("X-3","done",["X-1"])}));check("cycle blocks clearance",r.state==="blocked"&&r.cycles.length===1);
 r=await inspectDependencyGraph("X-1",request({...base,"X-3":null}));check("hidden indirect dependency",r.state==="incomplete");
 r=await inspectDependencyGraph("X-1",request(base),{limit:2});check("request budget fails closed",r.reads===2&&r.state==="incomplete");
 r=await inspectDependencyGraph("X-1",request(base),{depth:1});check("depth budget fails closed",r.state==="incomplete");
 r=await inspectDependencyGraph("X-1",request({...base,"X-1":item("X-1","done",["X-2","X-2"])}));check("duplicate references read once",r.reads===3);
 r=await inspectDependencyGraph("X-1",request({"X-1":item("X-1","done",[],[{inwardIssue:{key:"X-2"},type:{outward:"related"}}])}));check("unknown relation incomplete",r.state==="incomplete");
 r=await inspectDependencyGraph("X-1",request({}));check("unauthorized root",r.state==="unavailable");
 r=await inspectDependencyGraph("../bad",()=>{throw Error("never")});check("invalid key no read",r.reads===0);
 r=await inspectDependencyGraph("X-1",request({"X-1":item("X-1","done",[],[{outwardIssue:{key:"X-2"},type:{outward:"blocks",inward:"is blocked by"}}])}));check("outward relation not upstream dependency",r.state==="done_no_visible_blockers"&&r.reads===1);
 return {scope:"mock_jira_graph",total:ck.length,passed:ck.filter(x=>x.pass).length,checks:ck};
}
export {inspectDependencyGraph,graphTests};
