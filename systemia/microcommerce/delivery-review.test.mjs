import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {buildJobEstimateReviewPackage,buildProductReviewPackage} from './delivery-review.mjs';
import {verifyMaterializedRelease} from '../shipping/release-station.mjs';
test('existing Shipping materializes exact bytes without implying sale, render or delivery',()=>{
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'microcommerce-shipping-')));
 try{
 const r=buildJobEstimateReviewPackage({outputRoot:root});
 assert.equal(r.status,'bytes_verified_review_only');assert.equal(r.artifact_count,2);
 assert.equal(r.payment_verified,false);assert.equal(r.customer_delivery_verified,false);assert.equal(r.browser_render_verified,false);assert.equal(r.actual_revenue_cents,null);assert.equal(r.external_send_authorized,false);
 assert.throws(()=>buildJobEstimateReviewPackage({outputRoot:root}),/release_directory_exists/);
 fs.appendFileSync(path.join(r.release_dir,'Evercraft Quick Start.txt'),'tampered');
 assert.equal(verifyMaterializedRelease({release_dir:r.release_dir}).verified,false);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
test('reject public output directory and relative path',()=>{
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'microcommerce-shipping-public-')));
 try{fs.chmodSync(root,0o755);assert.throws(()=>buildJobEstimateReviewPackage({outputRoot:root}),/private_output_required/);assert.throws(()=>buildJobEstimateReviewPackage({outputRoot:'.'}),/absolute_private_output_required/);}
 finally{fs.rmSync(root,{recursive:true,force:true})}
});

test('both products share Shipping but preserve distinct release keys and digests',()=>{
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'microcommerce-two-products-')));
 try{
 const estimate=buildProductReviewPackage({outputRoot:root,productId:'job-estimate-kit'});
 const profit=buildProductReviewPackage({outputRoot:root,productId:'job-profit-check'});
 assert.equal(profit.product_id,'job-profit-check');assert.equal(profit.artifact_count,2);
 assert.notEqual(estimate.package_digest,profit.package_digest);assert.notEqual(estimate.release_dir,profit.release_dir);
 assert.equal(profit.browser_render_verified,false);assert.equal(profit.customer_delivery_verified,false);
 assert.equal(verifyMaterializedRelease({release_dir:profit.release_dir}).verified,true);
 assert.throws(()=>buildProductReviewPackage({outputRoot:root,productId:'../unknown'}),/unknown_review_product/);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});

test('bundle contains exactly the four separately verified product artifacts and no external authority',()=>{
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'microcommerce-bundle-')));
 try{
 const a=buildProductReviewPackage({outputRoot:root,productId:'job-estimate-kit'});
 const b=buildProductReviewPackage({outputRoot:root,productId:'job-profit-check'});
 const bundle=buildProductReviewPackage({outputRoot:root,productId:'field-tools-bundle'});
 assert.equal(bundle.product_id,'field-tools-bundle');assert.equal(bundle.artifact_count,4);
 const manifest=r=>JSON.parse(fs.readFileSync(path.join(r.release_dir,'manifest.json'),'utf8'));
 const entries=r=>manifest(r).artifacts.map(x=>[x.client_filename,x.sha256,x.size_bytes]);
 const expected=[...entries(a),...entries(b)].sort((x,y)=>x[0].localeCompare(y[0]));
 assert.deepEqual(entries(bundle).sort((x,y)=>x[0].localeCompare(y[0])),expected);
 assert.equal(verifyMaterializedRelease({release_dir:bundle.release_dir}).verified,true);
 assert.equal(bundle.payment_verified,false);assert.equal(bundle.customer_delivery_verified,false);
 assert.equal(bundle.publication_authorized,false);assert.equal(bundle.external_send_authorized,false);assert.equal(bundle.actual_revenue_cents,null);
 assert.throws(()=>buildProductReviewPackage({outputRoot:root,productId:'field-tools-bundle'}),/release_directory_exists/);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
