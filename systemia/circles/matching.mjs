// Original owned Circles matching implementation. Trusted server snapshot only; not a public API.
// No member lookup, network calls, contact disclosure, or automatic introductions.
export function rankCircleMatches({actor,circles,memberships,profession,scope,limit=10}) {
 const active=memberships.filter(m=>m.status==='active');
 const circleById=new Map(circles.filter(c=>c.state==='private').map(c=>[c.id,c]));
 const byCircle=new Map(), byMember=new Map();
 for(const m of active){
  if(!circleById.has(m.circle_id))continue;
  if(!byCircle.has(m.circle_id))byCircle.set(m.circle_id,[]);
  if(!byMember.has(m.principal_ref))byMember.set(m.principal_ref,[]);
  byCircle.get(m.circle_id).push(m);byMember.get(m.principal_ref).push(m);
 }
 const results=new Map();
 const cmp=(a,b)=>b.score-a.score||a.principal_ref.localeCompare(b.principal_ref,'en')||a.scope.localeCompare(b.scope,'en')||(a.bridge_ref??'').localeCompare(b.bridge_ref??'','en');
 function consider(m,c,path,bridge){
  if(m.principal_ref===actor||m.visible_to_members!==true||m.profession_key!==profession||(scope&&c.kind!==scope))return;
  const score=path==='home'?30:path==='shared'?20:10;
  const candidate={principal_ref:m.principal_ref,profession:m.profession,scope:c.kind,path,score,...(bridge?{bridge_ref:bridge}:{}),contact_shared:false};
  const prior=results.get(m.principal_ref);
  if(!prior||cmp(candidate,prior)<0)results.set(m.principal_ref,candidate);
 }
 for(const own of byMember.get(actor)??[]){
  const c=circleById.get(own.circle_id);
  for(const neighbor of byCircle.get(c.id)??[]){
   consider(neighbor,c,c.kind==='home'?'home':'shared');
   if(neighbor.principal_ref===actor||neighbor.visible_to_members!==true||neighbor.network_discovery!==true)continue;
   for(const bridge of byMember.get(neighbor.principal_ref)??[]){
    if(bridge.circle_id===c.id||bridge.visible_to_members!==true||bridge.network_discovery!==true)continue;
    const distant=circleById.get(bridge.circle_id);
    for(const target of byCircle.get(distant.id)??[]){
     if(target.network_discovery!==true)continue;
     consider(target,distant,'warm',neighbor.principal_ref);
    }
   }
  }
 }
 return [...results.values()].sort(cmp).slice(0,limit);
}
