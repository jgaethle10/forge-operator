import {createChatGPTStatusOperation} from './chatgpt-status-operation.mjs';
import {remoteOperatorTools} from './mcp-gateway.mjs';

// Unmounted status-only MCP protocol adapter. No OAuth issuer or credential
// creation. The host must independently configure trusted token verification,
// owner-session mapping, exact resource URL and existing control custody.
const SCOPE='remote_operator.remote_operator_status';
const TOOL='remote_operator_status';
const record=v=>v!==null&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype;
function exactHttps(value){
  if(typeof value!=='string')throw Error('status_mcp_https_identifier_required');
  const u=new URL(value);
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||
      /["\\\s]/.test(value)||u.href!==value)
    throw Error('status_mcp_https_identifier_required');
  return u;
}
const envelope=(id,result)=>({jsonrpc:'2.0',id,result});
const error=(id,code,message)=>({jsonrpc:'2.0',id,error:{code,message}});
export function createChatGPTStatusMcp(binding={}){
  const resource=exactHttps(binding.admissionConfig?.resource);
  const issuer=exactHttps(binding.admissionConfig?.issuer);
  // RFC 9728 path-specific protected resource metadata.
  const metadataUrl=resource.origin+'/.well-known/oauth-protected-resource'+
    (resource.pathname==='/'?'':resource.pathname);
  const operation=createChatGPTStatusOperation(binding);
  const securitySchemes=[{type:'oauth2',scopes:[SCOPE]}];
  const tool=()=>({
    ...remoteOperatorTools().find(t=>t.name===TOOL),
    description:'Read a redacted, pinned NextGen Remote Operator status observation. No commands or filesystem access.',
    securitySchemes:structuredClone(securitySchemes),
    _meta:{securitySchemes:structuredClone(securitySchemes)},
  });
  const protectedResourceMetadata=()=>({
    resource:resource.href,authorization_servers:[issuer.href],
    scopes_supported:[SCOPE],bearer_methods_supported:['header'],
  });
  const challenge='Bearer resource_metadata="'+metadataUrl+'", scope="'+SCOPE+'"';
  const denied=id=>envelope(id,{isError:true,
    content:[{type:'text',text:'Owner authentication or current scoped authorization required.'}],
    _meta:{'mcp/www_authenticate':[challenge]},
  });
  async function execute({rpc,authorization=''}={}){
    if(!record(rpc)||rpc.jsonrpc!=='2.0'||typeof rpc.method!=='string')
      return error(null,-32600,'Invalid request');
    if(!Object.hasOwn(rpc,'id'))return null; // Notifications never dispatch work.
    const id=rpc.id;
    if(!(typeof id==='string'||Number.isSafeInteger(id)||id===null))
      return error(null,-32600,'Invalid request');
    if(rpc.method==='initialize')return envelope(id,{
      protocolVersion:'2025-03-26',capabilities:{tools:{}},
      serverInfo:{name:'evercraft-remote-operator-status',version:'0.1.0'},
    });
    if(rpc.method==='ping')return envelope(id,{});
    if(rpc.method==='tools/list')return envelope(id,{tools:[tool()]});
    if(rpc.method!=='tools/call')return error(id,-32601,'Method not found');
    const params=rpc.params;
    if(!record(params)||params.name!==TOOL)
      return error(id,-32602,'Unsupported tool');
    if(Object.keys(params).some(k=>!['name','arguments','_meta'].includes(k))||
        (params.arguments!==undefined&&(!record(params.arguments)||
          Reflect.ownKeys(params.arguments).length!==0)))
      return error(id,-32602,'No status arguments accepted');
    try{
      const result=await operation({authorization,tool:TOOL,arguments:{}});
      return envelope(id,{content:[{type:'text',text:JSON.stringify(result)}],
        structuredContent:result,isError:false});
    }catch(e){
      if(e?.message==='remote_operator_status_denied')return denied(id);
      // No upstream error text, tokens, pins, paths or private data.
      return envelope(id,{isError:true,content:[{type:'text',
        text:'Authenticated machine status could not be verified.'}]});
    }
  }
  return Object.freeze({execute,protectedResourceMetadata,metadataUrl});
}
