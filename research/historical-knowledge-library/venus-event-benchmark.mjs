// EHK-004 / H02-C. Modern computed event-date control, not ancient observations.
import {pathToFileURL} from 'node:url';
export const events=[
  {
    "cycle": 0,
    "date": "2020-06-03",
    "source": "https://www.obliquity.org/skyeye/archive/2020/app50N.html",
    "locator": "Venus, inferior conjunction; DE406-derived published date",
    "event": "inferior-conjunction",
    "precision": "day",
    "scope": "modern-computed-reference",
    "checked": "2026-12-24"
  },
  {
    "cycle": 1,
    "date": "2022-01-09",
    "source": "https://obliquity.com/skyeye/archive/2022/app50N.html",
    "locator": "Venus, inferior conjunction; DE406-derived published date",
    "event": "inferior-conjunction",
    "precision": "day",
    "scope": "modern-computed-reference",
    "checked": "2026-12-24"
  },
  {
    "cycle": 2,
    "date": "2023-08-13",
    "source": "https://www.obliquity.org/skyeye/archive/2023/app50N.html",
    "locator": "Venus, inferior conjunction; DE406-derived published date",
    "event": "inferior-conjunction",
    "precision": "day",
    "scope": "modern-computed-reference",
    "checked": "2026-12-24"
  },
  {
    "cycle": 3,
    "date": "2025-03-23",
    "source": "https://eclipse.gsfc.nasa.gov/SKYCAL/SKYCAL.html?cal=2025",
    "locator": "March 23, Venus Infer, 01:26 UTC",
    "event": "inferior-conjunction",
    "precision": "day",
    "scope": "modern-computed-reference",
    "checked": "2026-12-24"
  },
  {
    "cycle": 4,
    "date": "2026-10-24",
    "source": "https://eclipse.gsfc.nasa.gov/SKYCAL/SKYCAL.html?cal=2026",
    "locator": "October 24, Venus Infer, 03:29 UTC",
    "event": "inferior-conjunction",
    "precision": "day",
    "scope": "modern-computed-reference",
    "checked": "2026-12-24"
  }
];
export const provenance={acknowledgment:"Sky Events Calendar by Fred Espenak and Sumit Dutta (NASA's GSFC)",historicalInterpretation:"https://escholarship.org/uc/item/6cr1s6jd",futureEphemeris:"https://ssd.jpl.nasa.gov/horizons/manual.html",limits:["Date-only resolution; no sub-day accuracy claim","Published computed conjunction dates, not direct observations; conjunction is not heliacal visibility","Small illustrative sample; fixed baselines selected from earlier increments, no inference of superiority","No historical calendar correlation or Indigenous cultural data ingestion","No historical hypothesis promotion; independent transcription and authorization still required"]};
export function evaluate(rows,period){if(!Array.isArray(rows)||rows.length<2||rows.length>10000||!Number.isFinite(period)||period<=0)throw Error("invalid input");const d=rows.map((r,i)=>{if(r.cycle!==i||r.event!=="inferior-conjunction"||r.precision!=="day"||r.scope!=="modern-computed-reference"||!r.source?.startsWith("https://")||!r.locator||!r.checked||!/^\d{4}-\d{2}-\d{2}$/.test(r.date))throw Error("invalid record");const t=Date.parse(r.date+"T00:00:00Z");if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==r.date)throw Error("invalid date");return t/86400000;});const residuals=d.slice(1).map((day,i)=>{const interval=day-d[i];if(interval<550||interval>620)throw Error("missing or nonconsecutive cycle");return {cycle:i+1,date:rows[i+1].date,intervalDays:interval,oneStepResidualDays:interval-period,anchoredResidualDays:day-d[0]-(i+1)*period};});const rms=key=>Math.sqrt(residuals.reduce((s,r)=>s+r[key]**2,0)/residuals.length);return {period,referenceEvents:rows.length,scoredEvents:residuals.length,residuals,oneStepRMSE:rms("oneStepResidualDays"),anchoredRMSE:rms("anchoredResidualDays"),minInterval:Math.min(...residuals.map(r=>r.intervalDays)),maxInterval:Math.max(...residuals.map(r=>r.intervalDays))};}
export function selfTest(){const b=evaluate(events,584),near=(a,b)=>Math.abs(a-b)<1e-8;const reject=(r,p=584)=>{try{evaluate(r,p);return false}catch{return true}};const patch=(k,v)=>events.map((r,i)=>i===1?{...r,[k]:v}:r);const tests=[["four scored events",b.scoredEvents===4],["date intervals",JSON.stringify(b.residuals.map(r=>r.intervalDays))===JSON.stringify([585,581,588,580])],["one-step RMS",near(b.oneStepRMSE,Math.sqrt(42/4))],["anchored error final",b.residuals.at(-1).anchoredResidualDays===-2],["baseline differs",evaluate(events,583.92).oneStepRMSE!==b.oneStepRMSE],["invalid date",reject(patch("date","2022-02-30"))],["wrong event",reject(patch("event","heliacal-rise"))],["historical scope rejected",reject(patch("scope","historical"))],["missing source",reject(patch("source",""))],["missing locator",reject(patch("locator",""))],["duplicate date",reject(patch("date",events[0].date))],["cycle gap",reject(patch("cycle",2))],["invalid period",reject(events,NaN)],["missing cycle",reject(events.filter((_,i)=>i!==1).map((r,i)=>({...r,cycle:i})))]];return {passed:tests.filter(x=>x[1]).length,total:tests.length,failed:tests.filter(x=>!x[1]).map(x=>x[0])};}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const tests=selfTest();if(tests.failed.length)process.exitCode=1;console.log(JSON.stringify(process.argv.includes('--self-test')?tests:{provenance,events,models:[584,583.92].map(p=>evaluate(events,p)),tests},null,2));}
