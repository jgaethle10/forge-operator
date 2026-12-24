// EHK-003 H02-B: illustrative Venus correction sensitivity; no historical schedule asserted.
import {pathToFileURL} from 'node:url';
export const sources=[
  {
    "id": "EHK003-S1",
    "url": "https://journals.sagepub.com/doi/10.1177/002182869903002401",
    "locator": "Published abstract/excerpt: Dresden Table correction discussion",
    "claim": "Published description of 4 or occasionally 8 day deductions near cycle 57 or 61; not an independently transcribed schedule.",
    "review": "public web search excerpts reviewed 2026-12-07; full-text, rights and primary glyph review pending",
    "access": "public bibliographic metadata and original summary only"
  },
  {
    "id": "EHK003-S2",
    "url": "https://escholarship.org/uc/item/6cr1s6jd",
    "locator": "Aldana (2016), abstract",
    "claim": "Alternative reading of page 24 with proposed historical correction dates and Chich’en Itzá context.",
    "review": "public web search excerpts reviewed 2026-12-07; full-text, rights and primary glyph review pending",
    "access": "public bibliographic metadata and original summary only"
  },
  {
    "id": "EHK003-S3",
    "url": "https://www.slub-dresden.de/en/explore/manuscripts/the-dresden-maya-codex/content",
    "locator": "Venus tables section",
    "claim": "Custodian describes 584 day calendar over 104 years and ritual imagery.",
    "review": "public web search excerpts reviewed 2026-12-07; full-text, rights and primary glyph review pending",
    "access": "public bibliographic metadata and original summary only"
  },
  {
    "id": "EHK003-S4",
    "url": "https://ethos.lps.library.cmu.edu/article/id/520/",
    "locator": "Venus table discussion",
    "claim": "Canonical 584 day period versus 583.92 day modern mean.",
    "review": "public web search excerpts reviewed 2026-12-07; full-text, rights and primary glyph review pending",
    "access": "public bibliographic metadata and original summary only"
  },
  {
    "id": "EHK003-S5",
    "url": "https://revistas-filologicas.unam.mx/estudios-cultura-maya/index.php/ecm/article/view/1005/1634",
    "locator": "Venus Table visual semiotics",
    "claim": "Calendrical arithmetic and ritual imagery in the manuscript.",
    "review": "public web search excerpts reviewed 2026-12-07; full-text, rights and primary glyph review pending",
    "access": "public bibliographic metadata and original summary only"
  }
];
export function simulate({cycleCount=65,meanDays=583.92,adjustments=[]}={}){if(!Number.isInteger(cycleCount)||cycleCount<1||cycleCount>10000||!Number.isFinite(meanDays)||meanDays<=0||!Array.isArray(adjustments))throw Error("invalid parameters");const map=new Map();for(const a of adjustments){if(!Number.isInteger(a.cycle)||a.cycle<1||a.cycle>cycleCount||![4,8].includes(a.days)||map.has(a.cycle))throw Error("invalid adjustment");map.set(a.cycle,a.days);}const rows=[{cycle:0,correction:0,error:0}];let total=0;for(let n=1;n<=cycleCount;n++){const correction=map.get(n)||0;total+=correction;rows.push({cycle:n,correction,error:n*(584-meanDays)-total});}return {cycleCount,meanDays,adjustments,finalError:rows.at(-1).error,maximumAbsoluteError:Math.max(...rows.map(r=>Math.abs(r.error))),rmsError:Math.sqrt(rows.slice(1).reduce((s,r)=>s+r.error*r.error,0)/cycleCount),rows};}
export function benchmark(){const scenarios=[{id:"uncorrected",adjustments:[]},{id:"four-at-57",adjustments:[{cycle:57,days:4}]},{id:"four-at-61",adjustments:[{cycle:61,days:4}]},{id:"eight-at-57",adjustments:[{cycle:57,days:8}]},{id:"eight-at-61",adjustments:[{cycle:61,days:8}]}];return {scope:"Illustrative single-adjustment sensitivity grid, not a reconstructed historical operating schedule",meanDays:583.92,scenarios:scenarios.map(s=>({id:s.id,...simulate({adjustments:s.adjustments})})),sensitivity:[583.82,583.92,584.02].map(meanDays=>({meanDays,scenarios:scenarios.map(s=>{const r=simulate({meanDays,adjustments:s.adjustments});return {id:s.id,finalError:r.finalError,rmsError:r.rmsError}})})),limitations:["No observed visibility events or ephemerides; mean period treated as constant","Adjustment timings paired for sensitivity testing, not all claimed as attested schedules","No inference of historical intent or optimality","Mean perturbations are synthetic sensitivity controls, not physical uncertainty intervals","No source images, glyph transcriptions or restricted cultural content collected"]};}
export function selfTest(){const b=benchmark(),s=b.scenarios,near=(a,b)=>Math.abs(a-b)<1e-8;const rejects=x=>{try{simulate(x);return false}catch{return true}};const checks=[["uncorrected drift",near(s[0].finalError,5.2)],["four day final residual 57",near(s[1].finalError,1.2)],["four day final residual 61",near(s[2].finalError,1.2)],["eight day overshoot 57",near(s[3].finalError,-2.8)],["eight day overshoot 61",near(s[4].finalError,-2.8)],["zero before start",s.every(r=>r.rows[0].error===0)],["correction discontinuity",near(s[1].rows[57].error-s[1].rows[56].error,-3.92)],["same final different timing",s[1].rmsError!==s[2].rmsError],["four reduces rms in mean scenario",s[1].rmsError<s[0].rmsError&&s[2].rmsError<s[0].rmsError],["negative control exact calendar",simulate({meanDays:584,adjustments:[{cycle:57,days:4}]}).rmsError>simulate({meanDays:584}).rmsError],["negative control reversed drift",b.sensitivity[2].scenarios[1].rmsError>b.sensitivity[2].scenarios[0].rmsError],["duplicate rejected",rejects({adjustments:[{cycle:57,days:4},{cycle:57,days:8}]})],["nonhistorical adjustment rejected",rejects({adjustments:[{cycle:57,days:5}]})],["out-of-range rejected",rejects({adjustments:[{cycle:66,days:4}]})],["invalid period rejected",rejects({meanDays:NaN})],["input size bounded",rejects({cycleCount:10001})]];return {passed:checks.filter(c=>c[1]).length,total:checks.length,failed:checks.filter(c=>!c[1]).map(c=>c[0])};}
export const nextGate={status:"blocked-pending-source-and-ephemeris-review",required:["Qualified independent page 24 transcription and competing readings","Community stewardship and rights review before collecting cultural material","Preregister dated visibility events, calendar correlation and uncertainty, observing location/horizon, visibility threshold and ephemeris version","Compare against constant-period and correction models on held-out dated observations; report negative outcomes"],noProductionAdmission:true};
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const tests=selfTest();if(tests.failed.length)process.exitCode=1;console.log(JSON.stringify(process.argv.includes('--self-test')?tests:{sources,nextGate,results:benchmark(),tests},null,2));}
