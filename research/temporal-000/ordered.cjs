"use strict";
// Bounded ordered evidence witnesses, not causal inference or clinical advice.
const {answer,validate}=require("./kernel.cjs");
function ordered(rows,steps,cutoff){
  validate(rows);
  if(!Number.isSafeInteger(cutoff)||!Array.isArray(steps)||steps.length<1||steps.length>12)throw Error("query bounds");
  for(const [i,s] of steps.entries()){
    if(!s||!["s","p","o","context"].every(k=>typeof s[k]==="string"&&s[k])||
      !Number.isSafeInteger(s.from)||!Number.isSafeInteger(s.to)||s.to<s.from||s.to-s.from>365||
      (i>0&&(!Number.isSafeInteger(s.minGap)||!Number.isSafeInteger(s.maxGap)||s.minGap<0||s.maxGap<s.minGap||s.maxGap>365||
      steps[i-1].o!==s.s||steps[i-1].context!==s.context)))throw Error("invalid sequence");
  }
  const panels=steps.map(s=>{
    const list=[];
    for(let d=0;d<=s.to-s.from;d++){
      const t=s.from+d,a=answer(rows,t,cutoff,s.s,s.p,s.o,s.context);
      const positive=new Set(rows.filter(r=>r.polarity===1).map(r=>r.id));
      // Conflicted claims cannot be traversed. Uncertain positive evidence is possible, not definite.
      if(a.state==="supported"||(a.state==="uncertain"&&a.evidence.some(e=>positive.has(e.id))))
        list.push({t,state:a.state,evidence:a.evidence});
    }
    return list;
  });
  function find(allowUncertain){
    let prev=[];
    for(let i=0;i<steps.length;i++){
      const s=steps[i],next=[];
      for(const x of panels[i]){
        if(!allowUncertain&&x.state!=="supported")continue;
        if(i===0)next.push({t:x.t,witness:[x]});
        else {
          const p=prev.find(y=>x.t-y.t>=s.minGap&&x.t-y.t<=s.maxGap);
          if(p)next.push({t:x.t,witness:[...p.witness,x]});
        }
      }
      prev=next;
    }
    return prev[0]?.witness??null;
  }
  const definite=find(false);
  if(definite)return {state:"supported",witness:definite};
  const possible=find(true);
  return possible?{state:"uncertain",witness:possible}:{state:"not-established",witness:[]};
}
function selfTest(){
  const claim=(id,s,o,lo,hi,patch={})=>({id,s,p:"linked",o,context:"fixture",source:"synthetic:"+id,polarity:1,startMin:lo,startMax:lo,endMin:hi,endMax:hi,known:0,...patch});
  const step=(s,o,from,to,minGap=1,maxGap=3)=>({s,p:"linked",o,context:"fixture",from,to,minGap,maxGap});
  const steps=[step("A","B",0,5),step("B","C",0,5),step("C","D",0,5)];
  let checks=0;
  const eq=(a,b)=>{checks++;if(JSON.stringify(a)!==JSON.stringify(b))throw Error(JSON.stringify({a,b}));};
  const base=[claim("a","A","B",0,2),claim("b","B","C",2,4),claim("c","C","D",4,6)];
  eq(ordered(base,steps,0).state,"supported");
  eq(ordered([base[0],base[1],{...base[2],known:5}],steps,0).state,"not-established");
  eq(ordered([base[0],base[1],{...base[2],startMin:3,startMax:5}],steps,0).state,"supported");
  eq(ordered([base[0],base[1],{...base[2],startMin:3,startMax:5}],steps.map((s,i)=>i===2?{...s,to:4}:s),0).state,"uncertain");
  eq(ordered([...base,claim("negative","B","C",2,4,{polarity:-1})],steps,0).state,"not-established");
  eq(ordered([claim("a","A","B",4,6),base[1],base[2]],steps,0).state,"not-established");
  eq(ordered(base,steps.map((s,i)=>i===1?{...s,minGap:5,maxGap:5}:s),0).state,"not-established");
  // Exhaustive Cartesian oracle independently checks the search procedure,
  // sharing assertion semantics with the old kernel. Not external ground truth.
  function oracle(rows,steps,cutoff){
    let possible=false,definite=false;
    function visit(i,last,uncertain){
      if(i===steps.length){possible=true;if(!uncertain)definite=true;return;}
      const s=steps[i];
      for(let t=s.from;t<=s.to;t++){
        if(i&&(t-last<s.minGap||t-last>s.maxGap))continue;
        const a=answer(rows,t,cutoff,s.s,s.p,s.o,s.context);
        if(a.state==="supported")visit(i+1,t,uncertain);
        else if(a.state==="uncertain"&&a.evidence.some(e=>rows.find(r=>r.id===e.id).polarity===1))visit(i+1,t,true);
      }
    }
    visit(0,0,false);
    return definite?"supported":possible?"uncertain":"not-established";
  }
  let seed=1703;
  const rand=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return (seed>>>8)%n;};
  const counts={supported:0,uncertain:0,"not-established":0};let staticFalsePositive=0;
  for(let i=0;i<400;i++){
    const rows=[];for(let j=0;j<3;j++){
      const lo=rand(5),hi=lo+1+rand(4),s=steps[j];
      rows.push(claim("r"+j,s.s,s.o,lo,hi,{startMax:lo+rand(Math.min(2,hi-lo)),known:rand(4)}));
      if(rand(4)===0)rows.push(claim("n"+j,s.s,s.o,lo,hi,{polarity:-1,known:rand(4)}));
    }
    const cutoff=rand(4),query=steps.map(s=>({...s,minGap:rand(3),maxGap:3+rand(2)}));
    const got=ordered(rows,query,cutoff);
    eq(got.state,oracle(rows,query,cutoff));counts[got.state]++;
    eq(ordered([...rows].reverse(),query,cutoff),got);
    eq(got.witness.every(x=>x.evidence.every(e=>e.known<=cutoff)),true);
    if(got.state==="not-established")staticFalsePositive++; // static topology-only baseline always has all edges
    if(got.witness.length){
      eq(got.witness.length,query.length);
      eq(got.witness.every((x,j)=>!j||(x.t-got.witness[j-1].t>=query[j].minGap&&x.t-got.witness[j-1].t<=query[j].maxGap)),true);
    }
  }
  return {checks,randomizedCases:400,seed:1703,counts,staticTopologyUnsupported:staticFalsePositive,scope:"synthetic; oracle shares assertion semantics; no medical data"};
}
module.exports={ordered,selfTest};
if(typeof require!=="undefined"&&require.main===module)console.log(JSON.stringify(selfTest(),null,2));
