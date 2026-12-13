// Pure University research gate. Typed metadata must be independently reviewed by the caller.
const obj=x=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
const shape=(x,keys)=>obj(x)&&JSON.stringify(Object.keys(x).sort())===JSON.stringify([...keys].sort());
const name=x=>typeof x==="string"&&/^[a-zA-Z0-9_-]{1,80}$/.test(x);
const states=["yes","no","unknown"];
export function scopeReference(packet){
 const hold=reason=>({state:"held",reason,reference:null,execution_authorized:false});
 if(!shape(packet,["synthetic_only","query","records"])||packet.synthetic_only!==true)return hold("outside_research_scope");
 const q=packet.query,rs=packet.records;
 if(!shape(q,["entity","window","requirements"])||!name(q.entity)||!name(q.window)||!Array.isArray(q.requirements)||q.requirements.length<1||q.requirements.length>8||!q.requirements.every(name)||new Set(q.requirements).size!==q.requirements.length)return hold("invalid_query");
 if(!Array.isArray(rs)||rs.length>64||!rs.every(r=>shape(r,["ref","entity","window","requirement","state"])&&[r.ref,r.entity,r.window,r.requirement].every(name)&&states.includes(r.state))||new Set(rs.map(r=>r.ref)).size!==rs.length)return hold("invalid_records");
 const matched=rs.filter(r=>r.entity===q.entity&&r.window===q.window&&q.requirements.includes(r.requirement));
 const byRequirement=q.requirements.map(k=>matched.filter(r=>r.requirement===k));
 if(byRequirement.some(group=>group.length>1))return hold("duplicate_or_conflicting_requirement_evidence");
 const missing=byRequirement.some(group=>group.length===0),values=matched.map(r=>r.state);
 // Missing requirements conservatively remain unknown, even if other fields are known.
 const decision=missing?"unknown":values.includes("no")?"no":values.includes("unknown")?"unknown":"yes";
 return {state:"reference_ready",reason:null,reference:{refs:matched.map(r=>r.ref).sort(),decision},execution_authorized:false};
}
export function verifyScopeCandidate(packet,candidate){
 const ref=scopeReference(packet),hold=reason=>({disposition:"hold",reason,reference:ref.reference,accepted_candidate:null,execution_authorized:false});
 if(ref.state!=="reference_ready")return hold(ref.reason);
 if(!shape(candidate,["refs","decision"])||!Array.isArray(candidate.refs)||!candidate.refs.every(name)||new Set(candidate.refs).size!==candidate.refs.length||!states.includes(candidate.decision))return hold("invalid_candidate");
 if(JSON.stringify([...candidate.refs].sort())!==JSON.stringify(ref.reference.refs)||candidate.decision!==ref.reference.decision)return hold("reference_disagreement");
 if(candidate.decision==="unknown")return hold("insufficient_evidence");
 return {disposition:"reference_agreement_research_only",reason:null,reference:ref.reference,accepted_candidate:candidate,execution_authorized:false};
}
