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
 const [dir,mode,prior,costFile]=process.argv.slice(2);
 if(![3,6].includes(process.argv.length)||(mode!==undefined&&mode!=='--reuse'))throw Error('proposal_usage');
 function ownedDir(p){if(!p||!path.isAbsolute(p)||fs.realpathSync(p)!==p)throw Error('proposal_private_dir');const st=fs.lstatSync(p);if(!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077))throw Error('proposal_private_dir');}
 function readPrivate(p,max){if(!path.isAbsolute(p)||fs.realpathSync(p)!==p)throw Error('proposal_private_input');ownedDir(path.dirname(p));const fd=fs.openSync(p,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);try{const s=fs.fstatSync(fd);if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077)||s.size>max||s.nlink!==1)throw Error('proposal_private_input');return fs.readFileSync(fd);}finally{fs.closeSync(fd);}}
 ownedDir(dir);
 if(prior)ownedDir(prior);
 const pdf=path.join(prior??dir,'source.pdf'),out=path.join(dir,'proposal-review.json');
 const previous=prior?JSON.parse(readPrivate(path.join(prior,'proposal-review.json'),1000000)):null;
 const costs=costFile?JSON.parse(readPrivate(costFile,32000)):null;
 if(prior&&(!previous||previous.schema!=='evercraft.systemia.proposal-formation-review.v1'||previous.source_url!==DOCOMOMO.source||previous.bid_authorized!==false||previous.send_authority!==false||!fs.existsSync(pdf)))throw Error('proposal_prior_receipt_hold');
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
 const sourceSha=createHash('sha256').update(raw).digest('hex');
 if(previous&&previous.source_sha256!==sourceSha)throw Error('proposal_prior_digest_hold');
 const text=execFileSync('pdftotext',['-layout','-enc','UTF-8',pdf,'-'],{encoding:'utf8',timeout:20000,maxBuffer:1000000});
 const pages=text.split('\f');if(pages.at(-1)?.trim()==='')pages.pop();
 const read=p=>JSON.parse(fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8'));
 const portfolio=buildScopedPortfolio({catalog:read('public/.well-known/evercraft-machine-catalog.json'),registry:read('registry/catalog.json')});
 const result=formProposalReview({pages,sourceSha,portfolio,costs});
 save(result);
 console.log(JSON.stringify({schema:result.schema,counts:result.counts,source_sha256:result.source_sha256,deadline_at:result.deadline_at,deadline_passed:result.deadline_passed,state:result.state,capability:result.tasks[0].capability_hypothesis,economics_calculated:result.economics!==null,economics:result.economics?{total_cost_cents:result.economics.total_cost_cents,reserve_cents:result.economics.reserve_cents,planning_cost_cents:result.economics.planning_cost_cents,headroom_at_budget_min_cents:result.economics.headroom_at_budget_min_cents,headroom_at_budget_max_cents:result.economics.headroom_at_budget_max_cents,assumptions_unverified:true}:null,source_reused:!!previous,private_review_saved:true,bid_authorized:false,payment_verified:false,production_modified:false}));
}
main().catch(e=>{console.error(JSON.stringify({state:'held',reason:/^proposal_[a-z_]+$/.test(e?.message||'')?e.message:'local_extractor_or_source_hold',bid_authorized:false}));process.exitCode=1;});
