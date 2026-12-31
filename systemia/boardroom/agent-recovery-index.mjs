function indexAgentRecovery(archives){
 const schemas=new Set(["evercraft.superagent-live-source-capture.v1","evercraft.superagent-work-artifact-capture.v1","evercraft.original-superagent-memory-capture.v1"]);
 const groups=new Map(),seen=new Map();
 const valid=x=>typeof x==="string"&&x.length>0&&x.length<=300;
 for(const raw of archives){
  if(typeof raw!=="string")throw Error("Archive text required");
  const [header,...rows]=raw.replace(/^\uFEFF/,"").trim().split(/\r?\n/).map(JSON.parse);
  if(!schemas.has(header?.schema))throw Error("Unsupported recovery schema");
  for(const row of rows){
   const id=row.app_id??row.agent_id,name=row.agent;
   if(!valid(id)||!valid(name))throw Error("Missing agent identity");
   const type=header.schema==="evercraft.original-superagent-memory-capture.v1"?"memory":"source";
   const key=type==="memory"?row.record?.id:row.path;
   if(!valid(key))throw Error("Missing record identity");
   if(type==="source"&&(key.startsWith("/")||key.split("/").includes("..")||typeof row.content!=="string"))throw Error("Unsafe source reference");
   if(type==="memory"&&typeof row.record?.content!=="string")throw Error("Missing memory content");
   const identity=JSON.stringify([id,type,key]),payload=JSON.stringify(row);
   if(seen.has(identity)){if(seen.get(identity)!==payload)throw Error("Conflicting recovered record");continue}
   seen.set(identity,payload);
   if(!groups.has(id))groups.set(id,{id,name,sourceFiles:0,memoryRecords:0,identityFiles:0,workArtifacts:0});
   const g=groups.get(id);if(g.name!==name)throw Error("Agent name conflict");
   if(type==="memory")g.memoryRecords++;
   else{g.sourceFiles++;if(header.schema==="evercraft.superagent-live-source-capture.v1")g.identityFiles++;else g.workArtifacts++}
  }
 }
 return {schema:"evercraft.agent-recovery-index.v1",agents:[...groups.values()].sort((a,b)=>a.id.localeCompare(b.id)),distinctRecords:seen.size,authority:"historical_read_only",liveIdentityVerified:false,executionAuthority:false,credentialTransfer:false};
}
export {indexAgentRecovery};
