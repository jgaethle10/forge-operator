// VORTEX-003 regional aggregation; dependency-free, analytic controls only.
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
function summarize(g,threshold=1e-6){
 const R=6371000,d=Math.PI/180,wrap=x=>Math.atan2(Math.sin(x),Math.cos(x));
 if(!Number.isFinite(threshold)||threshold<=0)throw Error("positive threshold required");
 const report=analyzeGrid(g),lat=g.lat.map(x=>x*d),lon=g.lon.map(x=>x*d),dy=lat[1]-lat[0],dx=wrap(lon[1]-lon[0]);
 let area=0,validArea=0,sum=0,positive=0,negative=0,ambiguous=0;
 for(const cell of report.cells){const a=R*R*Math.abs(dx*(Math.sin(lat[cell.i]+Math.abs(dy)/2)-Math.sin(lat[cell.i]-Math.abs(dy)/2)));area+=a;if(!cell.valid)continue;validArea+=a;sum+=a*cell.zeta;if(cell.zeta>=threshold)positive+=a;else if(cell.zeta<=-threshold)negative+=a;else ambiguous+=a;}
 const coverage=validArea/area, mean=validArea?sum/validArea:null;
 // Integrate along geographic south/east/north/west edges, CCW seen from above.
 const y=Array.from({length:lat.length},(_,i)=>i).sort((a,b)=>lat[a]-lat[b]);
 const x=Array.from({length:lon.length},(_,i)=>dx>0?i:lon.length-1-i);
 let circulation=0,boundaryComplete=true;
 function edge(i,j,k,l,component,length){const a=g[component][i][j],b=g[component][k][l];if(a===null||b===null){boundaryComplete=false;return;}circulation+=(a+b)*length/2;}
 const s=y[0],n=y.at(-1),w=x[0],e=x.at(-1);
 for(let j=1;j<x.length;j++){const a=x[j-1],b=x[j];edge(s,a,s,b,"u",R*Math.cos(lat[s])*Math.abs(dx));edge(n,a,n,b,"u",-R*Math.cos(lat[n])*Math.abs(dx));}
 for(let i=1;i<y.length;i++){const a=y[i-1],b=y[i];edge(a,e,b,e,"v",R*Math.abs(dy));edge(a,w,b,w,"v",-R*Math.abs(dy));}
 const boundaryArea=R*R*(Math.sin(lat[n])-Math.sin(lat[s]))*Math.abs(dx)*(x.length-1);
 const status=coverage>=.8?"usable_local_curl":"insufficient_coverage";
 return {schema:"evercraft.vortex.region-summary.v1",scope:"local curl and rectangular boundary circulation; not proof of coherent gyre",coverage,status,meanCurl:status==="usable_local_curl"?mean:null,sign:status!=="usable_local_curl"?"held":mean>=threshold?"positive":mean<=-threshold?"negative":"ambiguous",areaFractions:validArea?{positive:positive/validArea,negative:negative/validArea,ambiguous:ambiguous/validArea}:null,boundaryComplete,boundaryCirculation:boundaryComplete?circulation:null,boundaryMeanCurl:boundaryComplete?circulation/boundaryArea:null,threshold,provenance:g.provenance??null};
}
function verify(){
 const R=6371000,O=1e-5,results=[];
 const check=(name,pass)=>results.push({name,pass:!!pass});
 const make=(lat,lon,fn)=>({units:"m/s",frame:"east_north",lat,lon,u:lat.map(p=>lon.map(l=>fn(p,l)[0])),v:lat.map(p=>lon.map(l=>fn(p,l)[1]))});
 const rot=p=>[O*R*Math.cos(p*Math.PI/180),0];
 const y=[29,29.5,30,30.5,31],x=[179,179.5,180,-179.5,-179];
 const g=make(y,x,rot),a=summarize(g),b=summarize(make(y.map(v=>-v),x,rot)),c=summarize(make([...y].reverse(),[...x].reverse(),rot));
 check("north positive",a.sign==="positive");check("south negative",b.sign==="negative");check("north boundary analytic",Math.abs(a.boundaryMeanCurl-O*Math.sin(Math.PI/6)*2*Math.cos(Math.PI/180))<2e-9);check("mirror boundary",Math.abs(a.boundaryCirculation+b.boundaryCirculation)<1e-5);check("reverse axes",Math.abs(a.boundaryCirculation-c.boundaryCirculation)<1e-5);check("reverse curl",Math.abs(a.meanCurl-c.meanCurl)<1e-15);
 const zero=summarize(make(y,x,()=>[0,0]));check("zero ambiguous",zero.sign==="ambiguous"&&zero.boundaryCirculation===0);check("complete coverage",a.coverage===1);check("fraction sum",Math.abs(Object.values(a.areaFractions).reduce((a,b)=>a+b,0)-1)<1e-12);
 const missing=make(y,x,rot);missing.u[2][2]=null;const m=summarize(missing);check("coverage held",m.status==="insufficient_coverage"&&m.meanCurl===null);check("interior missing does not invalidate boundary",m.boundaryComplete);
 const edge=make(y,x,rot);edge.v[0][0]=null;check("missing boundary held",summarize(edge).boundaryCirculation===null);
 check("threshold sensitivity",summarize(g,2e-5).sign==="ambiguous");
 const wave=(p,l)=>[0,Math.sin(l*Math.PI/180)];const w=summarize(make(y,x,wave));check("dateline nonzero circulation",w.boundaryCirculation<0);
 return {passed:results.filter(r=>r.pass).length,total:results.length,results,syntheticExample:a};
}
const report=process.argv[2]?summarize(JSON.parse(readFileSync(process.argv[2],'utf8')),process.argv[3]===undefined?1e-6:Number(process.argv[3])):verify();
console.log(JSON.stringify(report,null,2));
if(report.total!==undefined&&report.passed!==report.total)process.exitCode=1;
