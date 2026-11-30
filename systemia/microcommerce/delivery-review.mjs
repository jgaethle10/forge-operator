import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildReleasePlan,materializeReleasePackage,verifyMaterializedRelease} from '../../shipping/release-station.mjs';
const here=path.dirname(fileURLToPath(import.meta.url));
export function buildJobEstimateReviewPackage({outputRoot,now=new Date()}={}){
 if(typeof outputRoot!=='string'||!path.isAbsolute(outputRoot))throw Error('absolute_private_output_required');
 const out=fs.realpathSync(outputRoot),st=fs.lstatSync(out);
 if(out!==path.resolve(outputRoot)||!st.isDirectory()||(st.mode&0o077)!==0||st.uid!==process.getuid())throw Error('private_output_required');
 const artifacts=[
 {path:path.join(here,'products/job-estimate-kit.html'),client_filename:'Evercraft Job Estimate Kit.html',mime_type:'text/html'},
 {path:path.join(here,'products/job-estimate-guide.txt'),client_filename:'Evercraft Quick Start.txt',mime_type:'text/plain'}
 ];
 const plan=buildReleasePlan({release_key:'microcommerce-job-estimate-review',channel:'internal_review',audience:'owner_review',confidentiality:'owner_only',artifacts,source_refs:['source:systemia/microcommerce/products/job-estimate-kit.html','source:systemia/microcommerce/products/job-estimate-guide.txt'],release_note:'Byte verification only. HTML browser rendering and commercial approval remain held.',now});
 const staged=materializeReleasePackage({plan,artifacts,output_root:out,overwrite:false});
 const verified=verifyMaterializedRelease({release_dir:staged.release_dir});
 if(!verified.verified)throw Error('review_package_verification_failed');
 return {schema:'evercraft.microcommerce.review-package.v1',status:'bytes_verified_review_only',package_digest:verified.package_digest,artifact_count:verified.artifact_count,release_dir:staged.release_dir,browser_render_verified:false,payment_verified:false,customer_delivery_verified:false,external_send_authorized:false,publication_authorized:false,actual_revenue_cents:null};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{console.log(JSON.stringify(buildJobEstimateReviewPackage({outputRoot:process.argv[2]}),null,2));}
 catch(e){console.error('review_package_held: '+e.message);process.exitCode=1;}
}
