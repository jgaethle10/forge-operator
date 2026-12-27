import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {prepareDemandOffers} from './demand-offer-preparation.mjs';
import {buildScopedPortfolio} from '../saban/revenue-swarm.mjs';
const read=p=>JSON.parse(fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8'));
const ctx={now:new Date('2026-11-28T16:00:00Z'),portfolio:buildScopedPortfolio({catalog:read('public/.well-known/evercraft-machine-catalog.json'),registry:read('registry/catalog.json')}),painIndex:read('public/.well-known/evercraft-pain-index.json')};
const raw={prospect_key:'fixture:offer',business:'Example Store',source_kind:'client_request',observed_at:'2026-11-27T12:00:00Z',evidence_refs:['fixture:request'],demand_evidence_ref:'fixture:request',demand_text:'We need technical SEO and search visibility for Shopify.',offer_review:{capability_source:'machine_offer',capability_key:'audit-center-website-audit-machine-v1',source_ref:'fixture:request',source_current:true,buyer_identity_checked:true,response_channel_checked:true,history_reviewed:true,contact_suppressed:false,capacity_reviewed:true,delivery_scope_reviewed:true,buyer_need_summary:'Technical SEO for the Shopify storefront.',deliverable:'a public homepage audit with five prioritized fixes.',acceptance_criteria:'Five findings with evidence and next steps.',next_question:'Which public page should we examine first?',proof_url:'https://example.test/proof',proof_checked:true,price_reviewed:true,offer_key:'quick',price_usd:49}};
test('specific reviewed need becomes exact draft, not send authority',()=>{const r=prepareDemandOffers([raw],ctx).rows[0];assert.equal(r.state,'draft_for_owner_review');assert.equal(r.proposed_price_usd,49);assert.ok(r.draft.body.includes(raw.offer_review.buyer_need_summary));assert.equal(r.send_authority,false);assert.equal(r.checkout_authority,false);});
test('unreviewed evidence, mismatched offer or missing proof holds',()=>{for(const patch of [{history_reviewed:false},{source_ref:'wrong'},{capability_key:'findmypart-paid-hunt-v1'},{proof_checked:false},{contact_suppressed:true}])assert.equal(prepareDemandOffers([{...raw,offer_review:{...raw.offer_review,...patch}}],ctx).rows[0].draft,null);});
test('price mismatch produces a scope draft without invented fee',()=>{const r=prepareDemandOffers([{...raw,offer_review:{...raw.offer_review,price_usd:999}}],ctx).rows[0];assert.equal(r.proposed_price_usd,null);assert.ok(!r.draft.body.includes('$999'));});
test('opt-out, expired or duplicate candidate cannot create a draft',()=>{for(const signals of [[{...raw,opted_out:true}],[{...raw,deadline_at:'2026-11-27'}],[raw,{...raw}]])assert.equal(prepareDemandOffers(signals,ctx).counts.reviewed_drafts,0);});

import os from 'node:os';
import path from 'node:path';
import {executeOfferPreparation} from './demand-offer-execution.mjs';
test('private runner actually prepares a durable exact draft and reuses identical packet',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'offer-execution-'));
 try{
  const input=path.join(dir,'input.json');
  fs.writeFileSync(input,JSON.stringify({schema:'evercraft.systemia.offer-preparation-input.v1',observed_at:ctx.now.toISOString(),external_effects_authorized:false,signals:[raw]}),{mode:0o600});
  const args={input,outputDirectory:dir,...ctx};
  const r=executeOfferPreparation(args);
  assert.equal(r.counts.reviewed_drafts,1);assert.equal(r.send_authority,false);
  const file=path.join(dir,'offer-'+r.packet_sha256+'.json');
  assert.equal(fs.statSync(file).mode&0o777,0o600);
  assert.equal(JSON.parse(fs.readFileSync(file)).result.rows[0].proposed_price_usd,49);
  assert.equal(executeOfferPreparation(args).reused,true);
  assert.throws(()=>executeOfferPreparation({...args,now:new Date(+ctx.now+25*3600000)}));
  fs.chmodSync(input,0o644);
  assert.throws(()=>executeOfferPreparation(args));
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
