// TEMPORAL-002: synthetic-only deterministic evidence kernel.
// Integer day offsets; end exclusive. No network, medical data or runtime authority.
"use strict";
const key = r => JSON.stringify([r.s,r.p,r.o,r.context]);
const int = Number.isSafeInteger;
function validate(rows){
  if(!Array.isArray(rows)) throw Error("rows required");
  const ids=new Map();
  for(const r of rows){
    if(!r || !["id","s","p","o","context","source"].every(k=>typeof r[k]==="string"&&r[k].length>0) ||
       !r.source.startsWith("synthetic:") || ![1,-1].includes(r.polarity) ||
       !int(r.known) || !int(r.startMin) || !int(r.startMax) || r.startMin>r.startMax ||
       !((r.endMin===null && r.endMax===null) ||
         (int(r.endMin)&&int(r.endMax)&&r.startMax<r.endMin&&r.endMin<=r.endMax)) ||
       ids.has(r.id)) throw Error("invalid or duplicate assertion");
    ids.set(r.id,r);
  }
  for(const r of rows) if(r.revises!=null){
    const prev=ids.get(r.revises);
    if(!prev || key(prev)!==key(r) || prev.known>=r.known) throw Error("invalid revision");
  }
  return rows;
}
function validity(r,t){
  if(t<r.startMin || (r.endMax!==null && t>=r.endMax)) return 0;
  return t>=r.startMax && (r.endMin===null || t<r.endMin)?2:1;
}
function snapshot(rows,t,cutoff,mode="bitemporal"){
  validate(rows);
  if(!int(t)||!int(cutoff)||!["static","valid","bitemporal"].includes(mode)) throw Error("invalid query");
  const candidates=rows.filter(r=>mode!=="bitemporal"||r.known<=cutoff)
    .map(r=>({r,v:mode==="static"?2:validity(r,t)})).filter(x=>x.v);
  // Only explicit revisions suppress, scoped to the revision's applicable interval.
  const suppression=new Map();
  if(mode!=="static") for(const {r,v} of candidates) if(r.revises!=null)
    suppression.set(r.revises,Math.max(v,suppression.get(r.revises)||0));
  return candidates.filter(x=>suppression.get(x.r.id)!==2)
    .map(x=>({r:x.r,v:suppression.get(x.r.id)===1?1:x.v}))
    .sort((a,b)=>a.r.id<b.r.id?-1:a.r.id>b.r.id?1:0);
}
function answerFrom(snap,k){
  const selected=snap.filter(x=>key(x.r)===k);
  const definite=new Set(selected.filter(x=>x.v===2).map(x=>x.r.polarity));
  const possible=new Set(selected.map(x=>x.r.polarity));
  let state="unknown";
  if(definite.size===2) state="conflict";
  else if(definite.size===1 && possible.size===1) state=definite.has(1)?"supported":"opposed";
  else if(possible.size) state="uncertain";
  return {state,evidence:selected.map(x=>({id:x.r.id,source:x.r.source,known:x.r.known,certainty:x.v===2?"definite":"possible"}))};
}
function answer(rows,t,cutoff,s,p,o,context,mode="bitemporal"){
  return answerFrom(snapshot(rows,t,cutoff,mode),JSON.stringify([s,p,o,context]));
}
function path(rows,t,cutoff,edges,context){
  if(!Array.isArray(edges)||edges.length===0||edges.some((e,i)=>!Array.isArray(e)||e.length!==3||(i&&edges[i-1][2]!==e[0]))) throw Error("invalid path");
  const snap=snapshot(rows,t,cutoff);
  const answers=edges.map(([s,p,o])=>answerFrom(snap,JSON.stringify([s,p,o,context])));
  // Path support is conjunctive evidence, not causal inference or a new assertion.
  return {supported:answers.every(a=>a.state==="supported"),answers};
}
function selfTest(){
  let checks=0;
  const eq=(actual,expected,label)=>{checks++;if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error(label+": "+JSON.stringify(actual)+" != "+JSON.stringify(expected));};
  const reject=(f,label)=>{let threw=false;try{f();}catch{threw=true;}eq(threw,true,label);};
  const claim=(id,patch={})=>({id,s:"X",p:"linked",o:"Y",context:"A",polarity:1,startMin:0,startMax:0,endMin:null,endMax:null,known:1,source:"synthetic:"+id,...patch});
  const state=(rows,t,c,mode)=>answer(rows,t,c,"X","linked","Y","A",mode).state;
  const a=claim("a"),b=claim("b",{known:5,polarity:-1,revises:"a"}),c=claim("c",{known:7});
  eq(state([a,b,c],2,0),"unknown","future evidence");
  eq(state([a,b,c],2,3),"supported","historical");
  eq(state([a,b,c],2,5),"opposed","revision");
  eq(state([a,b,c],2,7),"conflict","conflict");
  eq(state([a,claim("other",{context:"B",polarity:-1})],2,7),"supported","context");
  eq(state([a,claim("maybe",{known:2,startMin:1,startMax:4,polarity:-1})],2,7),"uncertain","possible conflict");
  eq(state([claim("maybe",{startMin:1,startMax:4})],2,7),"uncertain","uncertain start");
  eq(state([claim("end",{endMin:3,endMax:5})],3,7),"uncertain","uncertain end");
  eq(state([claim("end",{endMin:3,endMax:5})],5,7),"unknown","exclusive end");
  eq(state([a,claim("rev",{known:2,polarity:-1,startMin:1,startMax:4,revises:"a"})],2,7),"uncertain","uncertain revision");
  reject(()=>validate([a,a]),"duplicate");
  reject(()=>validate([a,claim("bad",{known:2,revises:"a",context:"B"})]),"cross context revision");
  reject(()=>validate([a,claim("bad",{known:0,revises:"a"})]),"backwards revision");
  reject(()=>validate([claim("bad",{endMin:0,endMax:0})]),"bad interval");
  reject(()=>validate([claim("bad",{source:"unknown"})]),"source gate");
  const yz=claim("yz",{s:"Y",o:"Z",startMin:4,startMax:4});
  const edges=[["X","linked","Y"],["Y","linked","Z"]];
  eq(path([a,yz],3,9,edges,"A").supported,false,"path disjoint");
  eq(path([a,yz],4,9,edges,"A").supported,true,"path overlap");
  eq(path([a,yz,claim("neg",{s:"Y",o:"Z",polarity:-1,known:2})],4,9,edges,"A").supported,false,"conflicting path");
  reject(()=>path([a],2,9,[["X","linked","Y"],["Q","linked","Z"]],"A"),"disconnected path");
  // Controlled sweep, not independently labeled or a clinical benchmark.
  const totals={cases:0,static:0,valid:0,bitemporal:0};
  for(let i=0;i<128;i++){
    const shift=i*11, t=shift+2, early=shift+3;
    const base=claim("base",{startMin:shift,startMax:shift,endMin:shift+6,endMax:shift+6,known:shift+1});
    const future=claim("future",{startMin:shift,startMax:shift,endMin:shift+6,endMax:shift+6,known:shift+5,polarity:-1,revises:"base"});
    const rows=[base,future];
    const scenarios=[[t,shift,"unknown"],[t,early,"supported"],[t,shift+5,"opposed"],[shift+6,shift+5,"unknown"]];
    for(const [day,cutoff,expected] of scenarios){
      totals.cases++;
      for(const mode of ["static","valid","bitemporal"]) if(state(rows,day,cutoff,mode)===expected) totals[mode]++;
      eq(state(rows,day,cutoff),expected,"controlled answer");
      const ans=answer(rows,day,cutoff,"X","linked","Y","A");
      eq(ans.evidence.every(e=>e.known<=cutoff),true,"no future evidence");
      eq(answer([...rows].reverse(),day,cutoff,"X","linked","Y","A"),ans,"permutation");
    }
  }
  return {checks,totals,scope:"synthetic controlled sweep; not independent validation; no biomedical data or learned embeddings"};
}
module.exports={validate,validity,snapshot,answer,path,selfTest};
if(typeof require!=="undefined" && require.main===module) console.log(JSON.stringify(selfTest(),null,2));
