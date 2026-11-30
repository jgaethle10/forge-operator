import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewCampaign} from './review-gate.mjs';
const cases=[
  [
    "defaults fail closed",
    {},
    "REMOTE_CONSTRAINT_UNVERIFIED"
  ],
  [
    "cost forbidden",
    {
      "travelRequired": false,
      "founderCostCents": 1,
      "meetingRequired": false,
      "physicalEventRequired": false
    },
    "REMOTE_CONSTRAINT_UNVERIFIED"
  ],
  [
    "outbound hold",
    {
      "travelRequired": false,
      "founderCostCents": 0,
      "meetingRequired": false,
      "physicalEventRequired": false
    },
    "OUTBOUND_HELD"
  ],
  [
    "release alone insufficient",
    {
      "travelRequired": false,
      "founderCostCents": 0,
      "meetingRequired": false,
      "physicalEventRequired": false,
      "outboundHold": true,
      "outreachReleaseReceipt": "synthetic"
    },
    "OUTBOUND_HELD"
  ],
  [
    "hold off alone insufficient",
    {
      "travelRequired": false,
      "founderCostCents": 0,
      "meetingRequired": false,
      "physicalEventRequired": false,
      "outboundHold": false
    },
    "OUTBOUND_HELD"
  ],
  [
    "single review",
    {
      "travelRequired": false,
      "founderCostCents": 0,
      "meetingRequired": false,
      "physicalEventRequired": false,
      "outboundHold": false,
      "outreachReleaseReceipt": "synthetic"
    },
    "INTRO_REVIEW_READY"
  ],
  [
    "sent no repeat",
    {
      "travelRequired": false,
      "founderCostCents": 0,
      "meetingRequired": false,
      "physicalEventRequired": false,
      "sentReceipt": "synthetic"
    },
    "AWAITING_LIBRARY"
  ],
  [
    "decline",
    {
      "travelRequired": false,
      "founderCostCents": 0,
      "meetingRequired": false,
      "physicalEventRequired": false,
      "libraryDecision": "no"
    },
    "CLOSED"
  ],
  [
    "pause",
    {
      "travelRequired": false,
      "founderCostCents": 0,
      "meetingRequired": false,
      "physicalEventRequired": false,
      "libraryDecision": "not_now"
    },
    "PAUSED"
  ],
  [
    "unproven consent",
    {
      "travelRequired": false,
      "founderCostCents": 0,
      "meetingRequired": false,
      "physicalEventRequired": false,
      "libraryDecision": "yes"
    },
    "CONSENT_UNVERIFIED"
  ],
  [
    "unknown funds",
    {
      "travelRequired": false,
      "founderCostCents": 0,
      "meetingRequired": false,
      "physicalEventRequired": false,
      "libraryDecision": "yes",
      "consentReceipt": "synthetic"
    },
    "FUNDING_UNRECONCILED"
  ],
  [
    "wrong donation destination",
    {
      "travelRequired": false,
      "founderCostCents": 0,
      "meetingRequired": false,
      "physicalEventRequired": false,
      "libraryDecision": "yes",
      "consentReceipt": "synthetic-consent",
      "confirmedGoalCents": 3500000,
      "targetReceipt": "synthetic-target",
      "donationUrl": "https://example.com"
    },
    "FUNDING_UNRECONCILED"
  ],
  [
    "release held",
    {
      "travelRequired": false,
      "founderCostCents": 0,
      "meetingRequired": false,
      "physicalEventRequired": false,
      "libraryDecision": "yes",
      "consentReceipt": "synthetic-consent",
      "confirmedGoalCents": 3500000,
      "targetReceipt": "synthetic-target",
      "donationUrl": "https://www.gofundme.com/f/support-friends-of-the-kittitas-gilmour-library"
    },
    "RELEASE_HELD"
  ],
  [
    "human release only",
    {
      "travelRequired": false,
      "founderCostCents": 0,
      "meetingRequired": false,
      "physicalEventRequired": false,
      "libraryDecision": "yes",
      "consentReceipt": "synthetic-consent",
      "confirmedGoalCents": 3500000,
      "targetReceipt": "synthetic-target",
      "donationUrl": "https://www.gofundme.com/f/support-friends-of-the-kittitas-gilmour-library",
      "runtimeAdmissionReceipt": "synthetic",
      "browserTestReceipt": "synthetic",
      "qrTestReceipt": "synthetic",
      "complianceReceipt": "synthetic",
      "finalLibraryReleaseReceipt": "synthetic"
    },
    "HUMAN_RELEASE_REVIEW"
  ]
];
for(const [label,input,expected] of cases)test(label,()=>{const r=reviewCampaign(input);assert.equal(r.status,expected);for(const key of ['automaticSend','automaticPublish','automaticPayment','newScheduler'])assert.equal(r[key],false)});
