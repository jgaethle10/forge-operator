// Fetch only the reviewed buyer's exact PDF. No redirects, credentials,
// attachments from email, installation or production changes.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {DOCOMOMO,formProposalReview} from './proposal-formation-review.mjs';
import {buildScopedPortfolio} from '../saban/revenue-swarm.mjs';
import {privateOutput} from '../revenue-desk/owned-draft-review-runner.mjs';
async function main(){
 const [dir]=process.argv.slice(2);
 if(process.argv.length!==3||!dir||!path.isAbsolute(dir)||fs.realpathSync(dir)!==dir)throw Error('proposal_private_dir');
 const st=fs.lstatSync(dir);if(!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077))throw Error('proposal_private_dir');
 const pdf=path.join(dir,'source.pdf'),out=path.join(dir,'proposal-review.json');
 const save=privateOutput(out);
 // Fail before source access if the local extractor is absent.
 execFileSync('pdftotext',['-v'],{timeout:5000,stdio:'ignore'});
 let raw;
 if(fs.existsSync(pdf)){
  const fd=fs.openSync(pdf,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  try{const s=fs.fstatSync(fd);if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077)||s.size>8000000||s.nlink!==1)throw Error('proposal_pdf_hold');raw=fs.readFileSync(fd);}finally{fs.closeSync(fd);}
 }else{
  const response=await fetch(DOCOMOMO.source,{method:'GET',redirect:'error',signal:AbortSignal.timeout(25000),headers:{Accept:'application/pdf'}});
  if(!response.ok||response.url!==DOCOMOMO.source||!String(response.headers.get('content-type')||'').toLowerCase().includes('application/pdf'))throw Error('proposal_pdf_transport_hold');
  const reader=response.body.getReader(),chunks=[];let n=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>8000000)throw Error('proposal_pdf_size_hold');chunks.push(Buffer.from(value));}}finally{await reader.cancel();}
  raw=Buffer.concat(chunks);
  if(raw.subarray(0,5).toString()!=='%PDF-')throw Error('proposal_pdf_format_hold');
  fs.writeFileSync(pdf,raw,{mode:0o600,flag:'wx'});
 }
 if(raw.subarray(0,5).toString()!=='%PDF-')throw Error('proposal_pdf_format_hold');
 const text=execFileSync('pdftotext',['-layout','-enc','UTF-8',pdf,'-'],{encoding:'utf8',timeout:20000,maxBuffer:1000000});
 const pages=text.split('\f');if(pages.at(-1)?.trim()==='')pages.pop();
 const read=p=>JSON.parse(fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8'));
 const portfolio=buildScopedPortfolio({catalog:read('public/.well-known/evercraft-machine-catalog.json'),registry:read('registry/catalog.json')});
 const result=formProposalReview({pages,sourceSha:createHash('sha256').update(raw).digest('hex'),portfolio});
 save(result);
 console.log(JSON.stringify({schema:result.schema,counts:result.counts,source_sha256:result.source_sha256,deadline_at:result.deadline_at,deadline_passed:result.deadline_passed,state:result.state,capability:result.tasks[0].capability_hypothesis,economics_calculated:result.economics!==null,private_review_saved:true,bid_authorized:false,payment_verified:false,production_modified:false}));
}
main().catch(e=>{console.error(JSON.stringify({state:'held',reason:/^proposal_[a-z_]+$/.test(e?.message||'')?e.message:'local_extractor_or_source_hold',bid_authorized:false}));process.exitCode=1;});
