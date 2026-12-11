function buildHistoricalIndex(history){
 const records=Object.values(history??{});const byType=new Map();
 for(const item of records){if(!item?.entity||typeof item.record?.id!=="string")throw Error("Invalid historical record");if(!byType.has(item.entity))byType.set(item.entity,new Map());const group=byType.get(item.entity);if(group.has(item.record.id))throw Error("Duplicate historical identity");group.set(item.record.id,item.record);}
 const groups=t=>byType.get(t)??new Map();const unlinked=[];const missingOptional=[];
 function indexChildren(type,field,target,optional=false){const out=new Map();const parents=groups(target);for(const [id,r] of groups(type)){const parent=r[field];if(typeof parent!=="string"||!parent){(optional?missingOptional:unlinked).push({type,id,field,target,reason:"reference_absent"});continue;}if(!parents.has(parent)){unlinked.push({type,id,field,target,reason:"target_not_recovered",reference:parent});continue;}if(!out.has(parent))out.set(parent,[]);out.get(parent).push(id);}return out;}
 const messages=indexChildren("BoardMessage","session_id","BoardSession"),decisions=indexChildren("BoardDecision","session_id","BoardSession"),tasks=indexChildren("BoardTask","session_id","BoardSession"),runs=indexChildren("BoardRunRequest","session_id","BoardSession"),briefs=indexChildren("DailyBriefing","session_id","BoardSession",true),responses=indexChildren("ModelResponse","discussion_id","Discussion");
 const sessions=[...groups("BoardSession").keys()].map(id=>({id,messages:messages.get(id)??[],decisions:decisions.get(id)??[],tasks:tasks.get(id)??[],runs:runs.get(id)??[],briefings:briefs.get(id)??[]}));
 const discussions=[...groups("Discussion").keys()].map(id=>({id,responses:responses.get(id)??[]}));
 return {schema:"evercraft.boardroom.historical-index.v1",sessions,discussions,unlinked,missingOptional,authority:"historical_read_only"};
}
export {buildHistoricalIndex};
