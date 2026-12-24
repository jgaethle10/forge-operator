// HYDRA-005: analytical reference flows, SI units; no CFD or geometry-specific treatment claim.
// Source: https://open.oregonstate.education/intermediate-fluid-mechanics/chapter/introduction-to-viscous-flows/
// Source: https://archive.nptel.ac.in/content/storage2/courses/112104118/lecture-14/14-4_forced_vortex_flow.htm
function pipe({diameterM,lengthM,flowM3s,density=998,viscosity=0.001002}){
 if(![diameterM,lengthM,density,viscosity].every(x=>Number.isFinite(x)&&x>0)||!Number.isFinite(flowM3s)||flowM3s<0)throw RangeError("invalid pipe inputs");
 const R=diameterM/2,A=Math.PI*R*R,U=flowM3s/A,Re=density*U*diameterM/viscosity;
 if(Re>=2000)return {status:"held_outside_laminar_reference",Re,meanVelocity:U,pressurePa:null};
 const pressurePa=128*viscosity*lengthM*flowM3s/(Math.PI*diameterM**4);
 return {status:"analytic_laminar_reference",Re,meanVelocity:U,centerVelocity:2*U,pressurePa,powerW:pressurePa*flowM3s,volumeM3:A*lengthM,residenceS:flowM3s===0?null:A*lengthM/flowM3s,wallShearPa:8*viscosity*U/diameterM,diameterM};
}

function velocityAt(p,x,y){
 if(p.status!=="analytic_laminar_reference"||![x,y].every(Number.isFinite))throw RangeError("invalid pipe reference");
 const r2=x*x+y*y,R=p.diameterM/2;return r2<=R*R?2*p.meanVelocity*(1-r2/(R*R)):null;
}

function integratePipe(p,n){
 if(!Number.isInteger(n)||n<2||n>2048||p.status!=="analytic_laminar_reference")throw RangeError("invalid radial mesh");
 const R=p.diameterM/2,dr=R/n;let q=0;
 for(let i=0;i<n;i++){const a=i*dr,b=(i+1)*dr,m=(a+b)/2;q+=velocityAt(p,m,0)*Math.PI*(b*b-a*a)}
 return q;
}

function rotation({radiusM,meanDepthM,vesselHeightM,omega,density=998,g=9.80665}){
 if(![radiusM,meanDepthM,vesselHeightM,density,g].every(x=>Number.isFinite(x)&&x>0)||!Number.isFinite(omega)||meanDepthM>=vesselHeightM)throw RangeError("invalid rotating vessel");
 const delta=omega**2*radiusM**2/(2*g),center=meanDepthM-delta/2,edge=meanDepthM+delta/2;
 if(center<=0||edge>=vesselHeightM)return {status:"held_dry_core_or_overflow",center,edge};
 return {status:"rigid_body_reference",radiusM,omega,g,density,meanDepthM,center,edge,surfaceRiseM:delta,vorticityZ:2*omega,radialPressurePa:density*omega**2*radiusM**2/2,edgeSpeedMps:Math.abs(omega)*radiusM,volumeM3:Math.PI*radiusM**2*meanDepthM};
}

function rotationAt(p,x,y,z){
 if(p.status!=="rigid_body_reference"||![x,y,z].every(Number.isFinite))throw RangeError("invalid rotation reference");
 const r2=x*x+y*y,surface=p.center+p.omega**2*r2/(2*p.g);
 if(r2>p.radiusM**2||z<0||z>surface)return null;
 return {u:-p.omega*y,v:p.omega*x,w:0,surface,gaugePressurePa:p.density*p.g*(surface-z)};
}

function integrateVolume(p,n){
 if(p.status!=="rigid_body_reference"||!Number.isInteger(n)||n<2||n>2048)throw RangeError("invalid radial mesh");
 let volume=0;const dr=p.radiusM/n;
 for(let i=0;i<n;i++){const a=i*dr,b=(i+1)*dr,m=(a+b)/2;volume+=(p.center+p.omega**2*m*m/(2*p.g))*Math.PI*(b*b-a*a)}
 return volume;
}

