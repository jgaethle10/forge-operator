"use strict";
const {ordered}=require("./ordered.cjs");
// Paired perturbations: one deliberate difference from an established witness.
// Hand-coded expected labels, not blinded biomedical validation.
function evaluate(){
 const counts={},matrix={};let n=0,correct=0,checks=0;
 const check=(x)=>{checks++;if(!x)throw Error("paired control failed");};
 for(let i=0;i<48;i++){
  const t=10*i, gap=1+(i%3), days=[t,t+gap,t+2*gap];
  const entities=["a"+i,"b"+i,"c"+i,"d"+i], context="c"+i;
  const rows=days.map((d,j)=>({id:"r"+j,s:entities[j],o:entities[j+1],p:"edge"+j,context,source:"synthetic:r"+j,polarity:1,known:t,startMin:d,startMax:d,endMin:d+1,endMax:d+1}));
  const steps=rows.map((r,j)=>({s:r.s,o:r.o,p:r.p,context,from:t,to:t+2*gap,minGap:gap,maxGap:gap}));
  const last=rows[2], cutoff=t+2*gap;
  const cases=[
   ["positive",rows,steps,"supported"],
   ["late disclosure",[rows[0],rows[1],{...last,known:cutoff+1}],steps,"not-established"],
   ["wrong context",[rows[0],rows[1],{...last,context:"other"}],steps,"not-established"],
   ["opposing evidence",[...rows,{...last,id:"neg",source:"synthetic:neg",polarity:-1} ],steps,"not-established"],
   ["ambiguous interval",[rows[0],rows[1],{...last,startMax:last.startMin+1,endMin:last.endMin+1,endMax:last.endMax+1}],steps,"uncertain"],
   ["invalid order",[rows[0],rows[1],{...last,startMin:t,startMax:t,endMin:t+1,endMax:t+1}],steps,"not-established"],
   ["wrong relation",[rows[0],rows[1],{...last,p:"other"}],steps,"not-established"],
   ["known explicit revision",[...rows,{...last,id:"rev",source:"synthetic:rev",known:t+1,polarity:-1,revises:last.id}],steps,"not-established"]
  ];
  for(const [family,data,query,expected] of cases){
   const got=ordered(data,query,cutoff);n++;
   counts[family]??={total:0,correct:0};counts[family].total++;
   matrix[expected]??={};matrix[expected][got.state]=(matrix[expected][got.state]||0)+1;
   if(got.state===expected){correct++;counts[family].correct++;}
   check(got.witness.every(x=>x.evidence.every(e=>e.known<=cutoff)));
   check(JSON.stringify(ordered([...data].reverse(),query,cutoff))===JSON.stringify(got));
  }
 }
 return {n,correct,checks,counts,matrix,scope:"48 paired groups, eight authored controls each; not independent or clinical validation"};
}
module.exports={evaluate};
if(typeof require!=="undefined"&&require.main===module){const r=evaluate();console.log(JSON.stringify(r,null,2));if(r.correct!==r.n)process.exitCode=1;}
