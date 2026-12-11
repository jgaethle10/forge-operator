// EPSCI temporal null calibration: synthetic only, no observational claims.
// Initial run (360 days, +/-15 lags) had minimum attainable p=31/360>.05.
// Revised calibration uses independent seed, 720 days and +/-7 lags.
// Circular-shift max statistic requires rotation exchangeability; not for arbitrary nonstationary records.
import {pathToFileURL} from 'node:url';
export function benchmark(seed=20261212,reps=200){
 const n=720,period=60,rho=.90,lagMax=7,alpha=.05;
 if((2*lagMax+1)/n>alpha)throw Error("lag family cannot attain nominal alpha");
 let state=seed>>>0;
 function uniform(){state=(Math.imul(state,1664525)+1013904223)>>>0;return (state+.5)/4294967296}
 function normal(){return Math.sqrt(-2*Math.log(uniform()))*Math.cos(2*Math.PI*uniform())}
 function noise(){const e=Array.from({length:n},normal);let v=0;for(const z of e)v=rho*v+z;v/=1-rho**n;return e.map(z=>v=rho*v+z)}
 const sn=Array.from({length:n},(_,i)=>Math.sin(2*Math.PI*i/period)),cs=Array.from({length:n},(_,i)=>Math.cos(2*Math.PI*i/period));
 function dot(a,b){let z=0;for(let i=0;i<n;i++)z+=a[i]*b[i];return z}
 function standard(a,removeSeason){const mean=a.reduce((s,x)=>s+x,0)/n;let v=a.map(x=>x-mean);if(removeSeason){const s=dot(v,sn)/dot(sn,sn),c=dot(v,cs)/dot(cs,cs);v=v.map((x,i)=>x-s*sn[i]-c*cs[i])}const norm=Math.sqrt(dot(v,v));return Float64Array.from(v,x=>x/norm)}
 function corr(x,y){const r=new Float64Array(n);for(let k=0;k<n;k++){let z=0;for(let i=0;i<n-k;i++)z+=x[i]*y[i+k];for(let i=n-k;i<n;i++)z+=x[i]*y[i+k-n];r[k]=z}return r}
 function assess(x,y,removeSeason){const r=corr(standard(x,removeSeason),standard(y,removeSeason));const threshold=Math.tanh(1.95996398454/Math.sqrt(n-3));const maxima=Array.from({length:n},(_,k)=>{let m=0;for(let j=-lagMax;j<=lagMax;j++)m=Math.max(m,Math.abs(r[(k+j+n)%n]));return m});const obs=maxima[0],p=maxima.filter(v=>v>=obs-1e-12).length/n;return {iidZero:Math.abs(r[0])>threshold,iidScan:obs>threshold,shiftFamily:p<=alpha}}
 const rows=[];
 for(const scenario of ["independent_circular_ar1","shared_periodic_driver","planted_lag_4"]){let counts={iid_zero:0,iid_scan:0,shift_raw:0,shift_residualized:0};for(let j=0;j<reps;j++){let x=noise(),y=noise();if(scenario==="shared_periodic_driver"){x=x.map((v,i)=>v+3*sn[i]);y=y.map((v,i)=>v+3*sn[i])}if(scenario==="planted_lag_4")y=y.map((v,i)=>v+.65*x[(i-4+n)%n]);const a=assess(x,y,false),b=assess(x,y,true);counts.iid_zero+=+a.iidZero;counts.iid_scan+=+a.iidScan;counts.shift_raw+=+a.shiftFamily;counts.shift_residualized+=+b.shiftFamily}rows.push({scenario,counts,rates:Object.fromEntries(Object.entries(counts).map(([k,v])=>[k,v/reps]))})}
 return {seed,reps_per_scenario:reps,synthetic_pairs:3*reps,days_per_pair:n,period_days:period,ar1_rho:rho,lag_scan:[-lagMax,lagMax],alpha,shift_count_per_family:n,minimum_possible_family_p:(2*lagMax+1)/n,rows,limitations:["circular stationary synthetic process, not general time-series calibration","seasonal frequency known by construction","lag scan max statistic controls only this one prespecified family","shared forcing is real association but no direct X-to-Y coupling","no empirical earthquake, ocean or solar data"]};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(benchmark(),null,2));
