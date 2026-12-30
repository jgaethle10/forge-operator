function planCouncil({topic,requested=[],classification="private"},registry){
 const domains={executive:["openai","anthropic","xai"],research:["anthropic","google","xai"],engineering:["openai","anthropic","xai"],publishing:["anthropic","xai","harbor"],commercial:["openai","anthropic","xai","harbor"],safety:["openai","anthropic","xai"]};
 if(!Object.hasOwn(domains,topic)||!["public","private"].includes(classification)||!Array.isArray(requested)||requested.length>20||requested.some(x=>typeof x!=="string"||!/^[a-z][a-z0-9_-]{0,63}$/.test(x)))throw Error("Invalid council request");
 if(!Array.isArray(registry)||new Set(registry.map(x=>x.id)).size!==registry.length)throw Error("Ambiguous participant registry");
 const ids=[...new Set([...domains[topic],...requested])];const admitted=[],held=[];
 for(const id of ids){const p=registry.find(x=>x.id===id);let reason;
 if(!p)reason="not_registered";
 else if(p.kind!=="model"&&p.kind!=="specialist")reason="invalid_kind";
 else if(p.kind==="model"&&(!p.vendor||!p.model))reason="missing_model_identity";
 else if(p.kind==="specialist"&&(!p.transport||!p.identity))reason="missing_specialist_identity";
 else if(p.authority!=="advisory_only"||p.readiness!=="verified")reason="authority_or_readiness_unverified";
 else if(!Array.isArray(p.allowedClassifications)||!p.allowedClassifications.includes(classification))reason="data_scope_denied";
 if(reason)held.push({id,reason});else admitted.push({id,kind:p.kind,...(p.kind==="model"?{vendor:p.vendor,model:p.model}:{identity:p.identity,transport:p.transport})});
 }
 const vendors=[...new Set(admitted.filter(x=>x.kind==="model").map(x=>x.vendor))];
 return {topic,classification,admitted,held,distinctVendors:vendors,quorumPossible:vendors.length>=3,executionAuthority:false,publicationAuthority:false};
}

function selectCouncilProviders(plan,providers){
 if(!plan.quorumPossible)throw Error("Three distinct eligible vendors required");
 const chosen=[];const vendors=new Set();
 for(const p of plan.admitted.filter(x=>x.kind==="model")){
 if(vendors.has(p.vendor))continue;
 const adapter=providers.find(x=>x.id===p.vendor&&x.model===p.model);
 if(!adapter||typeof adapter.respond!=="function")throw Error("Eligible adapter unavailable or identity mismatch");
 chosen.push(adapter);vendors.add(p.vendor);
 }
 if(chosen.length<3||chosen.length>4)throw Error("Existing engine requires three or four distinct vendors");
 return chosen;
}

function reviewCouncilEvidence(plan,result,specialistReceipts=[],verifySpecialistReceipt=()=>false){
 const validVendors=new Set();const held=[];const modelSeats=plan.admitted.filter(x=>x.kind==="model");
 for(const r of result?.independent??[]){if(typeof r.text==="string"&&r.text.trim()&&!r.error&&modelSeats.some(p=>p.vendor===r.provider&&p.model===r.model))validVendors.add(r.provider)}
 const critiques=new Set((result?.critiques??[]).filter(r=>typeof r.text==="string"&&r.text.trim()&&!r.error&&validVendors.has(r.provider)&&modelSeats.some(p=>p.vendor===r.provider&&p.model===r.model)).map(r=>r.provider));
 const chair=result?.synthesis;const synthesis=typeof chair?.text==="string"&&chair.text.trim()&&!chair.error&&modelSeats.some(p=>p.vendor===chair.provider&&p.model===chair.model);
 const acceptedSpecialists=[];for(const r of specialistReceipts){const p=plan.admitted.find(p=>p.kind==="specialist"&&p.id===r.participantId);if(p&&r.roundId===result?.id&&r.identity===p.identity&&typeof r.text==="string"&&r.text.trim()&&verifySpecialistReceipt(r,p)===true)acceptedSpecialists.push(r.participantId);else held.push({id:r.participantId,reason:"specialist_receipt_unverified"})}
 return {status:validVendors.size>=3&&critiques.size>=3&&synthesis?"pending_founder_approval":"held_insufficient_evidence",independentVendors:[...validVendors],critiqueVendors:[...critiques],specialists:[...new Set(acceptedSpecialists)],held,executionAuthority:false,publicationAuthority:false};
}
export {planCouncil,selectCouncilProviders,reviewCouncilEvidence};
