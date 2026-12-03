function puzzle(day){
 let n=2166136261; for(const c of day){n=Math.imul(n^c.charCodeAt(0),16777619)>>>0;}
 const rand=(m)=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return Math.floor(n/4294967296*m)};
 const names=['Waterworks','Solar field','Clinic','Bridge','Food gardens','Workshop','Library','Flood barrier'];
 const cards=names.map((name,id)=>({id,name,cost:2+rand(5),power:1+rand(4),water:1+rand(4),people:3+rand(12)}));
 const seed=[0,1,2].map((_,i)=>(i+rand(8))%8); const unique=[...new Set(seed)]; for(let i=0;unique.length<3;i++)if(!unique.includes(i))unique.push(i);
 const sum=(key)=>unique.reduce((s,i)=>s+cards[i][key],0);
 return {day,cards,budget:sum('cost')+1,minPower:sum('power'),minWater:sum('water')};
}
function evaluate(p,ids){
 if(!Array.isArray(ids)||ids.length!==3||new Set(ids).size!==3||ids.some(i=>!Number.isInteger(i)||i<0||i>=p.cards.length))return {valid:false,reason:'Choose exactly three different projects.'};
 const t={cost:0,power:0,water:0,people:0};for(const i of ids)for(const k of Object.keys(t))t[k]+=p.cards[i][k];
 return {...t,valid:t.cost<=p.budget&&t.power>=p.minPower&&t.water>=p.minWater};
}
function solve(p){let best=-1,count=0,ids=[];for(let a=0;a<6;a++)for(let b=a+1;b<7;b++)for(let c=b+1;c<8;c++){const r=evaluate(p,[a,b,c]);if(r.valid){count++;if(r.people>best){best=r.people;ids=[a,b,c]}}}return {best,count,ids};}
export {puzzle,evaluate,solve};
