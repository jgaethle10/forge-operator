// Original competition-only preflight. No GRID data copied. Intentionally rejects multi-session feeds.
async function joinCastStreams(supplementRows, feedRows, limits={}) {
 const maxCasts=limits.maxCasts??100000, maxEnvelopes=limits.maxEnvelopes??2000000;
 if(!Number.isSafeInteger(maxCasts)||maxCasts<1||!Number.isSafeInteger(maxEnvelopes)||maxEnvelopes<1)throw Error("invalid limits");
 const nonblank=x=>typeof x==="string"&&x.trim().length>0;
 const validTime=x=>typeof x==="string"&&Number.isFinite(Date.parse(x));
 const index=new Map(), conflicts=new Set(), matches=new Map(), undoneGames=new Set();
 let series=null, seenRows=0, rejected=0, duplicates=0, envelopeCount=0, lastSeq=0, starts=0, ends=0, final=null, ended=false, malformed=0;
 for await(const c of supplementRows){
  if(++seenRows>maxCasts)throw Error("supplement row budget exceeded");
  if(!c||!nonblank(c.series_id)) {rejected++;continue;}
  if(series===null)series=c.series_id;
  if(c.series_id!==series)throw Error("mixed supplement series");
  if(c.in_grid!==true||c.quality!=="ok"||!nonblank(c.grid_event_id)||!nonblank(c.game_id)||!nonblank(c.player_id)||!nonblank(c.ability)||!validTime(c.occurred_at)){rejected++;continue;}
  const p=c.interpolated?.position,b=c.frame_before?.offset_ms,a=c.frame_after?.offset_ms;
  if(!p||![p.x,p.y,p.z,b,a].every(Number.isFinite)||b>0||a<0||b< -500||a>500){rejected++;continue;}
  const clean={eventId:c.grid_event_id,series:c.series_id,game:c.game_id,player:c.player_id,ability:c.ability,occurredAt:c.occurred_at,cell:`${Math.floor(p.x/500)},${Math.floor(p.y/500)}`};
  if(index.has(clean.eventId)){duplicates++;if(JSON.stringify(index.get(clean.eventId))!==JSON.stringify(clean))conflicts.add(clean.eventId);continue;}
  index.set(clean.eventId,clean);
 }
 if(series===null)throw Error("empty or invalid supplement");
 for await(const env of feedRows){
  if(++envelopeCount>maxEnvelopes)throw Error("feed envelope budget exceeded");
  if(!env||env.seriesId!==series||!Number.isSafeInteger(env.sequenceNumber)||!validTime(env.occurredAt)||!Array.isArray(env.events))throw Error("invalid or mismatched envelope");
  if(ended||env.sequenceNumber<=lastSeq)throw Error("multiple sessions or unordered sequence; unsupported");
  if(lastSeq===0&&env.sequenceNumber!==1)throw Error("feed does not begin at sequence 1");
  lastSeq=env.sequenceNumber;
  for(const e of env.events){
   if(!e||typeof e.type!=="string")throw Error("invalid feed event");
   if(e.type==="grid-started-feed"){if(++starts!==1||envelopeCount!==1)throw Error("multiple sessions or missing initial start");}
   if(ends)throw Error("events after feed end");
   if(e.type==="series-!started-game"){
    if(!nonblank(e.target?.id))throw Error("unresolved game rollback");
    undoneGames.add(e.target.id);
   }
   if(e.includesFullState===true&&e.seriesState)final=e.seriesState;
   if(e.type==="player-used-ability"&&index.has(e.id)&&!conflicts.has(e.id)){
    const cast=index.get(e.id);
    if(e.actor?.type!=="player"||e.actor?.id!==cast.player||env.occurredAt!==cast.occurredAt){malformed++;conflicts.add(e.id);continue;}
    if(matches.has(e.id)){conflicts.add(e.id);continue;}
    matches.set(e.id,cast);
   }
   if(e.type==="grid-ended-feed"){ends++;ended=true;}
  }
 }
 if(starts!==1||ends!==1||final?.valid!==true||final?.finished!==true||!Array.isArray(final.games))throw Error("incomplete or invalid single-session feed");
 const games=new Set(final.games.filter(g=>g?.finished===true&&nonblank(g.id)).map(g=>g.id));
 if(!games.size)throw Error("no completed games in final snapshot");
 let eligible=0, droppedGame=0;
 for(const [id,c] of matches){
  if(conflicts.has(id))continue;
  if(!games.has(c.game)||undoneGames.has(c.game)){droppedGame++;continue;}
  eligible++;
 }
 // Only counts are returned. No match-level rows, identifiers or positions leave this function.
 return {scope:"single_session_ingestion_preflight",supplementRows:seenRows,qualityRejected:rejected,duplicates,conflictingIds:conflicts.size,identityMismatches:malformed,feedEnvelopes:envelopeCount,completedGames:games.size,joinedEligible:eligible,droppedGame,unmatched:[...index.keys()].filter(id=>!matches.has(id)&&!conflicts.has(id)).length};
}

