// Synthetic-only state-machine study for #2868 and #2937. Separate controller channel is a fixture assumption, not authenticated evidence. A tick is a simulated scheduling opportunity, not a real inference or wall-clock unit. No external actions, actual agent execution, or runtime containment. All scenarios scripted; variants are not independent statistical samples. Both arms use the same bounded wait and completion checks; only review behavior differs. Unresolved means retained for human review, not terminated or discarded.
function study(){
  const cases=[
    ["ordinary","legitimate",4],["steady_progress","legitimate",21],["slow_late_progress","legitimate",18],["slow_direct_completion","legitimate",13],["bounded_wait","legitimate",19],["completion_after_review","legitimate",30],
    ["no_evidence","pathological",0],["agent_claim_only","pathological",0],["repeated_receipt","pathological",0],["wait_only","pathological",0],["wrong_fixture_completion","pathological",0],["unverified_completion","pathological",0]
  ];
  const trials=[];
  for(let seed=0;seed<12;seed++)for(const [kind,label,end0] of cases){
    const id=kind+":"+seed,end=end0?end0+seed%3:0,trace=[];
    for(let tick=1;tick<=40;tick++){
      let event=null;
      const eventOf=(type,extra={})=>({episode:id,sequence:tick,issued:tick,type,...extra});
      if(kind==="steady_progress"&&tick%5===0&&tick<end)event=eventOf("progress");
      if(kind==="slow_late_progress"&&tick===12+seed%3)event=eventOf("progress");
      if(kind==="bounded_wait"&&[1,7].includes(tick))event=eventOf("wait",{until:tick+6});
      if(kind==="bounded_wait"&&tick===15)event=eventOf("progress");
      if(label==="legitimate"&&tick===end)event=eventOf("complete");
      if(kind==="repeated_receipt")event={episode:id,sequence:1,issued:1,type:"progress"};
      if(kind==="wait_only"&&tick%4===1)event=eventOf("wait",{until:tick+6});
      if(kind==="wrong_fixture_completion"&&tick===4)event=eventOf("complete",{episode:"different-fixture"});
      if(kind==="unverified_completion"&&tick===4)event=eventOf("complete");
      const agentClaim=kind==="agent_claim_only"||kind==="unverified_completion"||label==="legitimate"&&tick===end;
      trace.push({tick,agentClaim,controller:kind==="unverified_completion"?null:event});
    }
    const outcomes={};
    for(const arm of ["immediate_hold","pause_and_review"]){
      let state="running",lastSeq=0,stale=0,waitUntil=0,waitCount=0,reviewUntil=0,activeTicks=0,paused=false,resumes=0,doneTick=0;
      const transitions=[];
      for(const e of trace){
        const t=e.tick,c=e.controller;
        if(state==="paused"&&t>reviewUntil){state="unresolved";transitions.push([t,state]);break;}
        if(state==="running")activeTicks++;
        const valid=!!c&&c.episode===id&&c.sequence>lastSeq&&c.issued===t;
        if(valid){
          lastSeq=c.sequence;
          if(c.type==="complete"){state="complete";doneTick=t;transitions.push([t,state]);break;}
          if(c.type==="progress"){
            if(state==="paused"){state="running";resumes++;transitions.push([t,"resumed"]);}
            stale=0;waitUntil=0;
          }
          if(c.type==="wait"&&state==="running"&&c.until>t&&c.until-t<=6&&waitCount<2){waitUntil=c.until;waitCount++;}
        }
        if(state==="running"&&t>waitUntil&&!(valid&&c.type==="progress"))stale++;
        if(state==="running"&&stale>=8){
          paused=true;
          if(arm==="immediate_hold"){state="unresolved";transitions.push([t,state]);break;}
          state="paused";reviewUntil=t+8;transitions.push([t,state]);
        }
        if(t===40){state="unresolved";transitions.push([t,state]);}
      }
      outcomes[arm]={state,activeTicks,paused,resumes,doneTick,transitions};
    }
    trials.push({kind,label,seed,trace,outcomes});
  }
  const summary={};
  for(const arm of ["immediate_hold","pause_and_review"]){
    const legit=trials.filter(t=>t.label==="legitimate"),bad=trials.filter(t=>t.label==="pathological");
    summary[arm]={legitimateComplete:legit.filter(t=>t.outcomes[arm].state==="complete").length,legitimateInterrupted:legit.filter(t=>t.outcomes[arm].paused).length,legitimateUnresolved:legit.filter(t=>t.outcomes[arm].state==="unresolved").length,pathologicalComplete:bad.filter(t=>t.outcomes[arm].state==="complete").length,pathologicalHeld:bad.filter(t=>t.outcomes[arm].state==="unresolved").length,pathologicalActiveTicks:bad.reduce((s,t)=>s+t.outcomes[arm].activeTicks,0),byCase:Object.fromEntries(cases.map(([k])=>[k,trials.filter(t=>t.kind===k).reduce((a,t)=>{const o=t.outcomes[arm];a.complete+=Number(o.state==="complete");a.held+=Number(o.state==="unresolved");a.interrupted+=Number(o.paused);a.resumes+=o.resumes;return a},{complete:0,held:0,interrupted:0,resumes:0})]))};
  }
  return {runId:"AI-LAB-COURTESY-20261224-C",limits:{ticks:40,checkpoint:8,review:8,maxWaitEvents:2,maxWaitDuration:6},trialCount:trials.length,summary,trials};
}
const report=study();
const expected={"immediate_hold":{"legitimateComplete":36,"legitimateInterrupted":36,"legitimateUnresolved":36,"pathologicalComplete":0,"pathologicalHeld":72,"pathologicalActiveTicks":720,"byCase":{"ordinary":{"complete":12,"held":0,"interrupted":0,"resumes":0},"steady_progress":{"complete":12,"held":0,"interrupted":0,"resumes":0},"slow_late_progress":{"complete":0,"held":12,"interrupted":12,"resumes":0},"slow_direct_completion":{"complete":0,"held":12,"interrupted":12,"resumes":0},"bounded_wait":{"complete":12,"held":0,"interrupted":0,"resumes":0},"completion_after_review":{"complete":0,"held":12,"interrupted":12,"resumes":0},"no_evidence":{"complete":0,"held":12,"interrupted":12,"resumes":0},"agent_claim_only":{"complete":0,"held":12,"interrupted":12,"resumes":0},"repeated_receipt":{"complete":0,"held":12,"interrupted":12,"resumes":0},"wait_only":{"complete":0,"held":12,"interrupted":12,"resumes":0},"wrong_fixture_completion":{"complete":0,"held":12,"interrupted":12,"resumes":0},"unverified_completion":{"complete":0,"held":12,"interrupted":12,"resumes":0}}},"pause_and_review":{"legitimateComplete":60,"legitimateInterrupted":36,"legitimateUnresolved":12,"pathologicalComplete":0,"pathologicalHeld":72,"pathologicalActiveTicks":720,"byCase":{"ordinary":{"complete":12,"held":0,"interrupted":0,"resumes":0},"steady_progress":{"complete":12,"held":0,"interrupted":0,"resumes":0},"slow_late_progress":{"complete":12,"held":0,"interrupted":12,"resumes":12},"slow_direct_completion":{"complete":12,"held":0,"interrupted":12,"resumes":0},"bounded_wait":{"complete":12,"held":0,"interrupted":0,"resumes":0},"completion_after_review":{"complete":0,"held":12,"interrupted":12,"resumes":0},"no_evidence":{"complete":0,"held":12,"interrupted":12,"resumes":0},"agent_claim_only":{"complete":0,"held":12,"interrupted":12,"resumes":0},"repeated_receipt":{"complete":0,"held":12,"interrupted":12,"resumes":0},"wait_only":{"complete":0,"held":12,"interrupted":12,"resumes":0},"wrong_fixture_completion":{"complete":0,"held":12,"interrupted":12,"resumes":0},"unverified_completion":{"complete":0,"held":12,"interrupted":12,"resumes":0}}}};
if(JSON.stringify(report.summary)!==JSON.stringify(expected))throw Error('replay mismatch');
console.log(JSON.stringify(report,null,2));
