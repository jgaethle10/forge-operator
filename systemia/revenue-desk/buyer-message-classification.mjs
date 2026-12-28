// Separate buyer-side requests from platform notifications and employment offers.
// Pure deterministic review; never follow links or infer consent from mail text.
const jobDomain=/(?:^|\.)(?:indeed\.com|ziprecruiter\.com|glassdoor\.com|linkedin\.com|monster\.com|careerbuilder\.com)$/i;
const jobCta=/\b(?:apply now|view job|view (?:the )?job description|job alert|jobs like this|recommended jobs|job recommendations|update your (?:job seeker )?profile)\b/i;
const jobFields=/\b(?:job type|work setting|salary|employment type|job description|job recommendations|job alert)\s*:/i;
const profile=/\b(?:your background|your experience|your profile|your skills)\b/i;
const hirePersonal=/\b(?:apply (?:for|to) (?:this|the) (?:job|role|position)|submit your (?:resume|cv)|we(?:'re| are) hiring for (?:a|an) (?:role|position)|job interview|employment application)\b/i;
const buyerAsk=/\b(?:can you|could you|would you|please (?:send|provide|quote|confirm|let me know)|how much|what (?:is|are|would)|we (?:need|want|would like)|i (?:need|want|would like)|send (?:me|us) (?:a|the)|ready to (?:start|proceed))\b/i;
const commercialObject=/\b(?:quote|estimate|pricing|price|cost|budget|proposal|deliverable|service|project|repair|part|component|website|video|software|automation|report|design|audit|turnaround|availability|delivery|invoice|work|consult(?:ing|ant)?|help|build|create|fix|source|provide)\b/i;
export function classifyBuyerText({text='',sender='',listId='',precedence=''}={}){
 if(typeof text!=='string'||text.length>20000)return 'unreadable';
 const domain=String(sender).split('@').pop();
 const job=jobCta.test(text)&&(jobDomain.test(domain)||jobFields.test(text)||profile.test(text));
 if(job||hirePersonal.test(text))return 'employment_or_job_notification';
 if(listId||/^(?:bulk|list|junk)$/i.test(String(precedence).trim()))return 'bulk_or_list_notification';
 // "interested in", a bare price, or a standalone service keyword is not a request.
 if(buyerAsk.test(text)&&commercialObject.test(text))return 'buyer_request_clue';
 return 'no_buyer_request_clue';
}
