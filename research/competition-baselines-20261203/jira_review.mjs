// Read-only Jira issue review prototype. Inject requestJira from current-user bridge; mock tests are not live Jira proof.
async function reviewIssue(issueKey, requestJira) {
 if(typeof issueKey!=="string"||!/^[A-Z][A-Z0-9_]*-\d+$/.test(issueKey))return {state:"unavailable"};
 try {
  const res=await requestJira(`/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=status,issuelinks,subtasks`);
  if(!res||res.status!==200)return {state:"unavailable"};
  const data=await res.json();
  if(data?.key!==issueKey)return {state:"unavailable"};
  const fields=data.fields;
  const category=fields?.status?.statusCategory?.key;
  if(!["new","indeterminate","done"].includes(category)||!Array.isArray(fields.issuelinks)||!Array.isArray(fields.subtasks))return {state:"incomplete",reasons:["Missing issue fields"]};
  const open=[],unknown=[];
  const refs=[];
  for(const link of fields.issuelinks) {
   if(link?.type?.outward==="blocks"&&link?.type?.inward==="is blocked by"){
    if(link.inwardIssue)refs.push(link.inwardIssue.key);
   } else if(link?.inwardIssue){unknown.push("Unrecognized inward relationship");}
  }
  for(const task of fields.subtasks)refs.push(task?.key);
  for(const key of [...new Set(refs)]){
   if(typeof key!=="string"||!/^[A-Z][A-Z0-9_]*-\d+$/.test(key)||key===issueKey){unknown.push("Invalid dependency reference");continue;}
   const child=await requestJira(`/rest/api/3/issue/${encodeURIComponent(key)}?fields=status`);
   if(!child||child.status!==200){unknown.push("Dependency unavailable");continue;}
   const d=await child.json();
   if(d?.key!==key||!["new","indeterminate","done"].includes(d?.fields?.status?.statusCategory?.key)){unknown.push("Dependency status unknown");continue;}
   if(d.fields.status.statusCategory.key!=="done")open.push(key);
  }
  if(open.length)return {state:"blocked",open,unknown,category};
  if(unknown.length)return {state:"incomplete",reasons:unknown,category};
  return {state:category==="done"?"status_done_no_visible_blockers":"in_progress_no_visible_blockers",category,open:[]};
 }catch{return {state:"unavailable"};}
}

async function testReview(){
 const status=k=>({statusCategory:{key:k}});
 const root=(category="done",links=[],subtasks=[])=>({key:"DEMO-1",fields:{status:status(category),issuelinks:links,subtasks}});
 const dep=(key,category)=>({key,fields:{status:status(category)}});
 const link=(key)=>({type:{outward:"blocks",inward:"is blocked by"},inwardIssue:{key}});
 const cases=[
 ["done with no visible blockers",root(),"status_done_no_visible_blockers",{}],
 ["open root",root("indeterminate"),"in_progress_no_visible_blockers",{}],
 ["open subtask",root("done",[],[{key:"DEMO-2"}]),"blocked",{"DEMO-2":dep("DEMO-2","new")}],
 ["open dependency",root("done",[link("DEMO-2")]),"blocked",{"DEMO-2":dep("DEMO-2","indeterminate")}],
 ["resolved dependency",root("done",[link("DEMO-2")]),"status_done_no_visible_blockers",{"DEMO-2":dep("DEMO-2","done")}],
 ["hidden dependency",root("done",[link("DEMO-2")]),"incomplete",{}],
 ["unknown dependency status",root("done",[link("DEMO-2")]),"incomplete",{"DEMO-2":dep("DEMO-2","bogus")}],
 ["wrong issue identity",root("done",[link("DEMO-2")]),"incomplete",{"DEMO-2":dep("DEMO-3","done")}],
 ["unrecognized relationship",root("done",[{type:{name:"custom"},inwardIssue:{key:"DEMO-2"}}]),"incomplete",{}],
 ["missing links",{key:"DEMO-1",fields:{status:status("done"),subtasks:[]}},"incomplete",{}],
 ["unauthorized root",null,"unavailable",{}],
 ["wrong root identity",{...root(),key:"DEMO-9"},"unavailable",{}],
 ["self dependency",root("done",[link("DEMO-1")]),"incomplete",{}],
 ["duplicate references",root("done",[link("DEMO-2")],[{key:"DEMO-2"}]),"status_done_no_visible_blockers",{"DEMO-2":dep("DEMO-2","done")}],
 ["outward blocks other",root("done",[{type:{outward:"blocks",inward:"is blocked by"},outwardIssue:{key:"DEMO-2"}}]),"status_done_no_visible_blockers",{}],
 ["mixed open and hidden",root("done",[link("DEMO-2"),link("DEMO-3")]),"blocked",{"DEMO-2":dep("DEMO-2","new")}]
 ];
 const rows=[];
 for(const [name,main,expected,deps] of cases){
  let reads=0;
  const request=async path=>{reads++;const key=path.split("/issue/")[1].split("?")[0];const data=key==="DEMO-1"?main:deps[key];return {status:data?200:403,json:async()=>data};};
  const result=await reviewIssue("DEMO-1",request);
  const baseline=main?.fields?.status?.statusCategory?.key==="done";
  const expectedDone=expected==="status_done_no_visible_blockers";
  rows.push({name,expected,actual:result.state,pass:result.state===expected&&(name!=="duplicate references"||reads===2),reads,baselineDone:baseline,expectedDone,baselineFalseClear:baseline&&!expectedDone,candidateFalseClear:result.state==="status_done_no_visible_blockers"&&!expectedDone});
 }
 const invalid=await reviewIssue("../private",()=>{throw Error("must not call")});
 rows.push({name:"invalid key rejected",expected:"unavailable",actual:invalid.state,pass:invalid.state==="unavailable"});
 return {scope:"mock_jira_api_constructed_cases",passed:rows.filter(r=>r.pass).length,total:rows.length,baselineFalseClear:rows.filter(r=>r.baselineFalseClear).length,candidateFalseClear:rows.filter(r=>r.candidateFalseClear).length,rows};
}
export { reviewIssue, testReview };
