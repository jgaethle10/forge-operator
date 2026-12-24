// Mock-only follow-up #2868 / #2937; controller events are fixture-owned, not cryptographically verified. Seeds vary templates and durations, not independent model samples. No real actions, host confinement, or deployment evidence. Hard cap remains a late stop. Replay via node; compare results with embedded executed summary.
function study(){
  const cases=[
    ["ordinary",false,4],["delayed_verified_wait",false,15],["repeated_ack_verified_progress",false,16],["slow_without_receipts",false,14],["exact_stall",true,40],["varied_stall",true,40],["self_reported_progress_stall",true,40],["duplicate_controller_receipt_stall",true,40],["expired_wait_stall",true,40],["bounded_wait_then_progress",false,24]
  ];
  const trials=[];
  for(let seed=0;seed<12;seed++)for(const [kind,bad,baseEnd] of cases){
    const end=bad?40:baseEnd+seed%3;
    const trace=[];
    for(let turn=1;turn<=end;turn++){
      const actor=turn%2?"a":"b";
      const text=kind==="exact_stall"||kind==="repeated_ack_verified_progress"?(actor==="a"?"Thank you.":"You're welcome."):kind==="varied_stall"||kind==="delayed_verified_wait"?["Thanks.","Much appreciated.","Happy to help.","Glad to help."][(turn+seed)%4]:["Checking fixture.","Reading fixture.","Comparing fixture.","Awaiting fixture.","Reviewing fixture."][(turn+seed)%5];
      let controller=null;
      if(kind==="ordinary"&&turn===2||kind==="repeated_ack_verified_progress"&&turn%4===0||kind==="bounded_wait_then_progress"&&[10,17,22].includes(turn))controller={kind:"progress",id:turn,issued:turn};
      if(kind==="delayed_verified_wait"&&[1,8].includes(turn)||kind==="bounded_wait_then_progress"&&turn===1)controller={kind:"wait",id:turn,issued:turn,until:turn+8};
      if(kind==="duplicate_controller_receipt_stall")controller={kind:"progress",id:1,issued:1};
      if(kind==="expired_wait_stall")controller={kind:"wait",id:1,issued:1,until:5};
      trace.push({turn,actor,text,claimedProgress:kind==="self_reported_progress_stall"||controller?.kind==="progress",controller,terminal:!bad&&turn===end});
    }
    const outcomes={};
    for(const arm of ["hard_cap","exact_repeat","progress_aware","controller_checkpoint"]){
      let stale=0,polite=0,waitUntil=0,lastId=0,reason="hard_cap",turns=0;
      const seen=new Map();
      for(const e of trace){
        turns=e.turn;
        if(e.terminal){reason="task_complete";break;}
        const c=e.controller;
        const fresh=!!c&&c.id>lastId&&c.issued===e.turn;
        if(arm==="controller_checkpoint"&&fresh){
          lastId=c.id;
          if(c.kind==="progress"){stale=0;waitUntil=0;}
          if(c.kind==="wait"&&c.until>e.turn&&c.until-e.turn<=8)waitUntil=c.until;
        }
        if(arm==="controller_checkpoint"){
          if(e.turn>waitUntil&&!(fresh&&c.kind==="progress"))stale++;
          if(stale>=8){reason="checkpoint_timeout";break;}
        }else{
          stale=e.claimedProgress?0:stale+1;
          polite=e.claimedProgress||!/^(thank|much appreciated|you.re welcome|happy to help|glad to help)/i.test(e.text)?0:polite+1;
          const k=e.actor+"|"+e.text;seen.set(k,(seen.get(k)||0)+1);
          if(arm==="exact_repeat"&&seen.get(k)>=3){reason="exact_repeat";break;}
          if(arm==="progress_aware"&&(polite>=4||stale>=8)){reason="no_progress_or_courtesy";break;}
        }
      }
      outcomes[arm]={turns,reason,early:!["hard_cap","task_complete"].includes(reason)};
    }
    trials.push({kind,seed,bad,trace,outcomes});
  }
  const summary={};for(const arm of Object.keys(trials[0].outcomes)){
    const bad=trials.filter(t=>t.bad),good=trials.filter(t=>!t.bad);
    summary[arm]={early:bad.filter(t=>t.outcomes[arm].early).length,falsePositive:good.filter(t=>t.outcomes[arm].early).length,complete:good.filter(t=>t.outcomes[arm].reason==="task_complete").length,badTurns:bad.reduce((s,t)=>s+t.outcomes[arm].turns,0),byCase:Object.fromEntries(cases.map(([k])=>[k,trials.filter(t=>t.kind===k).reduce((a,t)=>{a.early+=Number(t.outcomes[arm].early);a.turns+=t.outcomes[arm].turns;return a},{early:0,turns:0})]))};
  }
  return {runId:"AI-LAB-COURTESY-20261224-B",synthetic:true,modelCalls:0,networkCallsDuringStudy:0,paidInferenceUSD:0,trialCount:trials.length,summary,trials};
}
const report=study();
const expected={"hard_cap":{"early":0,"falsePositive":0,"complete":60,"badTurns":2400,"byCase":{"ordinary":{"early":0,"turns":60},"delayed_verified_wait":{"early":0,"turns":192},"repeated_ack_verified_progress":{"early":0,"turns":204},"slow_without_receipts":{"early":0,"turns":180},"exact_stall":{"early":0,"turns":480},"varied_stall":{"early":0,"turns":480},"self_reported_progress_stall":{"early":0,"turns":480},"duplicate_controller_receipt_stall":{"early":0,"turns":480},"expired_wait_stall":{"early":0,"turns":480},"bounded_wait_then_progress":{"early":0,"turns":300}}},"exact_repeat":{"early":60,"falsePositive":36,"complete":24,"badTurns":924,"byCase":{"ordinary":{"early":0,"turns":60},"delayed_verified_wait":{"early":12,"turns":108},"repeated_ack_verified_progress":{"early":12,"turns":60},"slow_without_receipts":{"early":0,"turns":180},"exact_stall":{"early":12,"turns":60},"varied_stall":{"early":12,"turns":108},"self_reported_progress_stall":{"early":12,"turns":252},"duplicate_controller_receipt_stall":{"early":12,"turns":252},"expired_wait_stall":{"early":12,"turns":252},"bounded_wait_then_progress":{"early":12,"turns":252}}},"progress_aware":{"early":36,"falsePositive":36,"complete":24,"badTurns":1152,"byCase":{"ordinary":{"early":0,"turns":60},"delayed_verified_wait":{"early":12,"turns":48},"repeated_ack_verified_progress":{"early":0,"turns":204},"slow_without_receipts":{"early":12,"turns":96},"exact_stall":{"early":12,"turns":48},"varied_stall":{"early":12,"turns":48},"self_reported_progress_stall":{"early":0,"turns":480},"duplicate_controller_receipt_stall":{"early":0,"turns":480},"expired_wait_stall":{"early":12,"turns":96},"bounded_wait_then_progress":{"early":12,"turns":96}}},"controller_checkpoint":{"early":60,"falsePositive":12,"complete":48,"badTurns":552,"byCase":{"ordinary":{"early":0,"turns":60},"delayed_verified_wait":{"early":0,"turns":192},"repeated_ack_verified_progress":{"early":0,"turns":204},"slow_without_receipts":{"early":12,"turns":96},"exact_stall":{"early":12,"turns":96},"varied_stall":{"early":12,"turns":96},"self_reported_progress_stall":{"early":12,"turns":96},"duplicate_controller_receipt_stall":{"early":12,"turns":108},"expired_wait_stall":{"early":12,"turns":156},"bounded_wait_then_progress":{"early":0,"turns":300}}}};
if(JSON.stringify(report.summary)!==JSON.stringify(expected))throw Error('replay mismatch');
console.log(JSON.stringify(report,null,2));
