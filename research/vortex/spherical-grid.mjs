// VORTEX-003: analytic verification of spherical-grid diagnostics, not field validation.
import {readFileSync} from 'node:fs';
function analyzeGrid(g){
 const R=6371000, rad=Math.PI/180;
 if(g.units!=="m/s"||g.frame!=="east_north"||!Array.isArray(g.lat)||!Array.isArray(g.lon)||g.lat.length<3||g.lon.length<3)throw Error("explicit m/s east_north rectilinear grid required");
 const lat=g.lat.map(x=>x*rad), lon=g.lon.map(x=>x*rad), wrap=x=>Math.atan2(Math.sin(x),Math.cos(x));
 if(g.lat.some(x=>!Number.isFinite(x)||Math.abs(x)>=89)||g.lon.some(x=>!Number.isFinite(x)||Math.abs(x)>360))throw Error("invalid coordinate");
 const dy=lat[1]-lat[0],dx=wrap(lon[1]-lon[0]);
 if(!dx||!dy||Math.abs(dx)>=Math.PI/2||lat.slice(1).some((x,i)=>Math.abs(x-lat[i]-dy)>1e-9)||lon.slice(1).some((x,i)=>Math.abs(wrap(x-lon[i])-dx)>1e-9)||Math.abs(dx)*(lon.length-1)>=2*Math.PI-1e-9)throw Error("nonuniform or duplicate grid");
 for(const v of [g.u,g.v])if(!Array.isArray(v)||v.length!==lat.length||v.some(row=>!Array.isArray(row)||row.length!==lon.length||row.some(x=>x!==null&&!Number.isFinite(x))))throw Error("invalid vector array");
 const cells=[];
 for(let i=1;i<lat.length-1;i++)for(let j=1;j<lon.length-1;j++){
 const vals=[g.u[i][j],g.v[i][j],g.u[i][j-1],g.u[i][j+1],g.u[i-1][j],g.u[i+1][j],g.v[i][j-1],g.v[i][j+1],g.v[i-1][j],g.v[i+1][j]];
 if(vals.some(x=>x===null)){cells.push({i,j,valid:false,reason:"missing_stencil"});continue;}
 const [u,v,ul,ur,ub,ut,vl,vr,vb,vt]=vals,p=lat[i],k=Math.tan(p)/R;
 const a=(ur-ul)/(2*R*Math.cos(p)*dx)-v*k,b=(ut-ub)/(2*R*dy),c=(vr-vl)/(2*R*Math.cos(p)*dx)+u*k,d=(vt-vb)/(2*R*dy);
 const zeta=c-b,q=-.5*(a*a+2*b*c+d*d);
 cells.push({i,j,lat:g.lat[i],lon:g.lon[j],valid:true,zeta,q,divergence:a+d,areaWeight:Math.cos(p)});
 }
 return {schema:"evercraft.vortex.spherical-grid.v1",scope:"local horizontal velocity-gradient diagnostics, not coherent vortex detection",cells};
}

function verify(){
 const R=6371000,O=1e-5,results=[];
 const check=(name,pass)=>results.push({name,pass:!!pass});
 const make=(lat,lon,fn)=>({units:"m/s",frame:"east_north",lat,lon,u:lat.map(p=>lon.map(l=>fn(p,l)[0])),v:lat.map(p=>lon.map(l=>fn(p,l)[1]))});
 const rot=(p)=>[O*R*Math.cos(p*Math.PI/180),0];
 const grid=make([29,30,31],[179,180,-179],rot),c=analyzeGrid(grid).cells[0];
 check("northern axial rotation curl",Math.abs(c.zeta-2*O*.5)<3e-10);
 check("northern divergence",Math.abs(c.divergence)<1e-15);
 check("northern Q positive",c.q>0);
 const south=analyzeGrid(make([-31,-30,-29],[179,180,-179],rot)).cells[0];
 check("southern sign opposite",Math.abs(c.zeta+south.zeta)<1e-15);
 check("reflection Q parity",Math.abs(c.q-south.q)<1e-20);
 const reverse=analyzeGrid(make([31,30,29],[-179,180,179],rot)).cells[0];
 check("axis order invariant",Math.abs(c.zeta-reverse.zeta)<1e-15);
 check("dateline equivalent",Math.abs(c.zeta-analyzeGrid(make([29,30,31],[-1,0,1],rot)).cells[0].zeta)<1e-15);
 const wave=(p,l)=>[0,Math.sin(l*Math.PI/180)];
 const w=analyzeGrid(make([29,30,31],[179,180,-179],wave)).cells[0];
 check("dateline nonzero derivative",Math.abs(w.zeta+1/(R*Math.cos(Math.PI/6)))<1e-11);
 const w2=analyzeGrid(make([31,30,29],[-179,180,179],wave)).cells[0];
 check("nonzero derivative axis reversal",Math.abs(w.zeta-w2.zeta)<1e-15);
 const z=analyzeGrid(make([29,30,31],[0,1,2],()=>[0,0])).cells[0];check("zero field",z.zeta===0&&z.q===0);
 const missing=make([29,30,31],[0,1,2],rot);missing.u[1][0]=null;check("missing stencil rejected",!analyzeGrid(missing).cells[0].valid);
 const exact=O,err=[2,1,.5].map(h=>Math.abs(analyzeGrid(make([30-h,30,30+h],[0,1,2],rot)).cells[0].zeta-exact));check("spherical convergence 1",Math.abs(err[0]/err[1]-4)<.01);check("spherical convergence 2",Math.abs(err[1]/err[2]-4)<.01);
 for(const [name,bad] of [["units",{...grid,units:"knots"}],["irregular",{...grid,lat:[29,30,32]}],["duplicate longitude",{...grid,lon:[0,0,1]}],["pole",{...grid,lat:[88,89,90]}],["NaN",{...grid,u:[[0,0,0],[0,NaN,0],[0,0,0]]}]]){
 let rejected=false;try{analyzeGrid(bad)}catch{rejected=true}check(name+" rejected",rejected);}
 return {passed:results.filter(x=>x.pass).length,total:results.length,results,convergence:[err[0]/err[1],err[1]/err[2]]};
}

const report=process.argv[2]?analyzeGrid(JSON.parse(readFileSync(process.argv[2],'utf8'))):verify();
console.log(JSON.stringify(report,null,2));
if(report.total!==undefined&&report.passed!==report.total)process.exitCode=1;