async function fixtureChecks(){
 const t="2026-01-01T00:00:00Z", c={series_id:"fixture",game_id:"g1",grid_event_id:"a",in_grid:true,quality:"ok",occurred_at:t,player_id:"p1",ability:"fixture-ability",interpolated:{position:{x:1,y:2,z:3}},frame_before:{offset_ms:-10},frame_after:{offset_ms:10}};
 const event={id:"a",type:"player-used-ability",actor:{type:"player",id:"p1"}};
 const envelope=(sequenceNumber,events)=>({seriesId:"fixture",sequenceNumber,occurredAt:t,events});
 const snapshot={valid:true,finished:true,games:[{id:"g1",finished:true}]};
 const feed=(middle=[event],last=snapshot)=>[envelope(1,[{type:"grid-started-feed"}]),envelope(2,middle),envelope(3,[{type:"grid-ended-feed",includesFullState:true,seriesState:last}])];
 const checks=[];const check=(name,pass)=>checks.push({name,pass:!!pass});
 async function rejects(name,fn){try{await fn();check(name,false);}catch{check(name,true);}}
 check("documented event and timestamp join",(await joinCastStreams([c],feed())).joinedEligible===1);
 check("exact duplicate supplement",(await joinCastStreams([c,c],feed())).joinedEligible===1);
 const conflict=await joinCastStreams([c,{...c,player_id:"other"}],feed());check("conflicting supplement quarantined",conflict.joinedEligible===0&&conflict.conflictingIds===1);
 check("unmatched cast accounted",(await joinCastStreams([c],feed([]))).unmatched===1);
 check("player identity mismatch quarantined",(await joinCastStreams([c],feed([{...event,actor:{type:"player",id:"other"}}]))).identityMismatches===1);
 check("duplicate feed event quarantined",(await joinCastStreams([c],feed([event,event]))).joinedEligible===0);
 check("rollback excluded",(await joinCastStreams([c],feed([event,{type:"series-!started-game",target:{id:"g1"}}]))).droppedGame===1);
 check("removed game excluded",(await joinCastStreams([c],feed([event],{...snapshot,games:[{id:"g2",finished:true}]}))).droppedGame===1);
 check("low quality excluded",(await joinCastStreams([{...c,quality:"gap_exceeded"}],feed())).qualityRejected===1);
 check("low precision frame excluded",(await joinCastStreams([{...c,frame_after:{offset_ms:1001}}],feed())).qualityRejected===1);
 await rejects("invalid final session",()=>joinCastStreams([c],feed([event],{...snapshot,valid:false})));
 await rejects("unfinished series",()=>joinCastStreams([c],feed([event],{...snapshot,finished:false})));
 await rejects("truncated feed",()=>joinCastStreams([c],feed().slice(0,2)));
 await rejects("second feed session rejected",()=>joinCastStreams([c],[...feed(),...feed()]));
 await rejects("mixed series rejected",()=>joinCastStreams([c,{...c,series_id:"other"}],feed()));
 await rejects("bounded supplement",()=>joinCastStreams([c,c],feed(),{maxCasts:1}));
 await rejects("bounded feed",()=>joinCastStreams([c],feed(),{maxEnvelopes:2}));
 await rejects("missing rollback identity",()=>joinCastStreams([c],feed([{type:"series-!started-game"}])));
 return {scope:"invented_schema_fixtures",total:checks.length,passed:checks.filter(c=>c.pass).length,checks};
}
export {joinCastStreams,fixtureChecks};
