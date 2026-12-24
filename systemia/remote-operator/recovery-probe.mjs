import { fileURLToPath } from 'node:url';
import path from 'node:path';

const NODE='evercraft-node002-nextgen';
const HASH=/^sha256:[a-f0-9]{64}$/;
const BROKER=/^remote_broker_[a-f0-9]{24}$/;
const PROGRAMS=new Set(['git','npm','systemctl','journalctl']);

// The expected identity is supplied independently from the private owner/Yard
// record. It is never learned by trusting the same server being checked.
export async function probeRemoteRecovery({
  endpoint='',token='',expectedIdentity='',fetchImpl=fetch,now=Date.now,
}={}){
  const out={
    schema:'evercraft.fabric.remote-recovery-probe.v1',
    configured:Boolean(endpoint&&token),reachable:false,
    mutation_performed:false,maintenance_mutation_performed:false,
    broker_pin_matches:false,device_pin_matches:false,
    operator_contract_verified:false,
    physical_device_independently_attested_by_probe:false,
    authenticated_status_observed:false,
    state:'repository_remote_operator_secrets_unavailable',
  };
  const hold=state=>({...out,state});
  if(!out.configured)return hold(out.state);
  let target,identity;
  try{
    target=new URL(endpoint);
    identity=typeof expectedIdentity==='string'?JSON.parse(expectedIdentity):expectedIdentity;
  }catch{return hold('independent_identity_or_endpoint_unavailable');}
  if(target.protocol!=='https:'||target.username||target.password||target.search||target.hash||
      target.pathname.replace(/\/$/,'')!=='/nodes/'+NODE)
    return hold('exact_https_nextgen_endpoint_required');
  if(!identity||identity.node_id!==NODE||!HASH.test(identity.device_fingerprint||'')||
      !BROKER.test(identity.broker_instance_id||'')||!HASH.test(identity.deployment_receipt_ref||''))
    return hold('independent_identity_pin_required');
  const base=target.origin+'/nodes/'+NODE;
  async function get(url,auth=false){
    const response=await fetchImpl(url,{
      method:'GET',redirect:'error',cache:'no-store',
      signal:AbortSignal.timeout(15000),
      headers:{accept:'application/json',...(auth?{authorization:'Bearer '+token}:{})},
    });
    if(!response.ok)return {status:response.status,body:null};
    const text=await response.text();
    if(Buffer.byteLength(text)>262144)throw Error('response_size');
    return {status:response.status,body:JSON.parse(text)};
  }
  function brokerMatches(b){
    return b?.ok===true&&b.schema==='evercraft.remote-capacity.broker-health.v1'&&
      b.service==='remote-capacity-broker'&&b.runtime==='Evercraft Compute'&&
      b.instance_id===identity.broker_instance_id&&b.deployment_receipt_bound===true&&
      b.deployment_receipt_ref===identity.deployment_receipt_ref&&
      b.secure_envelope_schema==='evercraft.secure-envelope.v1';
  }
  function deviceMatches(c){
    const age=now()-Date.parse(c?.remote_last_seen_at||'');
    return c?.protocol==='evercraft.capacity.v1'&&c.runtime==='Evercraft Compute'&&
      c.node_id===NODE&&c.device_fingerprint===identity.device_fingerprint&&
      c.remote_transport==='evercraft.outbound-capacity.v1'&&
      c.public_ingress===false&&Number.isFinite(age)&&age>=-5000&&age<=30000;
  }
  try{
    // No bearer is sent until both independently pinned identities match.
    const h=await get(target.origin+'/v1/remote/health');
    if(!brokerMatches(h.body))return hold('broker_health_or_identity_mismatch');
    out.broker_pin_matches=true;
    const c=await get(base+'/v1/capacity');
    if(!deviceMatches(c.body))return hold('device_identity_or_freshness_mismatch');
    out.device_pin_matches=true;
    const status=await get(base+'/v1/operator/status',true);
    out.http_status=status.status;
    if(status.status!==200||!status.body)return hold('remote_operator_status_failed');
    out.reachable=true;
    out.authenticated_status_observed=true;
    const b=status.body;
    if(b.ok!==true||b.schema!=='evercraft.remote-operator.status.v1'||
        !/^remote_operator_[a-f0-9]{20}$/.test(b.instance_id||'')||
        !Array.isArray(b.roots)||!b.roots.includes('home')||
        b.filesystem?.sensitive_path_read_block!==true||
        b.receipt_semantics!=='hashes_and_metadata_only'||
        b.execution?.mode!=='bounded-program'||b.execution?.interactive_tty!==false||
        b.execution?.root_privilege!==false||b.execution?.ambient_secret_environment_forwarded!==false||
        !Array.isArray(b.execution?.programs)||!b.execution.programs.includes('git')||
        !b.execution.programs.every(x=>PROGRAMS.has(x))||
        b.network_observation?.schema!=='evercraft.node-network-observation.v1'||
        b.network_observation?.authority?.read_only!==true)
      return hold('remote_operator_contract_invalid');
    out.operator_contract_verified=true;
    // Recheck pin continuity after the authenticated status request.
    const h2=await get(target.origin+'/v1/remote/health');
    const c2=await get(base+'/v1/capacity');
    if(!brokerMatches(h2.body)||!deviceMatches(c2.body))
      return {...out,broker_pin_matches:brokerMatches(h2.body),
        device_pin_matches:deviceMatches(c2.body),state:'identity_continuity_lost'};
    // Matching broker-reported identity is not an independent device signature,
    // proof of the private connector, or authorization to execute a command.
    return {...out,state:'authenticated_status_matches_pinned_identity'};
  }catch{return hold('remote_operator_probe_error');}
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const result=await probeRemoteRecovery({
    endpoint:process.env.CAPACITY_ENDPOINT,token:process.env.CONTROL_TOKEN,
    expectedIdentity:process.env.EXPECTED_IDENTITY,
  });
  console.log(JSON.stringify(result,null,2));
  if(result.state!=='authenticated_status_matches_pinned_identity')process.exitCode=1;
}
