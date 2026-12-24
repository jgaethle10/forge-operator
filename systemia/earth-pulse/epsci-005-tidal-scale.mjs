// EPSCI-005 Newtonian point-mass tidal tensor and approximate orbital radial envelope.
// DE440 GM km^3/s^2: https://ssd.jpl.nasa.gov/astro_par.html
// Rounded orbital extrema (million km): https://nssdc.gsfc.nasa.gov/planetary/factsheet/
// NOAA mechanism: https://oceanservice.noaa.gov/education/tutorial_tides/tides02_cause.html
// Not actual simultaneous positions, a rigorous long-term bound, or an earthquake model.
import {pathToFileURL} from 'node:url';
const p={
  "Mercury": [
    22031.868551,
    46,
    69.8
  ],
  "Venus": [
    324858.592,
    107.5,
    108.9
  ],
  "Mars": [
    42828.375816,
    206.7,
    249.3
  ],
  "Jupiter": [
    126712764.1,
    740.6,
    816.4
  ],
  "Saturn": [
    37940584.8418,
    1357.6,
    1506.5
  ],
  "Uranus": [
    5794556.4,
    2732.7,
    3001.4
  ],
  "Neptune": [
    6836527.10058,
    4471.1,
    4558.9
  ]
};
export function tidalTensor(gm,r){
 if(!Number.isFinite(gm)||gm<=0||!Array.isArray(r)||r.length!==3||r.some(x=>!Number.isFinite(x)))throw Error("invalid GM or vector");
 const d=Math.hypot(...r);
 if(!Number.isFinite(d)||d<=0)throw Error("invalid distance");
 const u=r.map(x=>x/d),k=gm/d**3;
 return u.map((x,i)=>u.map((y,j)=>k*(3*x*y-(i===j?1:0))));
}
export function envelope(planets=p){
 const moonGM=4902.800118,moonFar=406000,moonMean=384000;
 const lunarWeak=moonGM/moonFar**3;
 const rows=Object.entries(planets).map(([body,[gm,peri,aph]])=>{
 const lowerKm=Math.max(147.1-aph,peri-152.1,0)*1e6;
 if(!(lowerKm>0))throw Error("overlapping orbital envelopes");
 const k=gm/lowerKm**3;
 return {body,approx_distance_floor_km:lowerKm,percent_of_weak_lunar_tidal_scale:100*k/lunarWeak};
 });
 return {model:"approximate radial-envelope upper scale; no dated ephemerides; planetary systems approximated as point masses",rows,combined_percent_of_weak_lunar_tidal_scale:rows.reduce((s,r)=>s+r.percent_of_weak_lunar_tidal_scale,0),sun_mean_percent_of_mean_lunar_scale:100*(1.32712440041279419e11/149597870.7**3)/(moonGM/moonMean**3),lunar_perigee_to_apogee_scale:(406/363)**3};
}
export function selfTest(){
 const a=tidalTensor(8,[2,0,0]),b=tidalTensor(8,[-2,0,0]),c=tidalTensor(8,[4,0,0]),q=tidalTensor(8,[0,2,0]);
 const eq=(x,y)=>Math.abs(x-y)<1e-12;
 const checks=[
 ["axial eigenvalues",eq(a[0][0],2)&&eq(a[1][1],-1)&&eq(a[2][2],-1)],
 ["trace free",eq(a[0][0]+a[1][1]+a[2][2],0)],
 ["opposition invariance",JSON.stringify(a)===JSON.stringify(b)],
 ["inverse cube",eq(a[0][0]/c[0][0],8)],
 ["rotation covariance",eq(q[1][1],a[0][0])&&eq(q[0][0],a[1][1])],
 ["orthogonal equal sources partially cancel",eq(a[0][0]+q[0][0],1)&&eq(a[2][2]+q[2][2],-2)],
 ["reject zero distance",(()=>{try{tidalTensor(8,[0,0,0]);return false}catch{return true}})()],
 ["reject invalid GM",(()=>{try{tidalTensor(-1,[1,0,0]);return false}catch{return true}})()],
 ["planetary envelope positive and small",envelope(p).combined_percent_of_weak_lunar_tidal_scale>0&&envelope(p).combined_percent_of_weak_lunar_tidal_scale<1]
 ];
 if(checks.some(x=>!x[1]))throw Error(JSON.stringify(checks));return checks;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){console.log(JSON.stringify({checks:selfTest(),result:envelope(p)},null,2))}
