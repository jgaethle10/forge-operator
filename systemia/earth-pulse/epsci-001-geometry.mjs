// EPSCI-001: synthetic-only, offline sampling geometry stress test.
// No real measurements, field accuracy, mission admission or alert authority.
const N=81, STEP=100, LINE=4, MID=(N-1)/2;
const DEG=Math.PI/180;
function rng(seed){
 let s=seed>>>0;
 return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return (s+0.5)/4294967296;};
}
function normal(r){return Math.sqrt(-2*Math.log(r()))*Math.cos(2*Math.PI*r());}
export function axialError(a,b){return Math.abs(((a-b+270)%180+180)%180-90);}
export function syntheticGeometry({seed=20261204,flight='NS',angle=30,width=300,amplitude=50,
 noise=2,lineOffset=0,rho=0,drop=false,crossing=false}={}){
 if(!Number.isSafeInteger(seed)||seed<0||seed>0xffffffff||
 !['NS','EW'].includes(flight)||!Number.isFinite(angle)||angle<0||angle>=180||
 !Number.isFinite(width)||width<100||width>1600||
 ![amplitude,noise,lineOffset].every(x=>Number.isFinite(x)&&x>=0&&x<=100)||
 !Number.isFinite(rho)||rho<0||rho>=1||typeof drop!=='boolean'||typeof crossing!=='boolean')
  throw Error('invalid_synthetic_parameters');
 const r=rng(seed), shift=(r()-.5)*400, dropped=drop?1+Math.floor(r()*19):null;
 const lines=[];
 for(let k=0;k<=20;k++){
  if(k===dropped)continue;
  const cross=k*LINE, offset=lineOffset*normal(r);
  let e=normal(r);
  const values=[];
  for(let along=0;along<N;along++){
   const x=((flight==='NS'?cross:along)-MID)*STEP;
   const y=((flight==='NS'?along:cross)-MID)*STEP;
   const d=-Math.sin(angle*DEG)*x+Math.cos(angle*DEG)*y-shift;
   const d2=Math.cos(angle*DEG)*x+Math.sin(angle*DEG)*y+shift;
   e=rho*e+Math.sqrt(1-rho*rho)*normal(r);
   values.push(amplitude*Math.exp(-.5*(d/width)**2)+
    (crossing?amplitude*Math.exp(-.5*(d2/width)**2):0)+offset+noise*e);
  }
  lines.push({cross,values});
 }
 const grid=Array.from({length:N},()=>Array(N));
 for(let c=0,j=0;c<N;c++){
  while(j<lines.length-2&&c>lines[j+1].cross)j++;
  const a=lines[j],b=lines[j+1],w=(c-a.cross)/(b.cross-a.cross);
  for(let t=0;t<N;t++)grid[flight==='NS'?t:c][flight==='NS'?c:t]=
   (1-w)*a.values[t]+w*b.values[t];
 }
 // Fixed 3x3 box smoother; no test-set tuning.
 const smooth=grid.map(row=>row.slice());
 for(let y=1;y<N-1;y++)for(let x=1;x<N-1;x++){
  let v=0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)v+=grid[y+dy][x+dx];
  smooth[y][x]=v/9;
 }
 let xx=0,yy=0,xy=0;
 for(let y=4;y<N-4;y++)for(let x=4;x<N-4;x++){
  const gx=(smooth[y][x+1]-smooth[y][x-1])/(2*STEP);
  const gy=(smooth[y+1][x]-smooth[y-1][x])/(2*STEP);
  xx+=gx*gx;yy+=gy*gy;xy+=gx*gy;
 }
 const energy=xx+yy, coherence=energy>0?Math.min(1,Math.hypot(xx-yy,2*xy)/energy):0;
 const estimated=energy>0&&coherence>1e-12?((.5*Math.atan2(2*xy,xx-yy)/DEG+90)%180+180)%180:null;
 const target=amplitude>0&&!crossing?angle:null;
 return {source:'synthetic_only',flight,seed,lines:lines.length,dropped_line:dropped,
  estimated_axis_deg:estimated,coherence,
  axial_error_deg:target===null||estimated===null?null:axialError(estimated,target),
  target_axis_deg:target};
}
function summarize(rows){
 const errors=rows.map(r=>r.axial_error_deg).filter(x=>x!==null).sort((a,b)=>a-b);
 const q=p=>errors.length?errors[Math.ceil(p*errors.length)-1]:null;
 return {n:rows.length,scorable:errors.length,median_error_deg:q(.5),p90_error_deg:q(.9),
  high_coherence_count:rows.filter(r=>r.coherence>=.8).length};
}
export function benchmark(split='holdout'){
 if(!['development','holdout'].includes(split))throw Error('invalid_split');
 // Fixed disjoint RNG seed bands. This is synthetic holdout, NOT geographic validation.
 const base=split==='development'?10000:20000, cases=[];
 const modes={white:{},correlated:{rho:.85,lineOffset:5},deletion:{rho:.85,lineOffset:5,drop:true},
  noise_null:{amplitude:0,rho:.85,lineOffset:5},crossing:{crossing:true,rho:.85,lineOffset:5}};
 let index=0;
 for(const flight of ['NS','EW'])for(const width of [100,300,800])for(const [mode,config] of Object.entries(modes)){
  const rows=[];
  for(let angle=0;angle<180;angle+=15)for(let rep=0;rep<2;rep++)
   rows.push(syntheticGeometry({seed:base+index++,flight,width,angle,...config}));
  cases.push({flight,width,mode,...summarize(rows)});
 }
 return {schema:'evercraft.earth-pulse.epsci-001.synthetic.v1',split,seed_start:base,
  seed_end:base+index-1,evaluations:index,cases,threshold_note:'0.8 illustrative, not calibrated',
  real_measurements_ingested:false,geographic_holdout_verified:false,mission_admission_verified:false,
  resident_execution_verified:false,scientific_accuracy_verified:false,alert_authorized:false};
}
