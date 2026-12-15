// Original classical sonification control; not a replication of A Quantum Guitar.
function study(){
 const rate=8000,N=2048,angles=[0,Math.PI/6,Math.PI/3,Math.PI/2,2*Math.PI/3,Math.PI],phases=Array.from({length:8},(_,i)=>i*Math.PI/4),bases=[220,440];
 const rows=[];let maxDelta=0,maxNormError=0,maxPopulationPhaseDelta=0,maxPhaseSignalDelta=0;
 const reference=new Map();
 for(const theta of angles)for(const f of bases)for(const phi of phases){
   const a=Math.cos(theta/2),b=Math.sin(theta/2),p0=a*a,p1=b*b;
   const normError=Math.abs(p0+p1-1);
   let sumPop=0,sumPhase=0,sumDiff=0,sumClassDiff=0,peak=0;
   for(let i=0;i<N;i++){
     const t=i/rate,x=2*Math.PI*f*t,y=2*Math.PI*f*2*t;
     // Map the two complex state amplitudes to two audible partials.
     const q=.45*(a*Math.sin(x)+b*(Math.cos(phi)*Math.sin(y)+Math.sin(phi)*Math.cos(y)));
     // Exact ordinary digital synthesis control, equivalent trig identity.
     const classical=.45*(a*Math.sin(x)+b*Math.sin(y+phi));
     const population=.45*(a*Math.sin(x)+b*Math.sin(y));
     sumPop+=population*population;sumPhase+=q*q;sumDiff+=(q-population)**2;sumClassDiff+=(q-classical)**2;
     maxDelta=Math.max(maxDelta,Math.abs(q-classical));peak=Math.max(peak,Math.abs(q));
   }
   const popRms=Math.sqrt(sumPop/N),key=theta+"|"+f;
   if(!reference.has(key))reference.set(key,popRms);
   maxPopulationPhaseDelta=Math.max(maxPopulationPhaseDelta,Math.abs(popRms-reference.get(key)));
   const phaseDifferenceRms=Math.sqrt(sumDiff/N);maxPhaseSignalDelta=Math.max(maxPhaseSignalDelta,phaseDifferenceRms);
   maxNormError=Math.max(maxNormError,normError);
   rows.push({theta,phi,frequency_hz:f,p0,p1,norm_error:normError,population_rms:popRms,phase_rms:Math.sqrt(sumPhase/N),phase_difference_rms:phaseDifferenceRms,matched_classical_difference_rms:Math.sqrt(sumClassDiff/N),peak});
 }
 return {schema:"evercraft.research.quantum-sonification.synthetic.v1",run_id:"QAUDIO-20261214-A",environment:"isolated JavaScript; no hardware, network, or paid inference",configuration:{rate_hz:rate,samples_per_case:N,angles,phases,bases},summary:{cases:rows.length,samples_per_signal_family:rows.length*N,maximum_norm_error:maxNormError,maximum_sample_difference_matched_classical:maxDelta,maximum_population_rms_change_across_phase:maxPopulationPhaseDelta,maximum_phase_aware_difference_rms:maxPhaseSignalDelta,matched_classical_cases_below_1e_12:rows.filter(r=>r.matched_classical_difference_rms<1e-12).length,phase_sensitive_cases_above_1e_6:rows.filter(r=>r.phase_difference_rms>1e-6).length},limitations:["Classical state-vector calculation and arbitrary audio mapping; not a replication of Actias or actual quantum processing.","Relative phase in the selected mapping affects audio; population-only mapping cannot convey it.","Equivalent classical synthesizer is an algebraic negative control, not a perceptual test.","No listener study, quantum advantage or physical instrument claimed."],rows};
}
const report=study();
console.log(JSON.stringify(report,null,2));
if(report.summary.matched_classical_cases_below_1e_12!==report.summary.cases||report.summary.maximum_norm_error>1e-12||report.summary.maximum_population_rms_change_across_phase>1e-12)process.exitCode=1;
