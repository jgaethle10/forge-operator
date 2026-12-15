// Retrospective feature identity overlap and cross-study descriptive transfer.
// Node 20+. Usage: node rr7-transfer.mjs sensitivity-dir contrasts-dir
import {readFile,writeFile,mkdtemp} from "node:fs/promises";
import {join} from "node:path";
import {createHash} from "node:crypto";
function candidates(pairs){
 const maps=pairs.map(([a,b])=>[new Map(a.map(x=>[x.feature,x])),new Map(b.map(x=>[x.feature,x]))]);
 const all=new Set(maps.flatMap(p=>[...p[0].keys(),...p[1].keys()]));
 const strata=maps.map(([a,b])=>({common:[...a.keys()].filter(g=>b.has(g)).length,both_stable:[...a].filter(([g,x])=>x.stableBoth&&b.get(g)?.stableBoth).length,both_stable_same_direction:[...a].filter(([g,x])=>x.stableBoth&&b.get(g)?.stableBoth&&Math.sign(x.fw)===Math.sign(b.get(g).fw)).length}));
 const rows=[];
 for(const g of all){
  let available=0,up=0,down=0,normalizationConflict=0;
  for(const [a,b] of maps){const x=a.get(g),y=b.get(g);if(!x||!y)continue;available++;if(x.stableBoth&&y.stableBoth){if(Math.sign(x.fw)!==Math.sign(y.fw)){normalizationConflict++;continue;}if(x.fw>0)up++;else if(x.fw<0)down++;}}
  rows.push({feature:g,available,up,down,normalizationConflict});
 }
 return {strata,rows};
}
function transfer(rows,records){
 const map=new Map(records);const out={total:rows.length,covered:0,same:0,opposite:0,zero:0,same_ge_0_5:0,opposite_ge_0_5:0};
 for(const r of rows){if(!map.has(r.feature))continue;out.covered++;const x=map.get(r.feature),dir=r.up>r.down?1:-1;if(!x)out.zero++;else if(Math.sign(x)===dir){out.same++;if(Math.abs(x)>=0.5)out.same_ge_0_5++;}else{out.opposite++;if(Math.abs(x)>=0.5)out.opposite_ge_0_5++;}}
 out.agreement_nonzero=out.same+out.opposite?out.same/(out.same+out.opposite):null;return out;
}
process.umask(0o077);
const [sens,con]=process.argv.slice(2);if(!sens||!con)throw Error("two run directories required");
const sh={
"C3H-25-logcpm.json":"e3ea34d9dab71ec16f6c880407c70efb87d25e2867059ddb716e92e91b27a092",
"C3H-25-median-centered.json":"ef938fb2b4308d252e230aa31664bf3924974f371ea1d1bcae61a6f2f7440dd9",
"C3H-75-logcpm.json":"91f1694dd514d9f9f5a16748974b9b80327d29aa6586dc11f1584e584434b661",
"C3H-75-median-centered.json":"281c6d8889d76e802e8215d83704924da67d15159df7bdd63816d2978b7cd844",
"C57-25-logcpm.json":"604b9b91b64bde3d07d50376c55fa7890bbc209ccbfc0e653cc4228d6d89c1c4",
"C57-25-median-centered.json":"4a82ebffccb288edc81d82e3aaae440f8502a69c61dff504f35daf9e46455db0",
"C57-75-logcpm.json":"a413d4f51b6f61a1094c9cf646ea78fdc830a5bf367dc63bb8ea36a27a5d4de8",
"C57-75-median-centered.json":"bc6c27360397fe26fefde88b9346ab156efc463d786b2b98d80609cd28f13e9b"};
const ch={
"OSD-102-flight-ground.json":"54eab8065e03f94d645b89cda4061b5d3178be3ead809e495784bcc6845aec7e",
"OSD-163-flight-ground.json":"8145f54fd1e961347637f06b2925bbbd596d6b6a36402ffdf598c43e15c5f641",
"MHU3-kidney-WT.json":"3f81448dfb4053d1490b16520e857845daa1e0679803d204fb50c5af42f367bf",
"MHU3-kidney-KO.json":"6487420e361bca0d48961eccc881eea9e23d873cdb4d7a37de60a56972427bac"};
async function read(root,name,hash){const b=await readFile(join(root,name));if(createHash("sha256").update(b).digest("hex")!==hash)throw Error("hash mismatch: "+name);return JSON.parse(b);}
const labels=["C3H-25","C3H-75","C57-25","C57-75"];
const pairs=[];
for(const label of labels){
 const pair=[];
 for(const norm of ["logcpm","median-centered"]){
 const name=label+"-"+norm+".json",rows=await read(sens,name,sh[name]);
 if(!Array.isArray(rows)||!rows.length||rows.some(r=>typeof r.feature!=="string"||!Number.isFinite(r.fw)||!Number.isFinite(r.fo)||typeof r.stableBoth!=="boolean"||(r.stableBoth&&(!r.fw||Math.sign(r.fw)!==Math.sign(r.fo)||Math.abs(r.fw)<0.5||Math.abs(r.fo)<0.5)))||new Set(rows.map(r=>r.feature)).size!==rows.length)throw Error("invalid sensitivity rows");
 pair.push(rows);
 }
 if(pair[0].length!==pair[1].length||pair[0].some((r,i)=>r.feature!==pair[1][i].feature))throw Error("normalization universe mismatch");
 pairs.push(pair);
}
const result=candidates(pairs),full=result.rows.filter(r=>r.available===4);
const tiers=[1,2,3,4].map(k=>({k,rows:full.filter(r=>r.normalizationConflict===0&&(r.up===0||r.down===0)&&Math.max(r.up,r.down)>=k)}));
const transferResults=[];
for(const [name,hash] of Object.entries(ch)){
 const x=await read(con,name,hash),r=x.records;
 if(!Array.isArray(r)||r.some(a=>!Array.isArray(a)||a.length!==2||typeof a[0]!=="string"||!Number.isFinite(a[1]))||new Set(r.map(a=>a[0])).size!==r.length)throw Error("invalid transfer records");
 transferResults.push({name,tiers:tiers.map(t=>({k:t.k,...transfer(t.rows,r)}))});
}
const out=await mkdtemp(join(sens,"transfer-"));
const raw=JSON.stringify({feature_rows:result.rows,tiers})+"\n";await writeFile(join(out,"feature-overlap.json"),raw,{flag:"wx",mode:0o600});
const summary={status:"RETROSPECTIVE_EXPLORATORY_ONLY",verified_input_files:12,strata:result.strata.map((s,i)=>({name:labels[i],...s})),union_features:result.rows.length,all_four_strata_features:full.length,tiers:tiers.map(t=>({k:t.k,total:t.rows.length,up:t.rows.filter(r=>r.up>0).length,down:t.rows.filter(r=>r.down>0).length})),transfer:transferResults,feature_overlap_sha256:createHash("sha256").update(raw).digest("hex"),limitations:["Tiers nested, not independent; require availability in all four strata and no opposing stable sign or normalization conflict","Already examined global results from transfer datasets; this is not independent confirmation","Exact feature IDs only; no annotation harmonization or formal inference","Transfer contrasts use prior logCPM method; no equivalence to median-centered method","No statistical significance, organ specificity, or causal claims; empty tiers are valid negative results"]};
await writeFile(join(out,"transfer-summary.json"),JSON.stringify(summary,null,2)+"\n",{flag:"wx",mode:0o600});
console.log(JSON.stringify(summary,null,2));console.log("OUTPUT="+out);
