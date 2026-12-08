import {response} from "./localization.mjs";
function dot(a,b){return a.reduce((s,x,i)=>s+x*b[i],0)}
function norm(a){return Math.sqrt(dot(a,a))}
function sub(a,b){return a.map((v,i)=>v-b[i])}
function features(r,contact=Array(8).fill(0)){const a=[];for(let i=0;i<7;i++)for(let j=i+1;j<7;j++)a.push(r.matrix[i][j]+contact[7]);return a}
function baseline(n,kind){return Float64Array.from({length:n*n},(_,i)=>kind==="heterogeneous"?1+.25*Math.sin((i%n)*.91)+.2*Math.cos(Math.floor(i/n)*1.13):1)}
function sample(a,n,defects=[],scale=1,gradient=0){const b=a.map((v,i)=>v*scale*(1+gradient*(2*(i%n)/(n-1)-1)));for(const [x,y,s] of defects)b[y*n+x]*=s;return b}
function orthogonalize(columns){const q=[];for(const c of columns){let x=c.slice();for(const b of q){const k=dot(x,b);x=x.map((v,i)=>v-k*b[i])}const m=norm(x);if(m>1e-10)q.push(x.map(v=>v/m))}return q}
function project(v,q){let x=v.slice();for(const b of q){const k=dot(x,b);x=x.map((v,i)=>v-k*b[i])}return x}
function dictionary(a,n){const b=features(response(a,n)),q=orthogonalize([b,b.map(()=>1)]),entries=[];for(let y=1;y<n-1;y++)for(let x=1;x<n-1;x++){const raw=sub(features(response(sample(a,n,[[x,y,.4]]),n)),b);entries.push({x,y,raw,clean:project(raw,q)})}return {b,q,entries}}
function classify(d,obs,sigma,compensate){const raw=sub(obs,d.b),v=compensate?project(raw,d.q):raw,m=norm(v),floor=4*sigma*Math.sqrt(v.length);if(m<=Math.max(1e-10,floor))return {status:"no_resolved_change",signal:m};const ranks=d.entries.map(e=>{const t=compensate?e.clean:e.raw,k=Math.max(0,dot(v,t)/dot(t,t));return {x:e.x,y:e.y,k,error:norm(v.map((z,i)=>z-k*t[i]))/m}}).sort((a,b)=>a.error-b.error);const best=ranks[0],margin=ranks[1].error-best.error;return {status:best.error>.30||best.k>3?"hold_mismatch":margin<.025?"hold_ambiguous":"candidate",best,margin,signal:m}}
function noise(a,seed,sigma){let s=seed>>>0;return a.map(v=>{s=(Math.imul(1664525,s)+1013904223)>>>0;return v+sigma*Math.sqrt(12)*(s/4294967296-.5)})}
function run(forward=response){const n=9,rows=[],checks=[],ok=(name,v)=>checks.push([name,!!v]);for(const kind of ["uniform","heterogeneous"]){const a=baseline(n,kind),d=dictionary(a,n),b=features(forward(a,n));ok(kind+" 49 templates",d.entries.length===49);ok(kind+" nuisance rank 2",d.q.length===2);ok(kind+" uniform scale removed",norm(project(sub(features(forward(sample(a,n,[],.87),n)),b),d.q))<1e-9);ok(kind+" reference contact removed",norm(project(sub(features(forward(a,n),[0,0,0,0,0,0,0,.07]),b),d.q))<1e-9);ok(kind+" individual drive contact omitted",norm(sub(features(forward(a,n),[.3,0,0,0,0,0,0,0]),b))<1e-12);
const scenario=(type,defects,scale,contact,gradient,sigma,seed)=>{const c=Array(8).fill(0);c[7]=contact;const raw=features(forward(sample(a,n,defects,scale,gradient),n),c),obs=noise(raw,seed,sigma);rows.push({kind,type,defects,scale,contact,gradient,sigma,seed,plain:classify(d,obs,sigma,false),compensated:classify(d,obs,sigma,true)})};
for(const [x,y] of [[2,2],[4,4],[6,6],[2,6],[6,2],[3,5],[5,3],[1,4],[7,4]])for(const severity of [.25,.65])for(const drift of [1,.88])scenario("single",[[x,y,severity]],drift,.04,0,.0005,1000+x+10*y+Math.round(severity*100));
for(const scale of [.85,1,1.12])for(const c of [0,.06])scenario("nuisance-only",[],scale,c,0,.0005,99);
for(const g of [-.15,.15])scenario("gradient-only",[],1,.03,g,.0005,90);
scenario("double",[[2,2,.3],[6,6,.3]],.9,.04,0,.0005,87);
scenario("weak",[[4,4,.95]],.9,.04,0,.001,88);
}
return {schema:"evercraft.geo.nuisance-validation.v1",n,channels:21,assumptions:"ideal resistor grid; known baseline, same forward model; off-diagonal reference-contact common offset only; no physical temperature calibration",gates:{relativeError:.30,margin:.025,maxAmplitude:3,noiseFloor:4},checks,rows}}
export {features,baseline,sample,dictionary,classify,noise,run};