function proof(){
 const checks=[],check=(name,pass)=>{checks.push({name,pass:!!pass});if(!pass)throw Error(name)};
 const near=(a,b,tol=1e-9)=>Math.abs(a-b)<tol;
 const input={diameterM:0.02,lengthM:2,flowM3s:0.00002},p=pipe(input),p2=pipe({...input,diameterM:0.04});
 check("laminar reference classified",p.status==="analytic_laminar_reference"&&p.Re<2000);
 check("no slip wall",near(velocityAt(p,0.01,0),0));
 check("centerline twice bulk",near(velocityAt(p,0,0),2*p.meanVelocity));
 check("outside domain masked",velocityAt(p,0.011,0)===null);
 check("diameter fourth-power law",near(p.pressurePa/p2.pressurePa,16));
 check("Darcy-Weisbach laminar agrees",near(p.pressurePa,(64/p.Re)*(input.lengthM/input.diameterM)*998*p.meanVelocity**2/2));
 check("pressure work",near(p.powerW,p.pressurePa*input.flowM3s));
 check("zero flow control",pipe({...input,flowM3s:0}).pressurePa===0);
 check("turbulent case held",pipe({...input,flowM3s:0.001}).pressurePa===null);
 const qErrors=[8,16,32,64,128].map(n=>({n,relativeError:Math.abs(integratePipe(p,n)/input.flowM3s-1)}));
 check("pipe integration convergence",qErrors.every((r,i)=>!i||r.relativeError<qErrors[i-1].relativeError));
 check("pipe second-order convergence",near(qErrors[0].relativeError/qErrors[1].relativeError,4,1e-7));
 const rotInput={radiusM:0.1,meanDepthM:0.15,vesselHeightM:0.3,omega:10},r=rotation(rotInput),reverse=rotation({...rotInput,omega:-10});
 check("rigid rotation vorticity",r.vorticityZ===20&&reverse.vorticityZ===-20);
 check("rotation reversal preserves surface",near(r.surfaceRiseM,reverse.surfaceRiseM));
 check("radial pressure equals hydrostatic head",near(r.radialPressurePa,998*r.g*r.surfaceRiseM));
 check("surface gauge pressure zero",near(rotationAt(r,r.radiusM,0,r.edge).gaugePressurePa,0));
 check("axis zero velocity",near(rotationAt(r,0,0,0.05).v,0));
 check("zero rotation flat",near(rotation({...rotInput,omega:0}).surfaceRiseM,0));
 check("angular speed squared surface law",near(rotation({...rotInput,omega:5}).surfaceRiseM*4,r.surfaceRiseM));
 check("dry/overflow regime held",rotation({...rotInput,omega:100}).status==="held_dry_core_or_overflow");
 const vErrors=[8,16,32,64,128].map(n=>({n,relativeError:Math.abs(integrateVolume(r,n)/r.volumeM3-1)}));
 check("rotating volume convergence",vErrors.every((v,i)=>!i||v.relativeError<vErrors[i-1].relativeError));
 check("rotating volume converges to conserved value",vErrors.at(-1).relativeError<1e-5);
 const a=rotationAt(r,0.03,0.04,0.05);check("tangential flow orthogonal to radius",near(a.u*0.03+a.v*0.04,0));
 for(const [name,f] of [["invalid diameter",()=>pipe({...input,diameterM:0})],["invalid viscosity",()=>pipe({...input,viscosity:null})],["invalid rotation",()=>rotation({...rotInput,omega:Infinity})],["invalid mesh",()=>integratePipe(p,0)]]){let rejected=false;try{f()}catch(e){rejected=e instanceof RangeError}check(name,rejected)}
 return {checks,pipe:p,doubleDiameter:p2,rotation:r,qErrors,vErrors,classification:"analytic reference fields sampled in three dimensions; numerical quadrature convergence only; not CFD, actual vortex treatment, gas transfer or physical validation",decisionAuthority:false};
}
export {pipe,velocityAt,integratePipe,rotation,rotationAt,integrateVolume,proof};
if(typeof process!=='undefined'&&process.argv[1]?.endsWith('hydra-005-flow-reference.mjs')) console.log(JSON.stringify(proof(),null,2));
