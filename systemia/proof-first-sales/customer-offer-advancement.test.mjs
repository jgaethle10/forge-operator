import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {advanceCustomerOffers,executeCustomerOffers} from './customer-offer-advancement.mjs';
import {buildScopedPortfolio} from '../saban/revenue-swarm.mjs';
const read=p=>JSON.parse(fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8'));
const now=new Date('2026-12-06T09:00:00Z'),at='2026-12-06T08:45:00Z';
const ctx={now,portfolio:buildScopedPortfolio({catalog:read('public/.well-known/evercraft-machine-catalog.json'),registry:read('registry/catalog.json')}),painIndex:read('public/.well-known/evercraft-pain-index.json')};
const excerpt='Can you provide a quote? We need technical SEO and search visibility for Shopify.';
const hash=s=>createHash('sha256').update(s).digest('hex');
const ref='gmail-message:msg1',key='audit-center-website-audit-machine-v1';
const row={message_id:'msg1',thread_id:'thread1',recipient:'buyer@example.test',evidence_ref:ref,observed_at:at,excerpt,excerpt_sha256:hash(excerpt),state:'current_request_review',hypotheses:[{key,evidence_ref:ref,match_score:103}],qualified:false,contact_authorized:false,payment_verified:false};
const packet=rows=>({schema:'evercraft.systemia.owned-reply-review.v1',observed_at:at,review_only:true,external_effects_authorized:false,send_authority:false,provider_write_performed:false,rows});
const review={message_id:row.message_id,thread_id:row.thread_id,recipient:row.recipient,excerpt_sha256:row.excerpt_sha256,source_ref:ref,reviewed_at:at,external_effects_authorized:false,current_thread_checked:true,history_reviewed:true,contact_suppressed:false,unfulfilled_commitment:false,unanswered_outbound:0,business:'Example Store',offer_review:{capability_source:'machine_offer',capability_key:key,source_current:true,buyer_identity_checked:true,response_channel_checked:true,capacity_reviewed:true,delivery_scope_reviewed:true,buyer_need_summary:'Technical SEO for Shopify',deliverable:'a public homepage audit with five prioritized fixes.',acceptance_criteria:'Five evidence-backed findings.',next_question:'Which public page should we examine first?',proof_url:'https://example.test/proof',proof_checked:true,price_reviewed:true,offer_key:'quick',price_usd:49}};
test('customer request advances directly to exact bound private offer',()=>{
 const r=advanceCustomerOffers({...ctx,packets:[packet([row])],reviews:[review]});
 assert.equal(r.counts.advanced,1);assert.equal(r.rows[0].proposed_price_usd,49);assert.equal(r.rows[0].binding.thread_id,row.thread_id);assert.equal(r.send_authority,false);
});
test('stale, changed, suppressed, duplicate and outstanding work reviews cannot advance',()=>{
 for(const patch of [{reviewed_at:'2026-12-05T09:00:00Z'},{excerpt_sha256:'x'},{recipient:'other@example.test'},{unfulfilled_commitment:true},{contact_suppressed:true},{unanswered_outbound:2},{external_effects_authorized:true}]){
 assert.equal(advanceCustomerOffers({...ctx,packets:[packet([row])],reviews:[{...review,...patch}]}).counts.advanced,0);}
 assert.equal(advanceCustomerOffers({...ctx,packets:[packet([row])],reviews:[review,review]}).counts.advanced,0);
 const opt={...row,message_id:'stop',thread_id:'thread2',evidence_ref:'gmail-message:stop',excerpt:'Not interested',excerpt_sha256:hash('Not interested'),state:'suppression_review'};
 assert.equal(advanceCustomerOffers({...ctx,packets:[packet([row,opt])],reviews:[review]}).counts.advanced,0);
});
test('actual private execution saves one exact offer packet and reuses it',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'customer-offer-'));
 try{const input=path.join(dir,'input.json');fs.writeFileSync(input,JSON.stringify({schema:'evercraft.systemia.customer-offer-input.v1',observed_at:at,external_effects_authorized:false,packets:[packet([row])],reviews:[review]}),{mode:0o600});
 const args={...ctx,input,outputDirectory:dir},r=executeCustomerOffers(args);
 assert.equal(r.counts.advanced,1);assert.equal(executeCustomerOffers(args).reused,true);
 const out=path.join(dir,'customer-offer-'+r.packet_sha256+'.json');assert.equal(fs.statSync(out).mode&0o777,0o600);
 assert.equal(JSON.parse(fs.readFileSync(out)).rows[0].binding.recipient,row.recipient);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
