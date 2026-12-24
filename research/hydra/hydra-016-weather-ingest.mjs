// HYDRA-016: strict IEM routine-hour weather QC and observation replay. Synthetic fixtures only; no bulk acquisition implied.
// Source format: https://mesonet.agron.iastate.edu/request/download.phtml?network=WA_ASOS
import {screen} from './hydra-012-observation-coil.mjs';
function utc(s){
 if(typeof s!=="string"||!/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(s))throw RangeError("expected IEM UTC minute");
 const iso=s.replace(" ","T")+":00.000Z",ms=Date.parse(iso);
 if(!Number.isFinite(ms)||new Date(ms).toISOString()!==iso)throw RangeError("invalid UTC timestamp");
 return ms;
}

function ingest(csv,{station,startUTC,endUTC,minute=53}){
 if(typeof csv!=="string"||csv.length>20_000_000||typeof station!=="string"||!/^[A-Z0-9]{3,5}$/.test(station)||!Number.isInteger(minute)||minute<0||minute>59)throw RangeError("invalid ingestion configuration");
 const start=utc(startUTC),end=utc(endUTC),hour=3600000;
 if(end<=start||(end-start)%hour!==0||start%hour!==0||(end-start)/hour>8784)throw RangeError("expected aligned UTC hourly range up to 366 days");
 const lines=csv.replace(/^\uFEFF/,"").split(/\r?\n/).map((raw,i)=>({raw,lineNumber:i+1})).filter(x=>x.raw.trim()&&!x.raw.startsWith("#"));
 if(lines.shift()?.raw.trim()!=="station,valid,tmpf,dwpf")throw RangeError("unexpected CSV schema: request only tmpf,dwpf with no metadata columns");
 const accepted=new Map(),seen=new Set(),duplicate=new Set(),rejected=[];
 for(const {raw:line,lineNumber} of lines){
  const parts=line.split(","),[id,valid,t,d]=parts.map(x=>x.trim());
  let reason=null,time;try{time=utc(valid)}catch{reason="invalid_timestamp"}
  if(parts.length!==4)reason="invalid_columns";
  else if(id!==station)reason="wrong_station";
  else if(!reason&&(time<start||time>=end))reason="outside_window";
  else if(!reason&&new Date(time).getUTCMinutes()!==minute)reason="off_expected_minute";
  if(reason){rejected.push({line:lineNumber,reason,raw:line});continue}
  if(seen.has(time)){duplicate.add(time);accepted.delete(time);rejected.push({line:lineNumber,reason:"duplicate_timestamp_quarantined",raw:line});continue}
  seen.add(time);
  const numeric=v=>typeof v==="string"&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v);
  if(!numeric(t)||!numeric(d)||Number(d)>Number(t)||Number(t)<-100||Number(t)>150||Number(d)<-100){rejected.push({line:lineNumber,reason:"missing_or_invalid_weather",raw:line});continue}
  accepted.set(time,{utc:new Date(time).toISOString(),tempF:Number(t),dewF:Number(d)});
 }
 const rows=[],gaps=[];for(let time=start+minute*60000;time<end;time+=hour){if(accepted.has(time))rows.push(accepted.get(time));else gaps.push(new Date(time).toISOString())}
 const expected=(end-start)/hour;
 return {station,startUTC,endUTC,expected,rows,gaps,rejected,duplicates:duplicate.size,coverage:rows.length/expected,classification:"strict routine-minute subset; actual station report timing may vary; missing hours are never interpolated"};
}

function evaluate(packet,config){
 if(!packet||!Array.isArray(packet.rows)||!Number.isInteger(packet.expected)||packet.expected<=0)throw RangeError("invalid packet");
 const outcomes=packet.rows.map(row=>screen(row,config)),eligible=outcomes.filter(x=>x.status==="observation_forced_simulation"),kg=eligible.reduce((n,x)=>n+x.condensedKg,0),kWh=eligible.reduce((n,x)=>n+x.energyKWh,0);
 return {expectedHours:packet.expected,acceptedHours:packet.rows.length,evaluatedHours:eligible.length,heldHours:outcomes.length-eligible.length,missingHours:packet.expected-packet.rows.length,kg,kWh,kWhPerKg:kg>0?kWh/kg:null,outcomes,classification:"conditional batch simulation only; no extrapolation over gaps, no measured equipment yield or safe-water claim",potabilityAuthority:false};
}

function proof(){
 const config={station:"YKM",startUTC:"2025-07-01 00:00",endUTC:"2025-07-01 08:00"},header="station,valid,tmpf,dwpf";
 const fixture=[header,"YKM,2025-07-01 00:53,70,55","YKM,2025-07-01 01:53,69,54","YKM,2025-07-01 01:53,68,54","YKM,2025-07-01 02:53,M,52","YKM,2025-07-01 03:53,60,65","PSC,2025-07-01 04:53,72,55","YKM,2025-07-01 05:52,70,55","YKM,2025-07-01 06:53,30,25","YKM,2025-07-01 07:53,70,55"].join("\n");
 const p=ingest(fixture,config),r=evaluate(p,{p:98,coilC:10,volumeM3:1000,bypass:.2,cop:2.5,pressureDropPa:150,fanEfficiency:.6,auxKWh:.1}),checks=[];
 const check=(name,pass)=>{checks.push({name,pass:!!pass});if(!pass)throw Error(name)};
 check("expected slots",p.expected===8);check("three accepted",p.rows.length===3);check("duplicate quarantine",p.duplicates===1&&p.gaps.some(x=>x.includes("01:53")));check("missing sentinel rejected",p.rejected.some(x=>x.reason==="missing_or_invalid_weather"));check("wrong station rejected",p.rejected.some(x=>x.reason==="wrong_station"));check("off-minute rejected",p.rejected.some(x=>x.reason==="off_expected_minute"));check("five gaps retained",p.gaps.length===5);check("coverage",p.coverage===.375);check("subfreezing hold retained",r.heldHours===1);check("two eligible",r.evaluatedHours===2);check("positive simulated yield",r.kg>0);check("no extrapolation",r.missingHours===5&&r.expectedHours===8);check("weighted intensity",Math.abs(r.kWhPerKg-r.kWh/r.kg)<1e-12);check("no potable authority",!r.potabilityAuthority);
 const reversed=ingest([header,"# comment","","YKM,2025-07-01 00:53,M,55","YKM,2025-07-01 00:53,70,55"].join("\n"),config);
 check("invalid first duplicate also quarantined",reversed.duplicates===1&&reversed.rows.length===0);
 check("raw line numbers preserved",reversed.rejected[0].line===4&&reversed.rejected[1].line===5);
 for(const [name,fn] of [["bad schema",()=>ingest("html",config)],["bad date",()=>ingest(header,{...config,startUTC:"2025-02-30 00:00"})],["nonhour range",()=>ingest(header,{...config,endUTC:"2025-07-01 08:30"})],["wrong minute",()=>ingest(header,{...config,minute:60})]]){let ok=false;try{fn()}catch(e){ok=e instanceof RangeError}check(name,ok)}
 return {checks,packet:p,evaluation:r,fixtureClassification:"synthetic QC test rows, not acquired weather"};
}
export {utc,ingest,evaluate,proof};
if(typeof process!=='undefined'&&process.argv[1]?.endsWith('hydra-016-weather-ingest.mjs'))console.log(JSON.stringify(proof(),null,2));
