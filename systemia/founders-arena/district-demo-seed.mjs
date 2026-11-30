// Isolated demo initialization; never called on a live world.
export function seedDistrictDemo(store){
 const initial=store.inspect();if(initial.revision!==0||initial.tick!==0||initial.geography?.id!=='earth-coastline-v1'||initial.civilizations.length)throw Error('fresh_earth_demo_required');
 const invite=store.issueInvite();
 const cmd=(id,type,params={})=>store.command(invite.token,id,{...params,type,expectedRevision:store.inspect().revision});
 let slot=0;const tick=()=>store.advanceAdmittedSlot(++slot);
 cmd('demo-join','join',{name:'Cascadia',q:-19,r:5});
 cmd('demo-charter','civic_charter');
 cmd('demo-claim','claim',{q:-18,r:4});
 for(let i=0;i<12;i++)tick();
 cmd('demo-town','build',{facility:'town',q:-18,r:4,plot:0});
 tick();tick();
 cmd('demo-farm','build',{facility:'farm',q:-18,r:4,plot:9});
 tick();
 cmd('demo-housing','build',{facility:'housing',q:-18,r:4,plot:7});
 tick();
 // Road intentionally left unbuilt so the owner can construct it from the UI.
 return {invite,focus:'#geo=33.75,-116.25',tick:store.inspect().tick};
}
