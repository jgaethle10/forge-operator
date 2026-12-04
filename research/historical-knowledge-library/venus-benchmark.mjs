// EHK-002 / H02-A: reproducible mean-period arithmetic; not an ephemeris validation.
import {pathToFileURL} from 'node:url';
export const sources=[
  {
    "id": "H02-S01",
    "authority": "SLUB Dresden",
    "url": "https://www.slub-dresden.de/en/explore/manuscripts/the-dresden-maya-codex/content",
    "locator": "Page 24 and 46–50: Venus tables",
    "role": "custodian identifies 584-day cycle and 104-year table",
    "review": "web source passage checked 2026-12-04; not independent manuscript transcription",
    "access": "public bibliographic metadata and factual numerical summary only"
  },
  {
    "id": "H02-S02",
    "authority": "Maya Calendar and Mesoamerican Astronomy",
    "url": "https://ethos.lps.library.cmu.edu/article/id/520/",
    "locator": "Venus Table discussion and Figure 24",
    "role": "scholarly reading, canonical cycle and correction context",
    "review": "web source passage checked 2026-12-04; not independent manuscript transcription",
    "access": "public bibliographic metadata and factual numerical summary only"
  },
  {
    "id": "H02-S03",
    "authority": "NASA NSSDC",
    "url": "https://nssdc.gsfc.nasa.gov/planetary/factsheet/venusfact.html",
    "locator": "Venus/Earth Comparison, synodic period",
    "role": "modern mean reference 583.92 days",
    "review": "web source passage checked 2026-12-04; not independent manuscript transcription",
    "access": "public bibliographic metadata and factual numerical summary only"
  },
  {
    "id": "H02-S04",
    "authority": "Estudios de Cultura Maya",
    "url": "https://www.scielo.org.mx/scielo.php?pid=S0185-25742010000100002&script=sci_arttext",
    "locator": "Discussion of accumulated intervals on pages 46–50",
    "role": "published interpretation of 236, 90, 250, 8 day intervals; acknowledges uncertainty",
    "review": "web source passage checked 2026-12-04; not independent manuscript transcription",
    "access": "public bibliographic metadata and factual numerical summary only"
  },
  {
    "id": "H02-S05",
    "authority": "Gerardo Aldana, 2016",
    "url": "https://escholarship.org/uc/item/6cr1s6jd",
    "locator": "Abstract; new reading of page 24",
    "role": "alternative interpretation of preface; correction procedure not implemented",
    "review": "web source passage checked 2026-12-04; not independent manuscript transcription",
    "access": "public bibliographic metadata and factual numerical summary only"
  }
];
export const scope={id:"EHK-002-H02-A",parent:"H02",status:"mean-period arithmetic reproduced; parent hypothesis remains untested",method:"Published aggregate numerical values only; no glyph transcriptions or restricted material. Threshold is a descriptive engineering screen selected for this increment, not an independently preregistered historical hypothesis.",next:"Resolve permissions and qualified historical transcription, define dated visibility events and historical ephemeris baseline before event-level test."};
export function benchmark(reference=583.92){if(!Number.isFinite(reference)||reference<=0)throw Error("invalid reference");const intervals=[236,90,250,8],canonical=intervals.reduce((a,b)=>a+b,0),delta=canonical-reference;return {intervals,canonical,reference,deltaDays:delta,deltaMinutes:delta*1440,relativeErrorPercent:Math.abs(delta/reference)*100,cycles:[1,5,65].map(n=>({n,canonicalDays:n*canonical,referenceDays:n*reference,uncorrectedDriftDays:n*delta})),calendarArithmetic:{fiveVenusCycles:5*canonical,eight365DayYears:8*365,fullTable:65*canonical,years365:104*365,counts260:146*260},neighborControls:[583,585].map(period=>({period,absoluteErrorDays:Math.abs(period-reference)})),meanAgreementCriterion:{thresholdPercent:0.1,passed:Math.abs(delta/reference)*100<0.1},limitations:["Fixed mean comparison only, not actual event dates or visibility","No independent glyph transcription, ancient epoch ephemerides, or correction mechanism tested","365-day calendar is not the tropical year","Neighbor comparisons are arithmetic sanity controls, not historical inference","No claims about spiritual efficacy or superiority of one culture"]};}
export function selfTest(){const r=benchmark();const near=(a,b)=>Math.abs(a-b)<1e-8;const checks=[["canonical sum",r.canonical===584],["modern reference",r.reference===583.92],["minutes",near(r.deltaMinutes,115.2)],["relative error",near(r.relativeErrorPercent,0.01370050691876)],["five cycle drift",near(r.cycles[1].uncorrectedDriftDays,.4)],["65 cycle drift",near(r.cycles[2].uncorrectedDriftDays,5.2)],["five-eight commensuration",r.calendarArithmetic.fiveVenusCycles===r.calendarArithmetic.eight365DayYears],["full table commensuration",r.calendarArithmetic.fullTable===37960&&r.calendarArithmetic.years365===37960&&r.calendarArithmetic.counts260===37960],["neighbor sanity checks",r.neighborControls.every(c=>c.absoluteErrorDays>Math.abs(r.deltaDays))],["threshold",r.meanAgreementCriterion.passed],["negative control",!benchmark(580).meanAgreementCriterion.passed],["zero drift control",benchmark(584).deltaDays===0],["invalid reference rejected",(()=>{try{benchmark(NaN);return false}catch{return true}})()]];return {passed:checks.filter(x=>x[1]).length,total:checks.length,failed:checks.filter(x=>!x[1]).map(x=>x[0])};}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const test=selfTest();if(test.failed.length)process.exitCode=1;console.log(JSON.stringify(process.argv.includes('--self-test')?test:{scope,sources,results:benchmark(),test},null,2));}
