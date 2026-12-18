import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {draftCampaignLink} from '../systemia/clients/client001/measurement-runtime.mjs';

const html=fs.readFileSync('public/clients/on-the-go/review/index.html','utf8');
const host='customer.example.invalid';

function emailTag(query){
 const match=html.match(/const inquirySourceCodes=Object\.freeze\(\{[\s\S]*?\}\);[\s\S]*?function inquirySourceCode\(\)\{[\s\S]*?^\}/m);
 assert.ok(match,'Expected the reviewed static inquiry-source code');
 return vm.runInNewContext(match[0]+'\ninquirySourceCode();',
  {Object,URLSearchParams,window:{location:{search:query}}});
}

test('Client001 source labels are bounded bilingual and never generated from arbitrary input',()=>{
 assert.equal(emailTag('?otg_source=fb-post'),'OTG-FB-POST');
 assert.equal(emailTag('?otg_source=fb-reel'),'OTG-FB-REEL');
 assert.equal(emailTag('?otg_source=ig-reel'),'OTG-IG-REEL');
 assert.equal(emailTag('?otg_source=qr'),'OTG-QR');
 assert.equal(emailTag('?otg_source=partner'),'OTG-PARTNER');
 assert.equal(emailTag(''),'OTG-WEB');
 assert.equal(emailTag('?otg_source=arbitrary'), 'OTG-WEB');
 assert.equal(emailTag('?otg_source=%0A%3Cscript%3E'), 'OTG-WEB');
 assert.doesNotMatch(html,/emailSourceLabel|emailRef|refCode/);
 assert.match(html,/const subject=ref==='OTG-WEB'\?t\.emailSubject/);
 assert.match(html,/t\.emailSubject\+' \['\+ref\+'\]'/);
 assert.match(html,/const body=\[t\.emailBody/);
 assert.doesNotMatch(html,/t\.emailSourceLabel\+' '\+ref/);
 assert.doesNotMatch(html,/<script[^>]*\bsrc=/);
 assert.doesNotMatch(html,/navigator\.sendBeacon|gtag\(|fbq\(|localStorage\.setItem|document\.cookie\s*=/);
});

test('campaign URL drafts preserve matching customer email code, with no sale or invoice implied',()=>{
 const v=draftCampaignLink({
  baseUrl:'https://'+host+'/review/',
  approvedHost:host,source:'evercraft_social',campaign:'fb-reel'
 });
 assert.equal(v.state,'DRAFT_DO_NOT_PUBLISH');
 assert.equal(v.prepared_email_reference,'OTG-FB-REEL');
 assert.equal(v.prepared_email_reference_is_not_a_sent_inquiry,true);
 assert.equal(v.customer_action_observed,false);
 const url=new URL(v.url);
 assert.equal(url.searchParams.get('otg_source'),'fb-reel');
 assert.equal(url.searchParams.get('utm_source'),'evercraft_social');
 assert.equal(url.searchParams.get('utm_campaign'),'fb-reel');
 assert.equal(emailTag(url.search),'OTG-FB-REEL');
});

test('incompatible source/campaign combinations cannot receive a misleading mail source tag',()=>{
 assert.throws(()=>draftCampaignLink({
  baseUrl:'https://'+host+'/',approvedHost:host,
  source:'search',campaign:'fb-reel'
 }),/campaign_source_mismatch/);
 const generic=draftCampaignLink({
  baseUrl:'https://'+host+'/',approvedHost:host,
  source:'evercraft_social',campaign:'winter-service'
 });
 assert.equal(generic.prepared_email_reference,null);
 assert.equal(new URL(generic.url).searchParams.has('otg_source'),false);
 assert.equal(emailTag(new URL(generic.url).search),'OTG-WEB');
 const partner=draftCampaignLink({
  baseUrl:'https://'+host+'/',approvedHost:host,
  source:'referral',campaign:'partner'
 });
 assert.equal(emailTag(new URL(partner.url).search),'OTG-PARTNER');
});

test('direct service inquiry retains plain subject and no referral jargon',()=>{
 assert.match(html,/const subject=ref==='OTG-WEB'\?t\.emailSubject/);
 assert.doesNotMatch(html,/emailSourceLabel|emailRef|refCode/);
 assert.equal(emailTag(''),'OTG-WEB');
});
test('preview stays nonbooking and no analytics event collection or client financial workflow is added',()=>{
 assert.match(html,/NOT YET LIVE FOR CUSTOMERS/);
 assert.match(html,/No complicated forms/);
 assert.match(html,/mailto:onthegomobileoilchange@outlook\.com/);
 assert.match(html,/tel:\+15098335025/);
 assert.doesNotMatch(html,/client001\/measure|client001-revenue-evidence\.mjs/);
});
