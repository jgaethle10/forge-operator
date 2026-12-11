function assessDecisionReadiness(report){
 const text=x=>typeof x==="string"&&x.trim().length>0;
 const list=x=>Array.isArray(x)&&x.length>0&&x.every(text);
 const missing=[];const checks={};
 const check=(name,ok)=>{checks[name]=Boolean(ok);if(!ok)missing.push(name)};
 check("executive_summary",text(report?.executive_summary));
 check("recommended_action",text(report?.recommended_action?.title)&&text(report?.recommended_action?.summary));
 const options=report?.scenario_comparison;
 check("distinct_alternatives",Array.isArray(options)&&options.length>=2&&options.every(x=>text(x?.option_label)&&text(x?.summary))&&new Set(options.map(x=>x.option_label.trim().toLowerCase())).size===options.length);
 check("scenario_tradeoffs",Array.isArray(options)&&options.length>=2&&options.every(x=>["estimated_cost","risk_level","implementation_speed","operational_impact","long_term_scalability"].every(k=>text(x?.[k]))));
 for(const k of ["financial_impact","operational_impact","team_impact"])check(k,text(report?.[k]));
 for(const k of ["facts","assumptions","predictions","risk_assessment","missing_information","suggested_next_steps"])check(k,list(report?.[k]));
 return {schema:"evercraft.boardroom.decision-lab-readiness.v1",checks,missing,status:missing.length?"needs_review":"structurally_ready_for_human_review",historicalClaimsVerified:false,confidenceCalibrated:false,executionAuthority:false,approvalAuthority:false,notes:["Completeness only; facts, forecasts and costs require independent validation.","Historical confidence scores are not calibrated probabilities."]};
}
export {assessDecisionReadiness};
