// VORTEX-001/002: analytic, dependency-free synthetic benchmarks. No runtime admission.
function gradient(field,x,y,h){
 if(!(h>0&&Number.isFinite(h)))throw Error("invalid step");
 const xp=field(x+h,y),xm=field(x-h,y),yp=field(x,y+h),ym=field(x,y-h);
 const [a,c]=xp.map((v,i)=>(v-xm[i])/(2*h)),[b,d]=yp.map((v,i)=>(v-ym[i])/(2*h));
 return {curl:c-b,div:a+d,q:-0.5*(a*a+2*b*c+d*d)};
}

function oseen(gamma,nu,t){
 if(!(Number.isFinite(gamma)&&nu>0&&t>0&&Number.isFinite(nu*t)))throw Error("invalid Oseen parameters");
 return (x,y)=>{const r2=x*x+y*y,k=gamma/(2*Math.PI),s=4*nu*t;
 const f=r2===0?k/s:k*(-Math.expm1(-r2/s))/r2;
 return [-y*f,x*f];};
}

function taylorGreen(nu,t){
 return (x,y)=>{const a=Math.exp(-2*nu*t);return [a*Math.sin(x)*Math.cos(y),-a*Math.cos(x)*Math.sin(y)];};
}

function circulation(field,r,n=256){
 let sum=0;for(let i=0;i<n;i++){const a=2*Math.PI*(i+0.5)/n;const [u,v]=field(r*Math.cos(a),r*Math.sin(a));sum+=r*(-u*Math.sin(a)+v*Math.cos(a))*2*Math.PI/n;}return sum;
}

function energy(field,n=64){
 let sum=0;for(let i=0;i<n;i++)for(let j=0;j<n;j++){const [u,v]=field(2*Math.PI*i/n,2*Math.PI*j/n);sum+=(u*u+v*v)/2;}return sum/(n*n);
}

function runBenchmarks(){
 const tests=[];const check=(name,actual,expected,tolerance)=>{const error=Math.abs(actual-expected);tests.push({name,actual,expected,tolerance,pass:Number.isFinite(error)&&error<=tolerance});};
 const cases=[["ccw",(x,y)=>[-y,x],2,1],["cw",(x,y)=>[y,-x],-2,1],["shear",(x,y)=>[2*y,0],-2,0],["strain",(x,y)=>[x,-y],0,-1],["translation",()=>[2,3],0,0]];
 for(const [name,f,w,q] of cases){const g=gradient(f,.3,-.2,.001);check(name+" curl",g.curl,w,1e-10);check(name+" Q",g.q,q,1e-10);check(name+" divergence",g.div,0,1e-10);}
 const gamma=3,nu=.07,t=.9,s=4*nu*t,f=oseen(gamma,nu,t);
 for(const r of [.1,.3,.8]){const expected=gamma/(Math.PI*s)*Math.exp(-r*r/s);
 const g=gradient(f,r,0,.0001);check("Oseen vorticity r="+r,g.curl,expected,1e-6);
 check("Oseen circulation r="+r,circulation(f,r),gamma*(-Math.expm1(-r*r/s)),1e-12);}
 const expected=gamma/(Math.PI*s)*Math.exp(-.2*.2/s);
 const errs=[.04,.02,.01].map(h=>Math.abs(gradient(f,.2,0,h).curl-expected));
 check("Oseen convergence ratio 1",errs[0]/errs[1],4,.15);check("Oseen convergence ratio 2",errs[1]/errs[2],4,.15);
 const reflected=(x,y)=>{const [u,v]=f(-x,y);return [-u,v];};const g=gradient(f,.2,.3,.001),m=gradient(reflected,-.2,.3,.001);
 check("mirror curl",m.curl,-g.curl,1e-10);check("mirror Q",m.q,g.q,1e-10);
 for(const a of [.1,10,100]){const b=2.3;const scaled=(x,y)=>f(x/a,y/a).map(v=>v*b);const g2=gradient(scaled,.2*a,.3*a,.001*a);check("scaled curl "+a,g2.curl*a/b,g.curl,1e-9);check("scaled Q "+a,g2.q*a*a/(b*b),g.q,1e-9);}
 for(const time of [0,.5,2]){const flow=taylorGreen(nu,time),a=Math.exp(-2*nu*time),x=.4,y=.7;const grad=gradient(flow,x,y,.0001);check("Taylor-Green divergence "+time,grad.div,0,1e-10);check("Taylor-Green curl "+time,grad.curl,2*a*Math.sin(x)*Math.sin(y),1e-8);check("Taylor-Green energy "+time,energy(flow),.25*a*a,1e-12);}
 return {schema:"evercraft.vortex.analytic-benchmarks.v1",scope:"analytic fields only; no PDE solver or observed data",passed:tests.filter(t=>t.pass).length,total:tests.length,tests};
}

const report=runBenchmarks();
console.log(JSON.stringify(report,null,2));
if(report.passed!==report.total) process.exitCode=1;
