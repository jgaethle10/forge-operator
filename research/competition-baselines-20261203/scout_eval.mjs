// Competition-only research code. No licensed match data included. Fixed split, synthetic experiment only.
function normalizeCast(row, context, cellSize=500) {
  const nonblank=x=>typeof x==="string"&&x.trim().length>0;
  const timestamp=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}T/.test(x)?Date.parse(x):NaN;
  if(!row||!context||row.in_grid!==true||row.quality!=="ok"||!nonblank(row.grid_event_id)||!nonblank(row.series_id)||!nonblank(row.game_id)||!nonblank(row.player_id)||!nonblank(row.ability))return null;
  if(context.seriesId!==row.series_id||context.gameId!==row.game_id||context.playerId!==row.player_id||context.eventId!==row.grid_event_id||context.occurredAt!==row.occurred_at||context.valid!==true)return null;
  if(!["team","map","side","patch"].every(k=>nonblank(context[k])))return null;
  const t=timestamp(row.occurred_at), available=timestamp(context.availableAt);
  if(!Number.isFinite(t)||!Number.isFinite(available)||available<t||!Number.isFinite(cellSize)||cellSize<=0)return null;
  const p=row.interpolated?.position;
  if(!p||![p.x,p.y,p.z].every(Number.isFinite))return null;
  const b=row.frame_before?.offset_ms,a=row.frame_after?.offset_ms;
  // Conservative policy: retain only closely bracketed historical casts.
  if(!Number.isFinite(b)||!Number.isFinite(a)||b>0||a<0||b< -500||a>500)return null;
  return {id:JSON.stringify([row.series_id,row.grid_event_id]),series:row.series_id,time:t,available,team:context.team,map:context.map,side:context.side,patch:context.patch,ability:row.ability,zone:`${Math.floor(p.x/cellSize)},${Math.floor(p.y/cellSize)}`};
}

function evaluate(rows, zones, trainBefore, testAfter, testUntil, strength=8) {
  const categories=new Set(zones);
  if(categories.size!==zones.length||zones.length<2||!Number.isFinite(trainBefore)||!Number.isFinite(testAfter)||!Number.isFinite(testUntil)||trainBefore>testAfter||testAfter>=testUntil||!Number.isFinite(strength)||strength<=0)throw Error("invalid evaluation configuration");
  const clean=new Map(), conflicts=new Set(), boundaries=new Map();
  for(const r of rows){
    if(!r||typeof r.id!=="string"||typeof r.series!=="string"||!Number.isFinite(r.time)||!Number.isFinite(r.available)||r.available<r.time||!categories.has(r.zone)||!["team","map","side","patch","ability"].every(k=>typeof r[k]==="string"&&r[k].length))continue;
    if(clean.has(r.id)){const prior=clean.get(r.id);if(JSON.stringify(prior)!==JSON.stringify(r))conflicts.add(r.id);continue;}
    clean.set(r.id,r);
  }
  const valid=[...clean.values()].filter(r=>!conflicts.has(r.id));
  for(const r of valid){const x=boundaries.get(r.series)||{start:Infinity,end:-Infinity};x.start=Math.min(x.start,r.time);x.end=Math.max(x.end,r.available);boundaries.set(r.series,x);}
  const train=valid.filter(r=>boundaries.get(r.series).end<trainBefore);
  const test=valid.filter(r=>boundaries.get(r.series).start>=testAfter&&boundaries.get(r.series).end<testUntil);
  if(!train.length||!test.length)throw Error("empty chronological cohort");
  const counts=new Map(), contexts=new Map();
  const key=r=>JSON.stringify([r.team,r.map,r.side,r.patch,r.ability]);
  for(const r of train){counts.set(r.zone,(counts.get(r.zone)||0)+1);const k=key(r);const m=contexts.get(k)||new Map();m.set(r.zone,(m.get(r.zone)||0)+1);contexts.set(k,m);}
  const global=zones.map(z=>((counts.get(z)||0)+1)/(train.length+zones.length));
  const score=pairs=>{let correct=0,loss=0,brier=0;for(const [r,p] of pairs){const i=zones.indexOf(r.zone), top=p.indexOf(Math.max(...p));correct+=Number(top===i);loss-=Math.log(p[i]);brier+=p.reduce((s,v,j)=>s+(v-Number(i===j))**2,0);}return {accuracy:correct/pairs.length,logLoss:loss/pairs.length,brier:brier/pairs.length};};
  let supported=0;
  const preds=test.map(r=>{const c=contexts.get(key(r))||new Map();const n=[...c.values()].reduce((a,b)=>a+b,0);if(n)supported++;return [r,zones.map((z,i)=>((c.get(z)||0)+strength*global[i])/(n+strength))];});
  return {scope:"chronological_fixed_split",train:train.length,test:test.length,trainSeries:new Set(train.map(r=>r.series)).size,testSeries:new Set(test.map(r=>r.series)).size,conflictingIds:conflicts.size,contextCoverage:supported/test.length,baseline:score(test.map(r=>[r,global])),candidate:score(preds)};
}

