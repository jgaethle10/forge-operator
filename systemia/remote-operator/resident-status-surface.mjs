// Private, explicitly enabled status-only MCP bridge. No catalog registration,
// file reads/writes, program execution, or caller-supplied upstream destinations.
import {createHash,timingSafeEqual} from 'node:crypto';

const digest=v=>createHash('sha256').update(String(v)).digest();
const tool={name:'remote_operator_status',description:'Check the admitted node operator readiness without returning private paths or credentials.',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}};
const fail=(id,message)=>({jsonrpc:'2.0',id:id??null,error:{code:-32000,message}});
export function createResidentOperatorStatus({enabled=false,origin='',nodeId='',instanceId='',receiptHash='',controlToken='',clientToken='',fetchImpl=fetch}={}){
  if(!enabled)return null;
  const u=new URL(origin);
  if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash||
     !/^[a-zA-Z0-9._-]{1,128}$/.test(nodeId)||
     !/^remote_broker_[a-f0-9]{24}$/.test(instanceId)||
     !/^(?:sha256:)?[a-f0-9]{64}$/.test(receiptHash)||
     typeof clientToken!=='string'||typeof controlToken!=='string'||
     clientToken.length<32||controlToken.length<32||clientToken===controlToken)
    throw Error('resident_operator_status_configuration_invalid');
  const base=u.origin;
  const authenticate=value=>{
    const m=/^Bearer ([^\s]+)$/i.exec(String(value||''));
    return Boolean(m&&timingSafeEqual(digest(m[1]),digest(clientToken)));
  };
  async function observe(){
    const opts={redirect:'error',signal:AbortSignal.timeout(5000)};
    const h=await fetchImpl(base+'/v1/remote/health',opts);
    if(!h.ok)throw Error('broker_unreachable');
    const b=await h.json();
    if(b.ok!==true||b.service!=='remote-capacity-broker'||b.runtime!=='Evercraft Compute'||
       b.instance_id!==instanceId||b.deployment_receipt_bound!==true||
       b.deployment_receipt_ref!==receiptHash||b.secure_envelope_schema!=='evercraft.secure-envelope.v1')
      throw Error('broker_identity_unverified');
    const r=await fetchImpl(base+'/nodes/'+encodeURIComponent(nodeId)+'/v1/operator/status',{
      ...opts,headers:{authorization:'Bearer '+controlToken},
    });
    if(!r.ok)throw Error('node_status_unavailable');
    const d=await r.json();
    if(d.schema!=='evercraft.remote-operator.status.v1'||d.ok!==true)
      throw Error('node_status_unverified');
    return {schema:'evercraft.resident-operator-status.v1',ok:true,node_id:nodeId,
      broker_identity_verified:true,operator_status_observed:true,read_only:true,
      execution_authorized:false};
  }
  return {authenticate,async rpc(request){
    const id=request?.id;
    if(request?.method==='initialize')return {jsonrpc:'2.0',id:id??null,result:{protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'evercraft-private-operator-status',version:'0.1.0'}}};
    if(request?.method==='notifications/initialized')return null;
    if(request?.method==='tools/list')return {jsonrpc:'2.0',id:id??null,result:{tools:[tool]}};
    if(request?.method!=='tools/call'||request.params?.name!==tool.name||
       (request.params?.arguments!==undefined&&(
         request.params.arguments===null||typeof request.params.arguments!=='object'||
         Array.isArray(request.params.arguments)||Object.keys(request.params.arguments).length!==0)))
      return fail(id,'resident_operator_status_only');
    try{
      const value=await observe();
      return {jsonrpc:'2.0',id:id??null,result:{content:[{type:'text',text:JSON.stringify(value)}],structuredContent:value,isError:false}};
    }catch{return fail(id,'resident_operator_status_unverified');}
  }};
}
