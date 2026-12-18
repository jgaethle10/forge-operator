# Opportunity Directory / YTP resource review bridge

References: #2648 / #2650 (Opportunity Directory), #2672 / #2674 (Yakima Tax Pros).
Status: source candidate only; neither production activation nor BBSI agreement is asserted.

The public directory accepts general business-resource inquiries addressed only to Evercraft. The inquiry is not consent for a third-party introduction. A reviewer may discuss options, confirm the specific participant and scope, obtain current explicit permission, then construct a minimal `evercraft.directory-resource-review.v1` envelope: need, general region, ownerReviewed, consentToIntroduction and schema only. No applicant identity, employee records, tax documents, or contact data are admitted by this bridge.

Employer needs (hiring, payroll, safety, benefits) use the existing YTP employer_support lane. Tax and bookkeeping use verified professional lanes. Operations stays with Evercraft. Work-seeker inquiries remain internal; this is not a staffing placement service. A candidate requires all existing YTP verification, availability, publication and partner approval flags. BBSI is only a proposed resource partner, not a configured or active provider. The existing prepareIntroduction gate additionally requires current consent, selected participant and human approval, and returns authorized_not_sent. No message is sent by either pure module.

Any future pilot must be explicitly agreed, nonexclusive and permission-based; no lead volumes, fees, shared lists or guarantees. Owner review and consent evidence must be verified by the existing authorized service, not trusted from a public form or caller-supplied flags. Do not add a second intake service, CRM or scheduler. Systemia/Kaidance integration is pending live receipt proof.
