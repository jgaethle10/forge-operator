// Additive evidence only; never grants deployment or transaction authority.
export const COMPLETION_ENV = 'SYSTEMIA_PORTFOLIO_COMPLETION_NONCE';
const PREFIX = 'EVERCRAFT_PORTFOLIO_COMPLETION ';
const SCHEMA = 'evercraft.portfolio-monitor-completion.v1';
const nonceOk = x => typeof x === 'string' && /^[a-f0-9]{32}$/.test(x);
const count = x => Number.isSafeInteger(x) && x >= 0;
function valid(x) {
  return x?.schema === SCHEMA && nonceOk(x.nonce) && x.mode === 'live' &&
    x.enforce_health === true && typeof x.cycle_key === 'string' &&
    x.cycle_key.length > 0 && x.cycle_key.length <= 256 &&
    count(x.scanned) && x.scanned > 0 && count(x.active_findings) &&
    count(x.blocking_findings) && x.blocking_findings <= x.active_findings;
}
export function completionLine({nonce,mode,enforceHealth,cycleKey,scanned,activeFindings,blockingFindings}) {
  const x={schema:SCHEMA,nonce,mode,enforce_health:enforceHealth,cycle_key:cycleKey,
    scanned,active_findings:activeFindings,blocking_findings:blockingFindings};
  return valid(x) ? PREFIX+JSON.stringify(x) : null;
}
export function observeMonitorCompletion({nonce,stdout,code,signal,childError=false}) {
  const unknown={execution_state:'unverified',portfolio_state:'unknown',blocking_findings:null};
  if (!nonceOk(nonce)||childError||signal||![0,1].includes(code)) return unknown;
  const line=String(stdout||'').trimEnd().split('\n').at(-1);
  if (!line.startsWith(PREFIX)) return unknown;
  let x;
  try {x=JSON.parse(line.slice(PREFIX.length));} catch {return unknown;}
  if (!valid(x)||x.nonce!==nonce||code!==(x.blocking_findings>0?1:0)) return unknown;
  return {execution_state:'completed',portfolio_state:x.blocking_findings>0?'degraded':'no_blocking_findings',
    blocking_findings:x.blocking_findings,active_findings:x.active_findings,scanned:x.scanned,cycle_key:x.cycle_key};
}
