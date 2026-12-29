import test from "node:test";
import assert from "node:assert/strict";
import {
  createHttpInferenceAdapter,
  createRavenTeamReviewExecutor,
  TEAM_REVIEW_ROLES,
} from "./team-review-runtime.mjs";

function request() {
  return {
    schema: "evercraft.nexus.team-review.request.v1",
    request_id: "tieton-proof-001",
    mission_key: "evercraft-recovery-tieton-20261005",
    work_key: "raven-command",
    work_type: "analyze",
    objective: "Review the proposed Tieton Recovery pilot. Challenge margins, capacity, attribution, deal structure, and whether the target should be held.",
    requested_team: "commissioned",
    constraints: {
      internal_analysis_only: true,
      read_only: true,
      no_external_messages: true,
      no_publication: true,
      no_deployment: true,
      no_purchase: true,
      no_payment: true,
      no_account_changes: true,
      no_credential_return: true,
    },
  };
}

test("team review requires a real inference adapter", () => {
  assert.equal(createRavenTeamReviewExecutor({ inferenceAdapter: null }), null);
});

test("HTTP inference adapter rejects Base44 as an execution provider", () => {
  assert.throws(() => createHttpInferenceAdapter({
    origin: "https://example.base44.app",
    token: "secret-secret-secret-secret-secret-secret",
  }), /legacy_provider_not_allowed/);
});

test("team review preserves independent role runs before synthesis", async () => {
  const calls = [];
  const adapter = {
    async infer({ request_id, role, prompt }) {
      calls.push({ request_id, role, prompt });
      if (role === "synthesis") {
        return {
          text: "FINAL VERDICT: GO WITH CHANGES. Validate contribution margin and capacity before choosing the wedge.",
          provider: "proof-provider",
          provider_receipt: "provider:synthesis",
        };
      }
      return {
        text: "VERDICT: GO WITH CHANGES. Role " + role + " found one bounded concern.",
        provider: "proof-provider",
        provider_receipt: "provider:" + role,
      };
    },
  };
  let tick = 0;
  const execute = createRavenTeamReviewExecutor({
    inferenceAdapter: adapter,
    now: () => new Date(1760000000000 + tick++ * 1000),
  });
  const result = await execute(request());
  assert.equal(result.status, "completed");
  assert.equal(result.results.length, TEAM_REVIEW_ROLES.length);
  assert.equal(calls.filter((row) => row.role !== "synthesis").length, TEAM_REVIEW_ROLES.length);
  assert.equal(calls.at(-1).role, "synthesis");
  assert.match(result.summary, /GO WITH CHANGES/);
  assert.equal(result.raven_receipt.base44_used, false);
  assert.equal(result.raven_receipt.external_side_effects_authorized, false);
});

test("all reviewer failures fail closed without fake synthesis", async () => {
  const execute = createRavenTeamReviewExecutor({
    inferenceAdapter: { async infer() { throw new Error("provider unavailable"); } },
  });
  const result = await execute(request());
  assert.equal(result.status, "blocked");
  assert.match(result.blocked_reason, /all raven review lanes failed/i);
});

test("consequence constraint removal is rejected before inference", async () => {
  let called = false;
  const execute = createRavenTeamReviewExecutor({
    inferenceAdapter: {
      async infer() {
        called = true;
        return { text: "should not run" };
      },
    },
  });
  const bad = request();
  bad.constraints.no_payment = false;
  await assert.rejects(() => execute(bad), /team_review_constraint_missing:no_payment/);
  assert.equal(called, false);
});

test("mandatory reviewer failure blocks synthesis and preserves receipts", async () => {
  const calls=[];
  const execute=createRavenTeamReviewExecutor({
    requiredReviewerIds:["risk","challenger"],
    inferenceAdapter:{async infer({role}){calls.push(role);if(role==="risk")throw Error("unavailable");return {text:"VERDICT: HOLD",provider_receipt:"proof:"+role};}}
  });
  const result=await execute(request());
  assert.equal(result.status,"blocked");
  assert.deepEqual(result.missing_required_reviewers,["risk"]);
  assert.equal(result.results.length,6);
  assert.equal(calls.includes("synthesis"),false);
});
test("optional reviewer failure preserves legacy bounded review", async () => {
  const execute=createRavenTeamReviewExecutor({
    requiredReviewerIds:["risk"],
    inferenceAdapter:{async infer({role}){if(role==="finance")throw Error("unavailable");return {text:"VERDICT: HOLD"};}}
  });
  const r=await execute(request());
  assert.equal(r.status,"completed");
  assert.deepEqual(r.raven_receipt.failed_reviewers,["finance"]);
});
test("empty mandatory response is not completion", async () => {
  const execute=createRavenTeamReviewExecutor({requiredReviewerIds:["risk"],inferenceAdapter:{async infer({role}){return {text:role==="risk"?"   ":"HOLD"};}}});
  assert.equal((await execute(request())).status,"blocked");
});
test("empty synthesis is not completion",async()=>{
  const execute=createRavenTeamReviewExecutor({inferenceAdapter:{async infer({role}){return {text:role==="synthesis"?"":"HOLD"};}}});
  assert.equal((await execute(request())).status,"blocked");
});
test("invalid or oversized roles and unknown mandatory IDs cannot silently truncate",()=>{
  const inferenceAdapter={async infer(){throw Error("unexpected");}};
  assert.throws(()=>createRavenTeamReviewExecutor({inferenceAdapter,roles:[]}),/invalid_review_roles/);
  assert.throws(()=>createRavenTeamReviewExecutor({inferenceAdapter,roles:Array(13).fill(TEAM_REVIEW_ROLES[0])}),/invalid_review_roles/);
  assert.throws(()=>createRavenTeamReviewExecutor({inferenceAdapter,roles:[TEAM_REVIEW_ROLES[0],TEAM_REVIEW_ROLES[0]]}),/duplicate_review_role/);
  assert.throws(()=>createRavenTeamReviewExecutor({inferenceAdapter,requiredReviewerIds:["talon"]}),/invalid_required_reviewers/);
  assert.throws(()=>createRavenTeamReviewExecutor({inferenceAdapter,requiredReviewerIds:["risk","risk"]}),/invalid_required_reviewers/);
});
test("operator mandatory configuration cannot be weakened by request or array mutation",async()=>{
  const required=["risk"];const roles=TEAM_REVIEW_ROLES.map(x=>({...x}));
  const execute=createRavenTeamReviewExecutor({roles,requiredReviewerIds:required,inferenceAdapter:{async infer({role}){if(role==="risk")throw Error("unavailable");return {text:"HOLD"};}}});
  required.length=0;roles[3].reviewer_id="different";
  const input=request();input.requiredReviewerIds=[];
  assert.equal((await execute(input)).status,"blocked");
});

test("request Academy profile cannot replace operator mandatory specialist lanes",async()=>{
  let calls=0;
  const execute=createRavenTeamReviewExecutor({requiredReviewerIds:["risk"],
    inferenceAdapter:{local_only_constraint_supported:true,async infer(){calls++;return {text:"HOLD",provider:"ollama"};}}});
  const input=request();input.work_type="research";input.review_profile="academy_research_v1";input.constraints.local_only=true;
  await assert.rejects(()=>execute(input),/academy_profile_conflicts_with_required_reviewers/);
  assert.equal(calls,0);
});
