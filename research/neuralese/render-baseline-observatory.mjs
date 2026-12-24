// Offline, retrospective report for owned neural representation receipts.
// No inference, external connections, raw vectors, or generated text in HTML.
const ORIGINAL="d7f1f753dcc1c360de72a1ddbf95687c6d574b8962b21eff75540db1be07c348";
const MODEL="183715c435899236895da3869489cc30ac241476b4971a20285b1a462818a5b4";
const WIDTH=1536,TOL=1e-10;
function check(x,m){if(!x)throw Error(m);}
function esc(x){return String(x).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function norm(v){let sum=0;for(const x of v)sum+=x*x;const n=Math.sqrt(sum);check(Number.isFinite(n)&&n>0,"invalid norm");return n;}
function cosine(a,b,na,nb){let dot=0;for(let k=0;k<a.length;k++)dot+=a[k]*b[k];return Math.max(-1,Math.min(1,dot/(na*nb)));}
function near(a,b){return typeof a==="number"&&Number.isFinite(a)&&Math.abs(a-b)<=TOL;}
function analyze(doc,hash){
  check(hash===ORIGINAL,"original receipt hash not recognized");
  check(doc.schema==="evercraft.gguf-logit-replay-canary.v1"&&doc.model_file_sha256===MODEL&&doc.binding==="0.3.38"&&doc.numpy==="2.5.5","measurement identity mismatch");
  check(doc.replay_width===WIDTH&&doc.runs?.length===3&&doc.same_token_sequence===true,"receipt shape mismatch");
  const runs=doc.runs.map((run,index)=>{
    check(Array.isArray(run.prefix_token_ids)&&run.prefix_token_ids.length>0&&run.observations?.length===16,"unexpected run shape");
    const v=[],n=[],metrics=[];
    for(let i=0;i<run.observations.length;i++){
      const o=run.observations[i],m=o.replay_metrics;
      check(o.index===i&&o.context_length===run.prefix_token_ids.length+i,"position mismatch");
      check(Number.isInteger(o.vocab_width)&&o.vocab_width>0&&Number.isInteger(o.selected_token)&&o.selected_token>=0&&o.selected_token<o.vocab_width&&o.selected_token===o.argmax_token,"token mismatch");
      check(Number.isFinite(o.entropy_nats)&&o.entropy_nats>=0&&o.entropy_nats<=Math.log(o.vocab_width)+1e-8&&Number.isFinite(o.argmax_probability)&&o.argmax_probability>0&&o.argmax_probability<=1,"invalid logits summary");
      const x=o.replay_vector;check(Array.isArray(x)&&x.length===WIDTH&&x.every(Number.isFinite),"invalid vector");
      const magnitude=norm(x),rms=magnitude/Math.sqrt(WIDTH);
      const c=i?cosine(v[i-1],x,n[i-1],magnitude):null;
      check(near(m?.rms,rms)&&(i?near(m.cosine,c):m.cosine===null),"metric readback mismatch");
      v.push(x);n.push(magnitude);metrics.push({step:i,entropy:o.entropy_nats,probability:o.argmax_probability,rms,cosine:c});
    }
    const recurrence=v.map((a,i)=>v.map((b,j)=>cosine(a,b,n[i],n[j])));
    return {name:index===0?"Arithmetic A":index===1?"Arithmetic A repeat":"Arithmetic B",metrics,recurrence};
  });
  const a=doc.runs[0],b=doc.runs[1];
  check(a.prompt===b.prompt&&a.prompt!==doc.runs[2].prompt&&JSON.stringify(a.prefix_token_ids)===JSON.stringify(b.prefix_token_ids),"repeat identity mismatch");
  check(a.observations.every((o,i)=>o.selected_token===b.observations[i].selected_token),"repeat token mismatch");
  const exact=a.observations.filter((o,i)=>o.replay_vector.every((v,j)=>v===b.observations[i].replay_vector[j])).length;
  const within=a.observations.filter((o,i)=>o.replay_vector.every((v,j)=>Math.abs(v-b.observations[i].replay_vector[j])<=1e-6+1e-5*Math.abs(b.observations[i].replay_vector[j]))).length;
  check(within===16&&doc.repeat_pairs===16&&doc.repeat_vector_matches===16,"repeat validation mismatch");
  return {schema:"evercraft.neuralese.retrospective-view.v1",receipt_sha256:hash,runs,positions:48,dimensions:WIDTH,repeat_exact:exact,repeat_within:within,
    limitations:["Retrospective arithmetic baseline, not the RC01 transition experiment.",
      "Separate causal replay vectors, not simultaneous hidden-state telemetry.",
      "Fixed schedule reproduced; full-prefix batching previously failed qualification.",
      "Recurrence is cosine similarity, not a decoded language or evidence of intent.",
      "No independent full-logit reconstruction from the stored summaries; no predictive or operational claim."]};
}
function series(run,key,min,max){
  const w=320,h=105,pad=24,span=max-min||1;
  const pts=run.metrics.map((m,i)=>m[key]===null?null:[pad+i*(w-2*pad)/(run.metrics.length-1),8+(max-m[key])*(h-28)/span]).filter(Boolean);
  const line=pts.map(p=>p.map(v=>v.toFixed(2)).join(",")).join(" ");
  return '<svg viewBox="0 0 320 105" role="img" aria-label="'+esc(key)+' by observation"><path d="M24 8V85H296" stroke="#9aadc6" fill="none"/><path d="M24 46H296" stroke="#3c516a" stroke-dasharray="3 4"/><polyline points="'+line+'" fill="none" stroke="#75e5d5" stroke-width="2.4"/>'+pts.map(p=>'<circle cx="'+p[0].toFixed(2)+'" cy="'+p[1].toFixed(2)+'" r="2" fill="#75e5d5"/>').join("")+'<text x="24" y="99" fill="#aabbd1" font-size="10">0</text><text x="296" y="99" fill="#aabbd1" font-size="10" text-anchor="end">15</text><text x="2" y="12" fill="#aabbd1" font-size="8">'+max.toFixed(2)+'</text><text x="2" y="85" fill="#aabbd1" font-size="8">'+min.toFixed(2)+'</text></svg>';
}
function heat(run){
  const cells=run.recurrence.flatMap((row,i)=>row.map((c,j)=>{
    const f=(c+1)/2,r=Math.round(20+74*f),g=Math.round(34+184*f),b=Math.round(67+126*f);
    return '<rect x="'+(24+j*14)+'" y="'+(12+i*14)+'" width="13.5" height="13.5" fill="rgb('+r+','+g+','+b+')"><title>'+i+' vs '+j+': '+c.toFixed(6)+'</title></rect>';
  })).join("");
  return '<svg viewBox="0 0 260 252" role="img" aria-label="Pairwise cosine recurrence, token observation indices 0 to 15">'+cells+'<text x="24" y="248" font-size="9" fill="#aabbd1">0</text><text x="248" y="248" text-anchor="end" font-size="9" fill="#aabbd1">15</text><text x="9" y="22" font-size="9" fill="#aabbd1">0</text><text x="4" y="236" font-size="9" fill="#aabbd1">15</text></svg>';
}
function html(report){
  const metrics=report.runs.flatMap(r=>r.metrics);
  const maxEntropy=Math.max(1,...metrics.map(m=>m.entropy)),maxRms=Math.max(1,...metrics.map(m=>m.rms));
  const body=report.runs.map(run=>'<section><h2>'+esc(run.name)+'</h2><div class="grid"><div><h3>Entropy · nats</h3>'+series(run,"entropy",0,maxEntropy)+'<h3>Selected probability</h3>'+series(run,"probability",0,1)+'<h3>RMS magnitude</h3>'+series(run,"rms",0,maxRms)+'<h3>Consecutive cosine</h3>'+series(run,"cosine",-1,1)+'</div><div><h3>Representation recurrence</h3>'+heat(run)+'<p>Cosine scale: −1 (dark navy) to +1 (bright teal). Diagonal = self-similarity. Both axes are observation indices.</p></div></div></section>').join("");
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><title>Neuralese Observatory | Private baseline</title><style>body{background:#0b1424;color:#e6f0fd;font:15px system-ui;margin:0 auto;padding:24px;max-width:1100px}header,section{background:#142239;border:1px solid #344966;border-radius:12px;padding:20px;margin:16px 0}h1,h2,h3{margin:10px 0}h3{font-size:14px;color:#b3d7e6}.grid{display:grid;grid-template-columns:1fr 1fr;gap:24px}svg{display:block;width:100%;max-width:500px}p,li{color:#b5c5da;line-height:1.6}code{overflow-wrap:anywhere}small{color:#75e5d5}@media(max-width:650px){.grid{grid-template-columns:1fr}}</style></head><body><header><small>PRIVATE · RETROSPECTIVE · OWNED MODEL</small><h1>Neuralese Observatory</h1><p>48 observations · 1,536 dimensions · 16 repeated pairs within tolerance. Same scales across runs; no time or prediction claim.</p><p>Receipt: <code>'+esc(report.receipt_sha256)+'</code></p></header>'+body+'<section><h2>Interpretation limits</h2><ul>'+report.limitations.map(x=>'<li>'+esc(x)+'</li>').join("")+'</ul></section></body></html>';
}
function selfTest(){
  const make=()=>{
    const runs=Array.from({length:3},(_,r)=>({prompt:r<2?"a":"b",prefix_token_ids:[1],
      observations:Array.from({length:16},(_,i)=>({index:i,context_length:i+1,vocab_width:4,selected_token:2,argmax_token:2,entropy_nats:.5,argmax_probability:.8,replay_vector:Array(WIDTH).fill(1),replay_metrics:{rms:1,cosine:i?1:null}}))}));
    return {schema:"evercraft.gguf-logit-replay-canary.v1",model_file_sha256:MODEL,binding:"0.3.38",numpy:"2.5.5",replay_width:WIDTH,same_token_sequence:true,repeat_pairs:16,repeat_vector_matches:16,runs};
  };
  let passed=0;
  const test=f=>{f();passed++;};
  const reject=f=>{let caught=false;try{f()}catch{caught=true;}check(caught,"expected rejection");};
  test(()=>{const r=analyze(make(),ORIGINAL);check(r.positions===48&&r.repeat_exact===16,"coverage");});
  test(()=>{const r=analyze(make(),ORIGINAL);check(r.runs[0].recurrence.length===16&&r.runs[0].recurrence.every(row=>row.length===16&&row.every(x=>near(x,1))),"recurrence");});
  test(()=>reject(()=>analyze(make(),"0".repeat(64))));
  test(()=>{const d=make();d.runs[0].observations[0].replay_vector[0]=NaN;reject(()=>analyze(d,ORIGINAL));});
  test(()=>{const d=make();d.runs[0].observations[0].replay_metrics.rms=2;reject(()=>analyze(d,ORIGINAL));});
  test(()=>{const d=make();d.runs[0].observations[1].context_length=99;reject(()=>analyze(d,ORIGINAL));});
  test(()=>{const d=make();d.runs[0].observations[0].selected_token=3;reject(()=>analyze(d,ORIGINAL));});
  test(()=>{const d=make();d.runs[0].observations[1].replay_metrics.cosine=0;reject(()=>analyze(d,ORIGINAL));});
  test(()=>{const h=html(analyze(make(),ORIGINAL));check(h.includes("Representation recurrence")&&!h.includes("replay_vector")&&!h.includes("<script")&&!h.includes("https://"),"private static view");});
  test(()=>{const r=analyze(make(),ORIGINAL);r.runs[0].name="<script>alert(1)</script>";check(!html(r).includes("<script>")&&html(r).includes("&lt;script&gt;"),"escaped text");});
  return {passed,total:10};
}

import fs from "node:fs";
import crypto from "node:crypto";
const [mode,...args]=process.argv.slice(2);
if(mode==="--self-test"){console.log(JSON.stringify(selfTest()));}
else if(mode==="render"&&args.length===2){
  const [input,output]=args;
  const fd=fs.openSync(input,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  let raw;
  try{const st=fs.fstatSync(fd);check(st.isFile()&&st.size<=32*1024*1024,"unsafe source");raw=fs.readFileSync(fd);check(raw.length<=32*1024*1024,"oversized source");}finally{fs.closeSync(fd);}
  const sha=crypto.createHash("sha256").update(raw).digest("hex");
  const report=analyze(JSON.parse(raw),sha),rendered=html(report);
  fs.writeFileSync(output,rendered,{flag:"wx",mode:0o600});
  console.log(JSON.stringify({status:"private_retrospective_report",receipt_sha256:sha,html_sha256:crypto.createHash("sha256").update(rendered).digest("hex"),positions:report.positions,dimensions:report.dimensions,repeat_exact:report.repeat_exact,repeat_within:report.repeat_within,prediction_status:"not_evaluated"},null,2));
}else throw Error("usage: --self-test | render original-neural-receipt.json new-private-report.html");
