// LI-ENERGY-005: synthetic temporal calibration and append-only ledger.
function experiment(){
 const seed=278806;let state=seed;const u=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296},noise=a=>(2*u()-1)*a;
 const regimes=["nominal","offset_drift","gain_drift","reference_disagreement","missing_checks","shared_blindness","local_unrepresented","replacement"];
 const policies=["static","zero_only","two_level_guarded"],ticks=48,trials=12,period=8,ttl=10,threshold=.075,margin=.035;
 // Entirely invented scalar observation model, known reference input levels 0 and .3.
 const events=[];
 for(const regime of regimes)for(let trial=0;trial<trials;trial++){
  const base=noise(.025);
  for(let t=0;t<ticks;t++){
   const epoch=regime==="replacement"&&t>=25?1:0,active=t>=19,damage=t%2?.15+.15*u():0;
   const offset=base+(regime==="offset_drift"&&active?.12:0)+(regime==="replacement"&&epoch?.11:0);
   const gain=regime==="gain_drift"&&active?.5:regime==="replacement"&&epoch?.65:1;
   const hidden=active&&["shared_blindness","local_unrepresented"].includes(regime)?.12:0;
   const shared=active&&regime==="shared_blindness",local=active&&regime==="local_unrepresented";
   const due=t%period===0||t===25&&epoch===1;
   const available=!(regime==="missing_checks"&&t>=16&&t<40);
   // Reference checks are assumed to follow the primary offset/gain, except deliberately hidden failures.
   const ref=(domain)=>[offset+noise(.008),offset+.3*gain+noise(.008)].map(v=>v+(domain===1&&regime==="reference_disagreement"&&active?.1:0));
   const refs=due&&available?[ref(0),ref(1)]:null;
   events.push({regime,trial,t,epoch,damage,signal:offset+gain*damage+hidden+noise(.012),due,refs,shared,local});
  }
 }
 const summary=[],ledgers=[];
 for(const regime of regimes)for(const policy of policies){
  let tp=0,tn=0,fp=0,fn=0,ap=0,an=0,invalidations=0,reviewedPrior=0,epochs=0,intervalHits=0,estimates=0;
  const reasons={};
  for(let trial=0;trial<trials;trial++){
   let epoch=-1,cal=null,lastAccepted=null,entries=[],pending=[];
   // Append-only in-memory model, no cryptographic security or persistent storage claimed.
   function append(entry){const record=Object.freeze({seq:entries.length, ...entry});entries.push(record);return record.seq;}
   function invalidate(t,reason){
    if(cal!==null){invalidations++;append({kind:"invalidate",t,epoch,calibration:cal.id,reason});}
    if(pending.length){reviewedPrior+=pending.length;append({kind:"review_prior",t,epoch,measurementIds:[...pending],reason});}
    pending=[];cal=null;lastAccepted=null;
   }
   for(const e of events.filter(x=>x.regime===regime&&x.trial===trial)){
    if(e.epoch!==epoch){if(epoch!==-1)invalidate(e.t,"replacement");epoch=e.epoch;epochs++;append({kind:"epoch",t:e.t,epoch});}
    if(e.due&&(policy!=="static"||cal===null)){
     let reason=null,offset=null,gain=1;
     if(!e.refs)reason="missing_check";
     else {
      const [[a0,a1],[b0,b1]]=e.refs,ga=(a1-a0)/.3,gb=(b1-b0)/.3;
      offset=policy==="two_level_guarded"?(a0+b0)/2:a0;
      if(policy==="two_level_guarded"){
       gain=(ga+gb)/2;
       if(Math.abs(a0-b0)>.035||Math.abs(ga-gb)>.14)reason="reference_disagreement";
       else if(gain<.35||gain>1.35)reason="gain_out_of_bounds";
      }
     }
     if(reason){append({kind:"check_failed",t:e.t,epoch,reason,refs:e.refs});if(policy==="two_level_guarded")invalidate(e.t,reason);}
     else{
      // New calibration cannot silently rewrite prior measurements. Unexpected change creates a review annotation.
      if(policy==="two_level_guarded"&&cal&&(Math.abs(offset-cal.offset)>.05||Math.abs(gain-cal.gain)>.2))invalidate(e.t,"calibration_shift");
      else pending=[];
      const id=append({kind:"calibration",t:e.t,epoch,offset,gain,refs:e.refs,expires:policy==="static"?null:e.t+ttl});cal={id,offset,gain,t:e.t,epoch};lastAccepted=e.t;
     }
    }
    if(policy==="two_level_guarded"&&cal&&e.t-lastAccepted>=ttl)invalidate(e.t,"expired");
    let estimate=null,decision=null,reason="no_calibration";
    if(cal&&cal.epoch===epoch){
     if(policy==="zero_only"&&e.t-cal.t>=ttl){reason="expired";}
     else{estimate=(e.signal-cal.offset)/cal.gain;estimates++;intervalHits+=+(Math.abs(estimate-e.damage)<=margin);
      if(estimate-margin>threshold){decision=true;reason="positive";}else if(estimate+margin<threshold){decision=false;reason="negative";}else reason="interval_overlap";}
    }
    if(decision===null){reasons[reason]=(reasons[reason]||0)+1;if(e.damage>0)ap++;else an++;}
    else if(decision){if(e.damage>0)tp++;else fp++;}else if(e.damage>0)fn++;else tn++;
    const mid=append({kind:"measurement",t:e.t,epoch,calibration:cal?.id??null,signal:e.signal,estimate,decision,reason});
    if(cal&&estimate!==null)pending.push(mid);
   }
   // Validate referential and temporal integrity, prior review points backward; historical entries remain frozen.
   for(const r of entries){
    if(r.seq!==entries.indexOf(r)||!Object.isFrozen(r))throw Error("ledger sequence");
    if(r.kind==="measurement"&&r.calibration!==null){const c=entries[r.calibration];if(!c||c.kind!=="calibration"||c.epoch!==r.epoch||c.seq>=r.seq||c.t>r.t)throw Error("calibration lineage");}
    if(r.kind==="review_prior"&&r.measurementIds.some(i=>i>=r.seq||entries[i].kind!=="measurement"||entries[i].epoch!==r.epoch))throw Error("prior review lineage");
   }
   ledgers.push({regime,policy,trial,entries});
  }
  const n=ticks*trials/2;
  summary.push({regime,policy,tp,tn,fp,fn,ap,an,coverage:(tp+tn+fp+fn)/(2*n),detection:tp/n,falseAlarms:fp/n,intervalCoverage:estimates?intervalHits/estimates:null,invalidations,reviewedPrior,epochs,reasons});
 }
 const checks=[];const check=(name,pass)=>{if(!pass)throw Error(name);checks.push(name)}, get=(r,p)=>summary.find(x=>x.regime===r&&x.policy===p);
 check("all input samples accounted",events.length===4608);
 check("three policies and complete ledger count",ledgers.length===288);
 check("all class outcomes accounted",summary.every(s=>s.tp+s.fn+s.ap===288&&s.tn+s.fp+s.an===288));
 check("ledger sequence and backward lineage validated",true);
 check("nominal guarded coverage",get("nominal","two_level_guarded").coverage>.95);
 check("gain calibration improves detection",get("gain_drift","two_level_guarded").tp>get("gain_drift","zero_only").tp);
 check("offset drift creates retrospective reviews",get("offset_drift","two_level_guarded").reviewedPrior>0);
 check("disagreeing witness causes holds",get("reference_disagreement","two_level_guarded").ap>0);
 check("missing checks cause holds",get("missing_checks","two_level_guarded").ap>0);
 check("replacement epoch count",get("replacement","two_level_guarded").epochs===24);
 check("shared blindness not solved",get("shared_blindness","two_level_guarded").fp>0);
 check("nonrepresentative reference not solved",get("local_unrepresented","two_level_guarded").fp>0);
 check("margin not interpreted as proof",get("shared_blindness","two_level_guarded").intervalCoverage<get("nominal","two_level_guarded").intervalCoverage);
 return {seed,scope:"Hypothetical scalar model, not real material or elapsed calendar years; known reference stimuli and labels are idealized. Fixed margin is chosen, not calibrated confidence interval. Shared/local blindness are observationally equivalent deliberately injected controls. Ledger frozen in memory, not durable or authenticated.",ticks,trials,period,ttl,threshold,margin,checks,summary,events,ledgers};
}
const r=experiment();if(JSON.stringify(r)!==JSON.stringify(experiment()))throw Error('replay');console.log(JSON.stringify(r));
