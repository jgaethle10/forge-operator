// Private, explicit opt-in HTTP adapter. Mount only behind owned HTTPS ingress.
// No cross-origin access, credential cookies, token minting, or automatic enrollment.
const MAX_BODY=8192;
const PUBLIC_ERRORS=new Set(['operation_invalid','unexpected_field','unexpected_request_field','field_invalid','request_invalid',
 'category_seat_taken','already_a_member','application_already_pending','invitation_already_pending',
 'profession_policy_invalid','circle_kind_invalid','match_limit_invalid','roster_visibility_required',
 'contribution_duplicate','contribution_already_resolved','invitation_already_resolved','introduction_already_resolved']);
function respond(res,status,body){
 res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'});
 res.end(JSON.stringify(body));
}
async function readBody(req){
 const declared=req.headers['content-length'];
 if(declared!==undefined&&(!/^\d+$/.test(declared)||Number(declared)>MAX_BODY))throw Error('body_limit');
 let size=0;const chunks=[];
 for await(const chunk of req){
  const bytes=Buffer.from(chunk);size+=bytes.length;
  if(size>MAX_BODY)throw Error('body_limit');
  chunks.push(bytes);
 }
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw Error('request_invalid');}
}
export function createCirclesMemberHandler({service,origin}={}){
 if(!service||typeof service.execute!=='function')throw Error('member_service_required');
 const url=new URL(origin);
 if(url.protocol!=='https:'||url.origin!==origin)throw Error('https_origin_required');
 return async function handle(req,res){
  if(req.url!=='/api/circles/member')return respond(res,404,{ok:false,error:'not_found'});
  if(req.method!=='POST')return respond(res,405,{ok:false,error:'method_not_allowed'});
  if(req.headers.origin!==origin)return respond(res,403,{ok:false,error:'origin_denied'});
  if(req.headers['content-type']?.split(';')[0].trim().toLowerCase()!=='application/json')return respond(res,415,{ok:false,error:'json_required'});
  const auth=req.headers.authorization;
  const token=typeof auth==='string'&&auth.length<=8200?auth.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1]:null;
  if(!token)return respond(res,401,{ok:false,error:'authentication_required'});
  try{
   const request=await readBody(req);
   const result=service.execute(token,request);
   return respond(res,200,{ok:true,result});
  }catch(e){
   const code=e instanceof Error?e.message:'';
   if(code==='body_limit')return respond(res,413,{ok:false,error:'body_limit'});
   if(/^session_|^verified_session_required|^identity_authorization_required|^principal_invalid/.test(code))return respond(res,403,{ok:false,error:'access_denied'});
   if(PUBLIC_ERRORS.has(code))return respond(res,400,{ok:false,error:code});
   // Do not disclose private circle existence, filesystem paths or backend exceptions.
   if(/_not_found$|_not_yours$|_required$/.test(code)&&!/^journal_|^private_directory/.test(code))return respond(res,403,{ok:false,error:'access_denied'});
   return respond(res,503,{ok:false,error:'member_service_unavailable'});
  }
 };
}
