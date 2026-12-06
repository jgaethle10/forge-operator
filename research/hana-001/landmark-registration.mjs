// HANA-003: three-point proper rigid landmark transform, with held-out residual and out-of-plane gate. No automatic tolerance choice or clinical use.
function registerLandmarks(input){
 const {sourceFrame,targetFrame,units,fit,holdout,maxErrorMm}=input??{};
 const fail=x=>{throw Error(x)},xyz=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite),sub=(a,b)=>a.map((x,i)=>x-b[i]),dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0),norm=a=>Math.hypot(...a),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],unit=a=>{let n=norm(a);if(n<1e-8||!Number.isFinite(n))fail("degenerate_basis");return a.map(x=>x/n)};
 if(units!=="mm"||typeof sourceFrame!=="string"||!sourceFrame||typeof targetFrame!=="string"||!targetFrame||sourceFrame===targetFrame||!Number.isFinite(maxErrorMm)||maxErrorMm<=0||!Array.isArray(fit)||fit.length!==3||!Array.isArray(holdout)||holdout.length<2)fail("invalid_design");
 const ids=new Set();
 for(const r of [...fit,...holdout]){
 if(typeof r?.id!=="string"||!r.id||ids.has(r.id)||!xyz(r.source)||!xyz(r.target))fail("invalid_landmark");
 ids.add(r.id);
 }
 function basis(rows,key){
 const [o,p,q]=rows.map(r=>r[key]);const u=unit(sub(p,o)),v0=sub(q,o),w=unit(cross(u,v0)),v=cross(w,u);
 if(norm(cross(u,unit(v0)))<.05)fail("near_collinear");
 return {o,axes:[u,v,w]};
 }
 const s=basis(fit,"source"),t=basis(fit,"target");
 // At least one holdout must be materially off the fit plane in both frames.
 if(!holdout.some(r=>Math.abs(dot(sub(r.source,s.o),s.axes[2]))>maxErrorMm&&Math.abs(dot(sub(r.target,t.o),t.axes[2]))>maxErrorMm))fail("off_plane_holdout_missing");
 const rotation=t.axes[0].map((_,i)=>s.axes[0].map((__,j)=>t.axes.reduce((a,v,k)=>a+v[i]*s.axes[k][j],0)));
 const apply=p=>rotation.map((row,i)=>dot(row,sub(p,s.o))+t.o[i]);
 const errors=rows=>rows.map(r=>({id:r.id,error_mm:norm(sub(apply(r.source),r.target))}));
 const fitErrors=errors(fit),holdoutErrors=errors(holdout),max=Math.max(...fitErrors.concat(holdoutErrors).map(r=>r.error_mm));
 const rms=Math.sqrt(holdoutErrors.reduce((a,r)=>a+r.error_mm**2,0)/holdoutErrors.length);
 return {sourceFrame,targetFrame,units,rotation,translation:t.o.map((x,i)=>x-dot(rotation[i],s.o)),fitErrors,holdoutErrors,holdoutRmsMm:rms,maxErrorMm:max,thresholdMm:maxErrorMm,accepted:max<=maxErrorMm,validation:"landmark residual only; no tissue coverage or clinical validity"};
}

function registrationChecks(){
 const points=[[0,0,0],[10,0,0],[0,10,0],[0,0,10],[3,4,5]];
 const transform=([x,y,z])=>[-y+20,x+30,z+40];
 const rows=points.map((source,i)=>({id:String(i),source,target:transform(source)}));
 const base={sourceFrame:"fixture-a",targetFrame:"fixture-b",units:"mm",fit:rows.slice(0,3),holdout:rows.slice(3),maxErrorMm:.1};
 let passed=0;const ok=x=>{if(!x)throw Error("test_failure");passed++};
 const bad=x=>{try{registerLandmarks(x);return false}catch{return true}};
 const result=registerLandmarks(base);
 ok(result.accepted&&result.holdoutRmsMm<1e-10);
 ok(result.translation.every((v,i)=>Math.abs(v-[20,30,40][i])<1e-10));
 ok(!registerLandmarks({...base,holdout:base.holdout.map(r=>({...r,target:r.target.map(x=>x+3)}))}).accepted);
 ok(!registerLandmarks({...base,fit:base.fit.map(r=>({...r,target:r.target.map(x=>x*2)})),holdout:base.holdout.map(r=>({...r,target:r.target.map(x=>x*2)}))}).accepted);
 ok(!registerLandmarks({...base,fit:rows.slice(0,3).map(r=>({...r,target:[r.target[0],r.target[1],-r.target[2]]})),holdout:rows.slice(3).map(r=>({...r,target:[r.target[0],r.target[1],-r.target[2]]}))}).accepted);
 ok(bad({...base,units:"m"}));
 ok(bad({...base,holdout:[rows[0],rows[4]]}));
 ok(bad({...base,fit:[rows[0],rows[1],{...rows[2],source:[20,0,0]}]}));
 ok(bad({...base,holdout:rows.slice(3).map(r=>({...r,source:[r.source[0],r.source[1],0]}))}));
 ok(bad({...base,maxErrorMm:0}));
 return {passed,synthetic:true,exact_transform:result,real_anatomy_used:false};
}

export {registerLandmarks,registrationChecks};
