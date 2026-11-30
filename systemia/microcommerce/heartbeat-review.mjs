import fs from 'node:fs';
import path from 'node:path';
import {reviewMicrocommerce} from './review.mjs';

const authority={dispatch_authorized:false,spend_authorized:false,publication_authorized:false,live_checkout_authorized:false};
const held=status=>({status,lanes:[],candidate_count:null,reviewable_count:null,actual_revenue_cents:null,...authority});
export function summarizeMicrocommerce(input,now) {
  if (!input || input.schema!=='evercraft.microcommerce.private-input.v1' || !Array.isArray(input.candidates) || input.candidates.length>100) return held('invalid_input');
  const age=now.getTime()-Date.parse(input.observed_at);
  if (!Number.isFinite(age)||age<0||age>900000) return held('stale_input');
  // Budget is never inferred from candidate data: this read-only lane defaults to zero.
  const report=reviewMicrocommerce(input.candidates,{nowMs:now.getTime(),budgetCents:0});
  return {status:'review_only',lanes:report.lanes,candidate_count:report.candidates.length,
    reviewable_count:report.candidates.filter(c=>c.status==='review_candidate').length,
    actual_revenue_cents:null,...authority};
}

export function readMicrocommerce({outDir,now=new Date(),enabled=false}={}) {
  if(enabled!==true)return held('not_enabled');
  try {
    const parent=path.dirname(path.resolve(outDir));
    const dir=path.join(parent,'kaidance-microcommerce');
    const file=path.join(dir,'review-input.json');
    // Require the canonical sibling and private real paths. No symlinks or arbitrary path input.
    if(fs.realpathSync(parent)!==parent||fs.realpathSync(dir)!==dir)return held('unsafe_path');
    const stat=fs.lstatSync(dir);
    if(!stat.isDirectory()||(stat.mode&0o077)!==0||stat.uid!==process.getuid())return held('unsafe_path');
    const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
    try {
      const s=fs.fstatSync(fd);
      if(!s.isFile()||s.nlink!==1||s.uid!==process.getuid()||(s.mode&0o077)!==0||s.size>128000)return held('unsafe_file');
      const buffer=Buffer.alloc(128001);
      const bytes=fs.readSync(fd,buffer,0,buffer.length,0);
      if(bytes!==s.size||bytes>128000)return held('unsafe_file');
      return summarizeMicrocommerce(JSON.parse(buffer.subarray(0,bytes).toString('utf8')),now);
    }finally{fs.closeSync(fd)}
  }catch(e){return held(e?.code==='ENOENT'?'missing_input':'unreadable_input')}
}
