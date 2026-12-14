// Conceptual deterministic project choreography; no physical scheduling or quantities.
export function projectState(t){
 if(!Number.isFinite(t))throw Error("invalid project time");
 const time=Math.max(0,Math.min(84,t)),clamp=x=>Math.max(0,Math.min(1,x)),r=(a,b)=>clamp((time-a)/(b-a));
 const s=(a,b)=>{const u=r(a,b);return u*u*(3-2*u)};
 const stages=[[0,"Existing land"],[8,"Mobilization"],[16,"Clearing and grading"],[30,"Excavation and utilities"],[44,"Backfill and foundation"],[56,"Structure and enclosure"],[70,"Final paving and demobilization"],[82,"Completed site"]];
 const phase=stages.filter(x=>time>=x[0]).at(-1)[1];
 return {time,phase,clearing:s(16,26),grading:s(18,30),trenchOpen:s(30,36)*(1-s(44,49)),utilityInstalled:s(36,43),foundation:s(49,56),frame:s(56,63),walls:s(61,69),roof:s(65,70),paving:s(70,77),landscape:s(75,82),machineVisible:time>=8&&time<80,machinePosition:time<16?[3.6-2.6*s(8,16),6.8-5*s(8,16)]:time<30?[1-2.7*s(16,30),1.8-.8*s(16,30)]:time<44?[-1.7+2.2*s(30,44),1+1.5*s(30,44)]:time<70?[.5+3.1*s(44,56),2.5]:[3.6,2.5+5.4*s(70,80)]};
}
export function siteHeight(x,z,state){
 const smooth=(a,b,x)=>{const u=Math.max(0,Math.min(1,(x-a)/(b-a)));return u*u*(3-2*u)};
 const base=.12*Math.sin(x*.8)+.11*Math.cos(z*.65)+.06*Math.sin(x*1.5+z*.9)+.44*smooth(5,8,-z);
 const pad=(1-smooth(3.2,4.2,Math.abs(x)))*(1-smooth(3.0,4.2,Math.abs(z)));
 const corridor=(1-smooth(.55,1.0,Math.abs(x-3.6)))*smooth(1.8,3,z);
 const trench=(1-smooth(.18,.43,Math.abs(x-2.4)))*(1-smooth(2.4,3.2,Math.abs(z+.3)));
 return base*(1-state.grading*Math.max(pad,corridor))-.28*state.trenchOpen*trench;
}