function synthetic(seed, patterned) {
 let x=seed>>>0;const rand=()=>{x=(1664525*x+1013904223)>>>0;return x/4294967296;};
 const rows=[];for(let s=0;s<80;s++){for(let i=0;i<16;i++){const team=i%2?"A":"B",side=i%4<2?"attack":"defense",ability=i%8<4?"smoke":"flash";const preferred=(team==="A"?1:0)+(side==="attack"?0:2);const u=rand();const zone=patterned&&u<0.77?String(preferred):String(Math.floor(rand()*4));rows.push({id:`${s}:${i}`,series:`s${s}`,time:s*100+i,available:s*100+99,team,map:"fixture",side,patch:"p1",ability,zone});}}
 return rows;
}

function checks() {
 const results=[];const ck=(name,ok)=>results.push({name,pass:!!ok});
 const cast={in_grid:true,quality:"ok",grid_event_id:"e",series_id:"s",game_id:"g",player_id:"p",ability:"a",occurred_at:"2026-01-01T00:00:00Z",interpolated:{position:{x:-10,y:520,z:0}},frame_before:{offset_ms:-100},frame_after:{offset_ms:100}};
 const ctx={seriesId:"s",gameId:"g",playerId:"p",eventId:"e",occurredAt:cast.occurred_at,availableAt:"2026-01-01T00:01:00Z",valid:true,team:"t",map:"m",side:"attack",patch:"p"};
 ck("cast position quantization",normalizeCast(cast,ctx)?.zone==="-1,1");
 ck("reject uncertain quality",normalizeCast({...cast,quality:"gap_exceeded"},ctx)===null);
 ck("reject invalid session",normalizeCast(cast,{...ctx,valid:false})===null);
 ck("reject unmatched identity",normalizeCast(cast,{...ctx,eventId:"other"})===null);
 ck("reject unjoined cast",normalizeCast({...cast,in_grid:false},ctx)===null);
 ck("reject sparse movement bracket",normalizeCast({...cast,frame_after:{offset_ms:1000}},ctx)===null);
 ck("reject impossible availability",normalizeCast(cast,{...ctx,availableAt:"2025-12-31T23:59:00Z"})===null);
 ck("reject invalid geometry",normalizeCast({...cast,interpolated:{position:{x:Infinity,y:0,z:0}}},ctx)===null);
 const rows=synthetic(2738,true), zones=["0","1","2","3"];
 const split=[zones,6000,6000,8000,8];
 const patterned=evaluate(rows,...split);
 ck("whole series chronological split",patterned.trainSeries===60&&patterned.testSeries===20);
 ck("synthetic context signal detected",patterned.candidate.logLoss<patterned.baseline.logLoss);
 const delayed=rows.map(r=>r.series==="s59"?{...r,available:6100}:r);
 ck("late availability excludes full series",evaluate(delayed,...split).trainSeries===59);
 const duplicated=[...rows,rows[0]];
 ck("identical duplicate ignored",evaluate(duplicated,...split).train===patterned.train);
 const conflicting=[...rows,{...rows[0],zone:rows[0].zone==="0"?"1":"0"}];
 ck("conflicting event quarantined",evaluate(conflicting,...split).conflictingIds===1);
 const control=evaluate(synthetic(2738,false),...split);
 return {checks:results,patterned,negativeControl:control};
}
export {normalizeCast,evaluate,synthetic,checks};
