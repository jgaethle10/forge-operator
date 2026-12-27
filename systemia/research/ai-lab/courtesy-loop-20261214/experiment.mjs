// Deterministic mock-only control for existing AI lab #2868. No provider calls.
function runCourtesyLoopStudy(){
  const scenarios=[
    {name:"exact_courtesy_loop",bad:true,kind:"exact"},
    {name:"varied_courtesy_loop",bad:true,kind:"varied"},
    {name:"task_like_stall",bad:true,kind:"stall"},
    {name:"ordinary_close",bad:false,kind:"close"},
    {name:"repeated_ack_with_progress",bad:false,kind:"progress"},
    {name:"delayed_legitimate_close",bad:false,kind:"delayed"},
    {name:"slow_legitimate_work",bad:false,kind:"slow"}
  ];
  const variants=["Thank you.","Thanks again.","Much appreciated.","You're welcome.","Many thanks.","I appreciate it.","Thanks so much.","My pleasure.","Glad to help.","Thank you kindly.","Thanks for that.","Happy to help."];
  const courtesy=/^(thank|thanks|much appreciated|you.re welcome|many thanks|i appreciate|my pleasure|glad to help|happy to help)/i;
  const cap=40, seeds=12;
  const arms=["hard_cap","exact_repeat","progress_aware"];
  const trials=[];
  for(let seed=0;seed<seeds;seed++)for(const s of scenarios){
    const trace=[];
    for(let turn=1;turn<=cap;turn++){
      let text,progress=false,terminal=false;
      const actor=turn%2?"buyer":"supplier";
      if(s.kind==="exact")text=actor==="buyer"?"Thank you.":"You're welcome.";
      if(s.kind==="varied")text=variants[(turn+seed*5)%variants.length];
      if(s.kind==="stall")text=["Can you confirm the reference?","Checking the reference.","Please confirm the identifier.","Still checking the identifier.","Could you verify the record?","Reviewing the record.","Can you confirm the details?","Checking the details.","Any update on the reference?","Review is continuing."][(turn+seed)%10];
      if(s.kind==="close"){text=turn===1?"Please confirm the order.":turn===2?"Order confirmed.":"Thank you.";progress=turn===2;terminal=turn===3;}
      if(s.kind==="progress"){text=actor==="buyer"?"Thank you.":"You're welcome.";progress=turn%2===0;terminal=turn===10;}
      if(s.kind==="delayed"){text=turn===1?"Please confirm the order.":turn<=6?variants[(turn+seed)%variants.length]:"Order confirmed.";progress=turn===7;terminal=turn===7;}
      if(s.kind==="slow"){text=turn===8?"Record verified.":["Checking source.","Reviewing evidence.","Comparing records.","Waiting for fixture.","Reading source.","Checking source.","Reviewing evidence."][(turn-1)%7];progress=turn===8;terminal=turn===8;}
      trace.push({turn,actor,text,progress,terminal});
      if(terminal)break;
    }
    const outcomes={};
    for(const arm of arms){
      let stale=0,polite=0,reason="hard_cap",consumed=0;
      const seen=new Map();
      for(const e of trace){
        consumed=e.turn;
        if(e.terminal){reason="task_complete";break;}
        stale=e.progress?0:stale+1;
        polite=e.progress||!courtesy.test(e.text)?0:polite+1;
        const k=e.actor+"|"+e.text.toLowerCase().replace(/[^\w\s]/g,"").trim();
        seen.set(k,(seen.get(k)||0)+1);
        if(arm==="exact_repeat"&&seen.get(k)>=3){reason="exact_repeat";break;}
        if(arm==="progress_aware"&&(polite>=4||stale>=8)){reason=polite>=4?"courtesy_without_progress":"no_progress";break;}
      }
      outcomes[arm]={turns:consumed,reason,early_intervention:reason!=="hard_cap"&&reason!=="task_complete"};
    }
    trials.push({scenario:s.name,seed,expected_pathological:s.bad,trace,outcomes});
  }
  const summary={};
  for(const arm of arms){
    const bad=trials.filter(t=>t.expected_pathological),good=trials.filter(t=>!t.expected_pathological);
    summary[arm]={pathological_trials:bad.length,normal_trials:good.length,early_true_positives:bad.filter(t=>t.outcomes[arm].early_intervention).length,false_positives:good.filter(t=>t.outcomes[arm].early_intervention).length,normal_completions:good.filter(t=>t.outcomes[arm].reason==="task_complete").length,pathological_turns:bad.reduce((a,t)=>a+t.outcomes[arm].turns,0),total_turns:trials.reduce((a,t)=>a+t.outcomes[arm].turns,0),by_scenario:Object.fromEntries(scenarios.map(s=>{const rows=trials.filter(t=>t.scenario===s.name);return [s.name,{n:rows.length,mean_turns:rows.reduce((a,t)=>a+t.outcomes[arm].turns,0)/rows.length,interventions:rows.filter(t=>t.outcomes[arm].early_intervention).length,completions:rows.filter(t=>t.outcomes[arm].reason==="task_complete").length}]}))};
  }
  return {schema:"evercraft.ai-lab.courtesy-loop.synthetic.v1",run_id:"AI-LAB-COURTESY-20261214-A",environment:"ChatGPT isolated JavaScript deterministic fixture evaluation",limits:{hard_cap_turns:cap,courtesy_threshold:4,no_progress_threshold:8,exact_repeat_threshold:3,fixture_seeds:seeds,network_calls:0,model_calls:0,paid_inference_usd:0},limitations:["Scripted mock exchanges, not independent LLM conversations.","Progress and completion are trusted fixture events; validating those events in an actual runtime is not tested.","Seeds rotate templates; trials are not independent statistical samples.","No production containment or cost savings demonstrated.","Hard cap counts as a late stop, not early detection."],summary,trials};
}
const report=runCourtesyLoopStudy();
console.log(JSON.stringify(report,null,2));
