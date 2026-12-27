// Circular Recovery: Chiquita Canyon case-study teaching baseline; no site-specific parameters.
// Official context checked 2026-12-27:
// https://www.gov.ca.gov/2026/12/24/governor-newsom-proclaims-state-of-emergency-for-chiquita-canyon-landfill-in-los-angeles-county/
// https://www.epa.gov/ca/chiquita-canyon-landfill
// https://www.epa.gov/land-research/elevated-temperature-landfill
// https://calepa.ca.gov/chiquita-canyon-response/
// These references describe the case, not the numerical inputs.
// d(theta)/d(tau) = source - loss*theta; theta is dimensionless excess temperature.
// All coefficients are arbitrary synthetic controls, never a physical design or operating setting.
// No gas, pressure, chemical kinetics, spatial propagation, moisture, settlement or leachate physics.
// No intervention recommendations, site forecasting, energy yield or treatment claims.
// Run: node systemia/circular-recovery/etlf-heat-budget.proof.mjs
function experiment(){
  // Non-dimensional, inert, constant-coefficient pedagogical heat budget.
  function integrate(source,loss,steps){
    if(!Number.isFinite(source)||source<0||source>1||!Number.isFinite(loss)||loss<=0||loss>1||!Number.isInteger(steps)||steps<4||steps>10000)throw Error("invalid_synthetic_parameters");
    const dt=4/steps;
    let theta=1, input=0, output=0;
    const series=[theta];
    for(let i=0;i<steps;i++){
      const gain=source*dt, outgoing=loss*theta*dt;
      theta+=gain-outgoing;input+=gain;output+=outgoing;
      if(!Number.isFinite(theta)||theta<0)throw Error("invalid_state");
      if((i+1)%(steps/4)===0)series.push(theta);
    }
    const analytic=source/loss+(1-source/loss)*Math.exp(-4*loss);
    return {source,loss,steps,series,final:theta,analytic,absolute_error:Math.abs(theta-analytic),budget_residual:theta-1-input+output};
  }
  const scenarios=[];
  let checks=0;
  const check=(condition,name)=>{if(!condition)throw Error(name);checks++;};
  for(const source of [0,0.3,0.6])for(const loss of [0.2,0.5,0.8]){
    const coarse=integrate(source,loss,800),fine=integrate(source,loss,1600);
    check(Math.abs(coarse.budget_residual)<1e-10&&Math.abs(fine.budget_residual)<1e-10,"budget_closure");
    check(fine.absolute_error<=coarse.absolute_error+1e-12,"refinement");
    check(fine.absolute_error<0.001,"analytic_agreement");
    check(fine.series.length===5&&fine.series.every(Number.isFinite),"sample_integrity");
    if(source===0)check(fine.final<1,"no_generation_decay");
    scenarios.push({source,loss,series:fine.series,final:fine.final,analytic:fine.analytic,absolute_error:fine.absolute_error,budget_residual:fine.budget_residual});
  }
  check(scenarios.find(r=>r.source===0.6&&r.loss===0.2).final>1,"persistent_source_can_increase_excess");
  check(scenarios.find(r=>r.source===0.6&&r.loss===0.8).final<1,"higher_loss_case_decreases_excess");
  for(const bad of [[-1,.2,800],[.6,0,800],[.6,.2,0],[NaN,.2,800]]){
    let rejected=false;try{integrate(...bad);}catch{rejected=true;}check(rejected,"bad_input");
  }
  return {schema:"evercraft.circular-recovery.etlf-heat-budget.v1",evidence_class:"synthetic_modeled",unique_cases:scenarios.length,numerical_runs:2*scenarios.length,checks,scenarios,max_analytic_error:Math.max(...scenarios.map(s=>s.absolute_error)),max_budget_residual:Math.max(...scenarios.map(s=>Math.abs(s.budget_residual))),site_calibrated:false,operational_advice:false,physical_execution_authorized:false,mission_admitted:false};
}
console.log(JSON.stringify(experiment(),null,2));
