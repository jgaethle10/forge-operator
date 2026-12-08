// LI energy branch: synthetic storage bookkeeping only; Node.js, no dependencies.
function study(){
 const seed=278802, hours=720, samples=100, capacities=[.5,1,2,5], leakages=[.001,.02], rows=[];let state=seed;
 function rng(){state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296}
 const inputs=Array.from({length:samples},()=>Array.from({length:hours},(_,h)=>h>=240&&h<408?0:(h%24===12?.35+.3*rng():0)));
 function run(cap,leak,input,initial=cap,enabled=true){
 let e=initial,received=0,spill=0,lost=0,spent=0,measured=0,reports=0,outageReports=0,missing=0,buffer=0,delivered=0,firstMiss=null;
 for(let h=0;h<input.length;h++){
 const a=input[h];received+=a;e+=a;spill+=Math.max(0,e-cap);e=Math.min(e,cap);const l=e*leak;e-=l;lost+=l;
 if(enabled&&e>=.005){e-=.005;spent+=.005;
 if(e>=.002){e-=.002;spent+=.002;measured++;buffer++;}else missing++;
 if(h%6===5&&e>=.02&&buffer>0){e-=.02;spent+=.02;reports++;delivered+=buffer;buffer=0;if(h>=240&&h<408)outageReports++;}
 }else missing++;
 if(h%6===5&&h>=240&&h<408&&outageReports<Math.floor((h-240+1)/6)&&firstMiss===null)firstMiss=h-240;
 if(e<-1e-9||e>cap+1e-9)throw Error("bounds");
 }
 if(Math.abs(initial+received-spill-lost-spent-e)>1e-8)throw Error("conservation");
 if(enabled&&(measured+missing!==input.length||delivered+buffer!==measured))throw Error("accounting");
 return {measured,reports,outageReports,firstMiss,missing,buffer,delivered,received,spill,lost,spent,final:e};
 }
 const tests=[];function check(n,v){if(!v)throw Error(n);tests.push(n)}
 check("zero energy no reports",run(0,0,Array(48).fill(0)).reports===0);
 check("zero recharge finite storage",run(1,0,Array(720).fill(0)).missing>0);
 check("zero load energy conserved",run(1,0,Array(48).fill(0),1,false).final===1);
 check("leakage reduces available energy",run(1,.02,Array(48).fill(0),1,false).final<1);
 check("spill tracked",run(1,0,[3],1,false).spill===3);
 check("outage denominator 28 opportunities",Math.floor((408-240)/6)===28);
 for(const capacity of capacities)for(const leakage of leakages)for(let trial=0;trial<samples;trial++)rows.push({capacity,leakage,trial,...run(capacity,leakage,inputs[trial])});
 check("800 paired scenarios",rows.length===800);
 check("all report bounds",rows.every(r=>r.reports<=120&&r.outageReports<=28&&r.measured<=720));
 check("all measurement and delivery counts reconciled",rows.every(r=>r.measured+r.missing===720&&r.delivered+r.buffer===r.measured));
 const summary=[];for(const capacity of capacities)for(const leakage of leakages){const a=rows.filter(r=>r.capacity===capacity&&r.leakage===leakage);summary.push({capacity,leakage,meanOutageReportFraction:a.reduce((s,r)=>s+r.outageReports,0)/(28*samples),completeOutages:a.filter(r=>r.outageReports===28).length,meanMeasurementCoverage:a.reduce((s,r)=>s+r.measured,0)/(720*samples),meanDeliveredCoverage:a.reduce((s,r)=>s+r.delivered,0)/(720*samples)});}
 return {seed,hours,samples,assumptions:{initial:"full",recharge:"daily 0.35–0.65 Wh except seven-day outage",idle_Wh_per_hour:.005,measurement_Wh:.002,report_Wh:.02,report_interval_hours:6,leakage:"fraction per hour, hypothetical",buffer:"unlimited, no cost, successful transmission assumed; no physical storage or power limits"},tests,summary,rows};
}
const r=study();if(JSON.stringify(r)!==JSON.stringify(study()))throw Error('replay');console.log(JSON.stringify(r,null,2));
