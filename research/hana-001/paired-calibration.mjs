// HANA-002 synthetic-only calibration. No human data or clinical inference.
// Block flips require joint exchangeability under the null and independent blocks.
function seededRng(seed){
 if(!Number.isInteger(seed)||seed<1||seed>4294967295)throw Error("seed_invalid");
 let x=seed>>>0;return ()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/4294967296;};
}

function distance(p,a,b){
 const valid=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
 if(![p,a,b].every(valid))throw Error("invalid_xyz");
 const u=b.map((x,i)=>x-a[i]),v=p.map((x,i)=>x-a[i]),n=u.reduce((s,x)=>s+x*x,0);
 if(!Number.isFinite(n)||n===0)throw Error("invalid_segment");
 const t=Math.max(0,Math.min(1,u.reduce((s,x,i)=>s+x*v[i],0)/n));
 return Math.hypot(...v.map((x,i)=>x-t*u[i]));
}

function pairedTest(rows,{seed=31,permutations=1023}={}){
 if(!Array.isArray(rows)||rows.length<2||!Number.isSafeInteger(permutations)||permutations<99||permutations>100000)throw Error("design_invalid");
 const seen=new Set(), groups=new Map();
 for(const r of rows){
 if(!r||typeof r.pairId!=="string"||!r.pairId||seen.has(r.pairId)||typeof r.block!=="string"||!r.block||r.frame!=="synthetic-mm-v1"||r.coverage!==true||r.matched!==true||![r.target,r.control].every(x=>Number.isFinite(x)&&x>=0))throw Error("pair_invalid");
 seen.add(r.pairId);groups.set(r.block,(groups.get(r.block)||0)+r.control-r.target);
 }
 const d=[...groups.values()];if(d.length<2)throw Error("independent_blocks_missing");
 const sum=d.reduce((s,x)=>s+x,0), rng=seededRng(seed);let ge=0;
 for(let b=0;b<permutations;b++){let z=0;for(const x of d)z+=rng()<.5?x:-x;if(z>=sum-1e-12)ge++;}
 return {pairs:rows.length,blocks:d.length,effect_mm:sum/rows.length,p:(1+ge)/(1+permutations)};
}

function simulate({trials=400,pairs=24,seed=20261204,permutations=1023}={}){
 const rng=seededRng(seed), modes=["null","shift","confounded_matched","confounded_unmatched"],out={};
 const a=[0,0,0],b=[100,0,0];
 for(const mode of modes){
 let reject=0,effects=0;
 for(let t=0;t<trials;t++){
 const rows=[];
 for(let i=0;i<pairs;i++){
 const base=mode.startsWith("confounded")?2:8;
 const y=base+4*rng(),c=(mode==="confounded_unmatched"?8:base)+4*rng(),shift=mode==="shift"?1.5:0;
 const x=10+80*rng();
 rows.push({pairId:String(i),block:String(i),frame:"synthetic-mm-v1",coverage:true,matched:mode!=="confounded_unmatched",target:distance([x,y-shift,0],a,b),control:distance([x,c,0],a,b)});
 }
 // Deliberately bypass the matching guard ONLY for the labeled invalid-design demonstration.
 const tested=mode==="confounded_unmatched"?rows.map(r=>({...r,matched:true})):rows;
 const r=pairedTest(tested,{seed:1+Math.floor(rng()*4294967294),permutations});reject+=Number(r.p<=.05);effects+=r.effect_mm;
 }
 out[mode]={trials,rejections:reject,rejection_rate:reject/trials,mean_effect_mm:effects/trials,valid_design:mode!=="confounded_unmatched"};
 }
 return {schema:"evercraft.hana.synthetic-calibration.v1",seed,pairs,permutations,alpha:.05,scenarios:out,anatomical_data_used:false};
}

function checks(){
 let n=0;const ok=(v)=>{if(!v)throw Error("check_failed");n++};
 const base={pairId:"a",block:"a",frame:"synthetic-mm-v1",coverage:true,matched:true,target:1,control:2};
 const rows=[base,{...base,pairId:"b",block:"b"}];
 const bad=fn=>{try{fn();return false}catch{return true}};
 ok(distance([2,3,0],[0,0,0],[1,0,0])===Math.sqrt(10));
 ok(bad(()=>distance([1,1,0],[0,0,0],[0,0,0])));
 ok(bad(()=>pairedTest([base,base])));
 ok(bad(()=>pairedTest([base,{...rows[1],frame:"wrong"}])));
 ok(bad(()=>pairedTest([base,{...rows[1],coverage:false}])));
 ok(bad(()=>pairedTest([base,{...rows[1],matched:false}])));
 ok(bad(()=>pairedTest([base,{...rows[1],block:"a"}])));
 ok(pairedTest(rows.map(r=>({...r,control:r.target}))).p===1);
 ok(JSON.stringify(pairedTest(rows))===JSON.stringify(pairedTest(rows)));
 return n;
}

console.log(JSON.stringify({checks:checks(),...simulate()},null,2));
