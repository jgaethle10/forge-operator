import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { EvercraftIdentity, IdentityRateLimiter } from "./identity.mjs";
import { EvercraftPassport } from "../passport/passport.mjs";
import { verifyEvercraftSession, authorizeEvercraftHome } from "../evercraft-home/identity.mjs";

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "evercraft-identity-"));

test("owner bootstrap stores only salted credential material", () => {
  const stateDir = temp();
  try {
    const identity = new EvercraftIdentity({ stateDir });
    const result = identity.bootstrapOwner({
      subjectRef: "user:owner",
      login: "owner",
      displayName: "Owner",
      password: "correct horse battery staple 2026",
      authorityReceiptRef: "manual:owner-bootstrap:001",
      createdAt: "2026-09-29T16:00:00Z",
    });
    assert.equal(result.state, "bootstrapped");
    const stored = identity.getSubject("user:owner");
    assert.equal(stored.credential.scheme, "scrypt-v1");
    assert.notEqual(stored.credential.hash, "correct horse battery staple 2026");
    assert.equal(JSON.stringify(stored).includes("correct horse battery staple 2026"), false);
  } finally {
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

test("valid credentials issue a Home-compatible signed session", () => {
  const stateDir = temp();
  try {
    const identity = new EvercraftIdentity({ stateDir });
    identity.bootstrapOwner({
      subjectRef: "user:owner",
      login: "owner",
      displayName: "Owner",
      password: "correct horse battery staple 2026",
      authorityReceiptRef: "manual:owner-bootstrap:001",
    });
    const authentication = identity.authenticatePassword({
      login: "owner",
      password: "correct horse battery staple 2026",
    });
    const issued = identity.issueSession(authentication, {
      signingSecret: "identity-test-signing-secret-0123456789",
      ttlSeconds: 900,
      now: new Date("2026-09-29T16:10:00Z"),
    });
    const verified = verifyEvercraftSession(
      issued.token,
      "identity-test-signing-secret-0123456789",
      { now: new Date("2026-09-29T16:11:00Z") }
    );
    assert.equal(verified.subject_ref, "user:owner");
    assert.equal(verified.display_name, "Owner");
  } finally {
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

test("invalid credentials fail closed", () => {
  const stateDir = temp();
  try {
    const identity = new EvercraftIdentity({ stateDir });
    identity.bootstrapOwner({
      subjectRef: "user:owner",
      login: "owner",
      displayName: "Owner",
      password: "correct horse battery staple 2026",
      authorityReceiptRef: "manual:owner-bootstrap:001",
    });
    assert.throws(
      () => identity.authenticatePassword({ login: "owner", password: "wrong password that is long enough" }),
      /identity_credentials_invalid/
    );
    assert.throws(
      () => identity.authenticatePassword({ login: "missing", password: "wrong password that is long enough" }),
      /identity_credentials_invalid/
    );
  } finally {
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

test("bootstrap is one-time and cannot silently replace the owner", () => {
  const stateDir = temp();
  try {
    const identity = new EvercraftIdentity({ stateDir });
    identity.bootstrapOwner({
      subjectRef: "user:owner",
      login: "owner",
      displayName: "Owner",
      password: "correct horse battery staple 2026",
      authorityReceiptRef: "manual:owner-bootstrap:001",
    });
    assert.throws(() => identity.bootstrapOwner({
      subjectRef: "user:attacker",
      login: "owner2",
      displayName: "Attacker",
      password: "another sufficiently long password 2026",
      authorityReceiptRef: "manual:bad",
    }), /identity_bootstrap_already_completed/);
  } finally {
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

test("rate limiter blocks repeated failures and clears on success", () => {
  const limiter = new IdentityRateLimiter({ maxFailures: 3, windowMs: 1000, blockMs: 5000 });
  limiter.assertAllowed("owner@127.0.0.1", 100);
  limiter.recordFailure("owner@127.0.0.1", 100);
  limiter.recordFailure("owner@127.0.0.1", 200);
  limiter.recordFailure("owner@127.0.0.1", 300);
  assert.throws(() => limiter.assertAllowed("owner@127.0.0.1", 400), /identity_login_rate_limited/);
  limiter.recordSuccess("owner@127.0.0.1");
  limiter.assertAllowed("owner@127.0.0.1", 500);
});


test("session signing keys rotate without downtime and retired keys fail closed", () => {
  const stateDir = temp();
  try {
    const identity = new EvercraftIdentity({ stateDir });
    identity.bootstrapOwner({
      subjectRef: "user:owner",
      login: "owner",
      displayName: "Owner",
      password: "correct horse battery staple 2026",
      authorityReceiptRef: "manual:owner-bootstrap:001",
    });
    const auth = identity.authenticatePassword({
      login: "owner",
      password: "correct horse battery staple 2026",
    });

    const oldSecret = "old-signing-secret-01234567890123456789";
    const newSecret = "new-signing-secret-01234567890123456789";
    const oldSession = identity.issueSession(auth, {
      signingSecret: oldSecret,
      signingKeyId: "key-2026-09-a",
      ttlSeconds: 900,
      now: new Date("2026-09-29T16:10:00Z"),
    });

    const duringRotation = verifyEvercraftSession(
      oldSession.token,
      {
        "key-2026-09-a": oldSecret,
        "key-2026-09-b": newSecret,
      },
      { now: new Date("2026-09-29T16:11:00Z") }
    );
    assert.equal(duringRotation.signing_key_id, "key-2026-09-a");

    assert.throws(
      () => verifyEvercraftSession(
        oldSession.token,
        { "key-2026-09-b": newSecret },
        { now: new Date("2026-09-29T16:11:00Z") }
      ),
      /session_signing_key_unknown/
    );

    const newSession = identity.issueSession(auth, {
      signingSecret: newSecret,
      signingKeyId: "key-2026-09-b",
      ttlSeconds: 900,
      now: new Date("2026-09-29T16:12:00Z"),
    });
    const verifiedNew = verifyEvercraftSession(
      newSession.token,
      { "key-2026-09-b": newSecret },
      { now: new Date("2026-09-29T16:13:00Z") }
    );
    assert.equal(verifiedNew.signing_key_id, "key-2026-09-b");
  } finally {
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

test("individual and subject-wide session revocation fail closed", () => {
  const stateDir = temp();
  try {
    const identity = new EvercraftIdentity({ stateDir });
    identity.bootstrapOwner({
      subjectRef: "user:owner",
      login: "owner",
      displayName: "Owner",
      password: "correct horse battery staple 2026",
      authorityReceiptRef: "manual:owner-bootstrap:001",
    });
    const auth = identity.authenticatePassword({
      login: "owner",
      password: "correct horse battery staple 2026",
    });
    const secret = "revocation-signing-secret-0123456789012345";

    const first = identity.issueSession(auth, {
      signingSecret: secret,
      signingKeyId: "key-a",
      now: new Date("2026-09-29T16:10:00Z"),
    });
    const firstVerified = verifyEvercraftSession(
      first.token,
      { "key-a": secret },
      { now: new Date("2026-09-29T16:11:00Z") }
    );
    assert.equal(identity.assertSessionActive(firstVerified).active, true);

    identity.revokeSession({
      sessionId: firstVerified.session_id,
      subjectRef: firstVerified.subject_ref,
      at: "2026-09-29T16:11:30Z",
      reason: "test_single_logout",
    });
    assert.throws(() => identity.assertSessionActive(firstVerified), /session_revoked/);

    const second = identity.issueSession(auth, {
      signingSecret: secret,
      signingKeyId: "key-a",
      now: new Date("2026-09-29T16:12:00Z"),
    });
    const secondVerified = verifyEvercraftSession(
      second.token,
      { "key-a": secret },
      { now: new Date("2026-09-29T16:12:30Z") }
    );
    assert.equal(identity.assertSessionActive(secondVerified).active, true);

    identity.revokeSubjectSessions({
      subjectRef: "user:owner",
      at: "2026-09-29T16:13:00Z",
      reason: "test_logout_everywhere",
    });
    assert.throws(() => identity.assertSessionActive(secondVerified), /session_subject_revoked/);

    const third = identity.issueSession(auth, {
      signingSecret: secret,
      signingKeyId: "key-a",
      now: new Date("2026-09-29T16:14:00Z"),
    });
    const thirdVerified = verifyEvercraftSession(
      third.token,
      { "key-a": secret },
      { now: new Date("2026-09-29T16:14:30Z") }
    );
    assert.equal(identity.assertSessionActive(thirdVerified).active, true);
  } finally {
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

test("operator enrollment creates independent identity without Passport or compute authority", () => {
 const root=temp();
 try {
  const stateDir=path.join(root,"identity"),identity=new EvercraftIdentity({stateDir});
  identity.bootstrapOwner({subjectRef:"user:owner",login:"owner",displayName:"Owner",password:"owner test password 2026",authorityReceiptRef:"fixture:owner"});
  const ownerBefore=identity.getSubject("user:owner");
  const password="participant test password 2026";
  const approval="sha256:"+"a".repeat(64),consent="sha256:"+"b".repeat(64);
  const req={ownerSubjectRef:"user:owner",login:"researcher",displayName:"Synthetic researcher",password,authorityReceiptRef:approval,consentReceiptRef:consent};
  const verifyEnrollment=x=>({...x,approved:true,adult_eligibility_verified:true,expires_at:new Date(Date.now()+60000).toISOString()});
  assert.throws(()=>identity.provisionAcademyParticipant(req),/evidence_required/);
  assert.throws(()=>identity.provisionAcademyParticipant({...req,verifyEnrollment:x=>({...verifyEnrollment(x),adult_eligibility_verified:false})}),/denied/);
  assert.throws(()=>identity.provisionAcademyParticipant({...req,verifyEnrollment:x=>({...verifyEnrollment(x),login:"other"})}),/denied/);
  assert.throws(()=>identity.provisionAcademyParticipant({...req,verifyEnrollment:x=>({...verifyEnrollment(x),expires_at:"2000-01-01T00:00:00Z"})}),/denied/);
  assert.equal(identity.subjectForLogin("researcher"),null);
  assert.throws(()=>identity.provisionAcademyParticipant({...req,login:"owner",verifyEnrollment}),/login_exists/);
  const result=identity.provisionAcademyParticipant({...req,verifyEnrollment});
  assert.equal(result.state,"provisioned");
  assert.equal(result.passport_grants_issued,false);
  assert.equal(result.compute_entitlement_issued,false);
  assert.match(result.subject.subject_ref,/^user:academy:[a-f0-9]{64}$/);
  assert.deepEqual(identity.getSubject("user:owner"),ownerBefore);
  assert.equal(JSON.stringify(result).includes(password),false);
  assert.equal(JSON.stringify(identity.getSubject(result.subject.subject_ref)).includes(password),false);
  assert.equal(identity.authenticatePassword({login:"researcher",password}).subject_ref,result.subject.subject_ref);
  assert.throws(()=>identity.authenticatePassword({login:"owner",password}),/credentials_invalid/);
  assert.throws(()=>identity.provisionAcademyParticipant({...req,login:"another",verifyEnrollment}),/already_used_or_held/);
  assert.throws(()=>identity.provisionAcademyParticipant({...req,ownerSubjectRef:result.subject.subject_ref,login:"another",verifyEnrollment}),/owner_required/);
  const passport=new EvercraftPassport({stateDir:path.join(root,"passport")});
  const auth=identity.authenticatePassword({login:"researcher",password});
  for(const scope of ["home.read","home.research.pilot","home.contribution.submit"])
   assert.throws(()=>authorizeEvercraftHome(passport,auth,{scope}),/home_access_denied/);
  fs.mkdirSync(path.join(stateDir,".account-write-lock"));
  assert.throws(()=>identity.provisionAcademyParticipant({...req,login:"another",verifyEnrollment}),/account_write_held/);
  assert.throws(()=>identity.bootstrapOwner({subjectRef:"user:other",login:"other",displayName:"Other",password,authorityReceiptRef:"fixture"}),/account_write_held/);
 } finally {fs.rmSync(root,{recursive:true,force:true});}
});
