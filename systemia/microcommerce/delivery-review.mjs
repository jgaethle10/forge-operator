import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildReleasePlan,materializeReleasePackage,verifyMaterializedRelease} from '../shipping/release-station.mjs';
const here=path.dirname(fileURLToPath(import.meta.url));
const products=Object.freeze({
 'field-tools-bundle':{release:'microcommerce-field-tools-bundle-review',files:[['job-estimate-kit.html','Evercraft Job Estimate Kit.html','text/html'],['job-estimate-guide.txt','Evercraft Quick Start.txt','text/plain'],['job-profit-check.html','Evercraft Job Profit Check.html','text/html'],['job-profit-guide.txt','Evercraft Job Profit Quick Start.txt','text/plain']]},
 'job-estimate-kit':{release:'microcommerce-job-estimate-review',files:[['job-estimate-kit.html','Evercraft Job Estimate Kit.html','text/html'],['job-estimate-guide.txt','Evercraft Quick Start.txt','text/plain']]},
 'job-profit-check':{release:'microcommerce-job-profit-review',files:[['job-profit-check.html','Evercraft Job Profit Check.html','text/html'],['job-profit-guide.txt','Evercraft Job Profit Quick Start.txt','text/plain']]}
});
export function buildProductReviewPackage({productId='job-estimate-kit',outputRoot,now=new Date()}={}){
 if(!Object.hasOwn(products,productId))throw Error('unknown_review_product');
 const product=products[productId];
 if(typeof outputRoot!=='string'||!path.isAbsolute(outputRoot))throw Error('absolute_private_output_required');
 const out=fs.realpathSync(outputRoot),st=fs.lstatSync(out);
 if(out!==path.resolve(outputRoot)||!st.isDirectory()||(st.mode&0o077)!==0||st.uid!==process.getuid())throw Error('private_output_required');
 const artifacts=product.files.map(([name,client_filename,mime_type])=>({path:path.join(here,'products',name),client_filename,mime_type}));
 const plan=buildReleasePlan({release_key:product.release,channel:'internal_review',audience:'owner_review',confidentiality:'owner_only',artifacts,source_refs:product.files.map(([name])=>'source:systemia/microcommerce/products/'+name),release_note:'Byte verification only. HTML browser rendering and commercial approval remain held.',now});
 const staged=materializeReleasePackage({plan,artifacts,output_root:out,overwrite:false});
 const verified=verifyMaterializedRelease({release_dir:staged.release_dir});
 if(!verified.verified)throw Error('review_package_verification_failed');
 return {schema:'evercraft.microcommerce.review-package.v1',status:'bytes_verified_review_only',product_id:productId,package_digest:verified.package_digest,artifact_count:verified.artifact_count,release_dir:staged.release_dir,browser_render_verified:false,payment_verified:false,customer_delivery_verified:false,external_send_authorized:false,publication_authorized:false,actual_revenue_cents:null};
}
export function buildJobEstimateReviewPackage(options={}){return buildProductReviewPackage({...options,productId:'job-estimate-kit'})}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{console.log(JSON.stringify(buildProductReviewPackage({outputRoot:process.argv[2],productId:process.argv[3]||'job-estimate-kit'}),null,2));}
 catch(e){console.error('review_package_held: '+e.message);process.exitCode=1;}
}
