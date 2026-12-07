import fs from "node:fs";
import path from "node:path";
import { createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";

const SESSION_SCHEMA = "evercraft.identity.session.v1";
const IDENTITY_SCHEMA = "evercraft.identity.subject.v1";
const SCRYPT = Object.freeze({ N: 32768, r: 8, p: 1, keylen: 64, maxmem: 64 * 1024 * 1024 });

const sha256 = (value) =>
  "sha256:" + createHash("sha256")
    .update(typeof value === "string" ? value : JSON.stringify(value))
    .digest("hex");

function required(value, field) {
  const text = String(value || "").trim();
  if (!text) throw new Error(field + "_required");
  return text;
}

function atomicJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = file + "." + process.pid + "." + randomBytes(4).toString("hex") + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, file);
}

function safeLogin(value) {
  const login = required(value, "login").toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(login)) throw new Error("login_invalid");
  return login;
}

function validatePassword(password) {
  const value = String(password || "");
  if (value.length < 14) throw new Error("password_too_short");
  if (value.length > 512) throw new Error("password_too_long");
  return value;
}

function passwordDigest(password, salt) {
  return scryptSync(password, salt, SCRYPT.keylen, {
    N: SCRYPT.N,
    r: SCRYPT.r,
    p: SCRYPT.p,
    maxmem: SCRYPT.maxmem,
  });
}

function receipt(body) {
  return { ...body, receipt_hash: sha256(body) };
}

export class EvercraftIdentity {
  constructor({ stateDir, issuerRef = "evercraft:identity-authority" } = {}) {
    if (!stateDir) throw new Error("identity_state_dir_required");
    this.stateDir = path.resolve(stateDir);
    this.issuerRef = required(issuerRef, "issuer_ref");
    this.subjectsDir = path.join(this.stateDir, "subjects");
    this.loginIndexFile = path.join(this.stateDir, "login-index.json");
    this.eventsFile = path.join(this.stateDir, "events.jsonl");
    this.sessionControlFile = path.join(this.stateDir, "session-control.json");
  }

  // Serialize all account-index writers. A crashed writer leaves a hold for
  // operator inspection; never steal the lock or overwrite an existing account.
  #withAccountWrite(fn) {
    fs.mkdirSync(this.stateDir, { recursive: true, mode: 0o700 });
    const lock = path.join(this.stateDir, ".account-write-lock");
    try { fs.mkdirSync(lock, { mode: 0o700 }); }
    catch (e) { if (e.code === "EEXIST") throw new Error("identity_account_write_held"); throw e; }
    try { return fn(); } finally { fs.rmdirSync(lock); }
  }

  #loginIndex() {
    if (!fs.existsSync(this.loginIndexFile)) return {};
    return JSON.parse(fs.readFileSync(this.loginIndexFile, "utf8"));
  }

  #subjectFile(subjectRef) {
    const digest = createHash("sha256").update(subjectRef).digest("hex");
    return path.join(this.subjectsDir, digest + ".json");
  }

  #appendEvent(event) {
    fs.mkdirSync(this.stateDir, { recursive: true, mode: 0o700 });
    fs.appendFileSync(this.eventsFile, JSON.stringify(event) + "\n", { mode: 0o600 });
  }


  #sessionControl() {
    if (!fs.existsSync(this.sessionControlFile)) {
      return {
        schema: "evercraft.identity.session-control.v1",
        revoked_sessions: {},
        subject_not_before: {},
        updated_at: null,
      };
    }
    const state = JSON.parse(fs.readFileSync(this.sessionControlFile, "utf8"));
    return {
      schema: "evercraft.identity.session-control.v1",
      revoked_sessions: state?.revoked_sessions && typeof state.revoked_sessions === "object"
        ? state.revoked_sessions
        : {},
      subject_not_before: state?.subject_not_before && typeof state.subject_not_before === "object"
        ? state.subject_not_before
        : {},
      updated_at: state?.updated_at || null,
    };
  }

  #writeSessionControl(state, updatedAt) {
    atomicJson(this.sessionControlFile, {
      schema: "evercraft.identity.session-control.v1",
      revoked_sessions: state.revoked_sessions || {},
      subject_not_before: state.subject_not_before || {},
      updated_at: new Date(updatedAt).toISOString(),
    });
  }

  revokeSession({ sessionId, subjectRef, reason = "signed_out", at = new Date().toISOString() } = {}) {
    const id = required(sessionId, "session_id");
    const subject = required(subjectRef, "subject_ref");
    const occurredAt = new Date(at).toISOString();
    const state = this.#sessionControl();
    state.revoked_sessions[id] = {
      subject_ref: subject,
      reason: required(reason, "reason"),
      revoked_at: occurredAt,
    };
    this.#writeSessionControl(state, occurredAt);
    const event = receipt({
      schema: "evercraft.identity.event.v1",
      event_id: "identity_event_" + randomUUID(),
      type: "session.revoked",
      subject_ref: subject,
      session_id: id,
      reason: state.revoked_sessions[id].reason,
      occurred_at: occurredAt,
    });
    this.#appendEvent(event);
    return { state: "revoked", session_id: id, subject_ref: subject, receipt: event };
  }

  revokeSubjectSessions({ subjectRef, reason = "sign_out_everywhere", at = new Date().toISOString() } = {}) {
    const subject = required(subjectRef, "subject_ref");
    const occurredAt = new Date(at).toISOString();
    const state = this.#sessionControl();
    state.subject_not_before[subject] = {
      not_before: occurredAt,
      reason: required(reason, "reason"),
    };
    this.#writeSessionControl(state, occurredAt);
    const event = receipt({
      schema: "evercraft.identity.event.v1",
      event_id: "identity_event_" + randomUUID(),
      type: "subject.sessions.revoked",
      subject_ref: subject,
      not_before: occurredAt,
      reason: state.subject_not_before[subject].reason,
      occurred_at: occurredAt,
    });
    this.#appendEvent(event);
    return { state: "revoked_all", subject_ref: subject, not_before: occurredAt, receipt: event };
  }

  assertSessionActive(session) {
    if (!session?.session_id || !session?.subject_ref || !session?.issued_at) {
      throw new Error("session_identity_incomplete");
    }
    const state = this.#sessionControl();
    if (state.revoked_sessions[session.session_id]) {
      throw new Error("session_revoked");
    }
    const subjectCutoff = state.subject_not_before[session.subject_ref]?.not_before;
    if (subjectCutoff) {
      const issuedAt = new Date(session.issued_at).getTime();
      const cutoff = new Date(subjectCutoff).getTime();
      if (Number.isFinite(issuedAt) && Number.isFinite(cutoff) && issuedAt <= cutoff) {
        throw new Error("session_subject_revoked");
      }
    }
    return { active: true, session_id: session.session_id, subject_ref: session.subject_ref };
  }

  getSubject(subjectRef) {
    const ref = required(subjectRef, "subject_ref");
    const file = this.#subjectFile(ref);
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, "utf8"));
  }

  subjectForLogin(login) {
    const key = safeLogin(login);
    const index = this.#loginIndex();
    const subjectRef = Object.hasOwn(index, key) ? index[key] : null;
    return subjectRef ? this.getSubject(subjectRef) : null;
  }

  bootstrapOwner({
    subjectRef,
    login,
    displayName,
    password,
    authorityReceiptRef,
    createdAt = new Date().toISOString(),
  } = {}) {
    const ref = required(subjectRef, "subject_ref");
    const loginName = safeLogin(login);
    const name = required(displayName, "display_name");
    const secret = validatePassword(password);
    const authority = required(authorityReceiptRef, "authority_receipt_ref");
    return this.#withAccountWrite(() => {
    const index = this.#loginIndex();

    if (Object.keys(index).length > 0) throw new Error("identity_bootstrap_already_completed");
    if (this.getSubject(ref)) throw new Error("subject_already_exists");

    const salt = randomBytes(24).toString("base64url");
    const hash = passwordDigest(secret, salt).toString("base64url");
    const subject = receipt({
      schema: IDENTITY_SCHEMA,
      subject_ref: ref,
      login: loginName,
      display_name: name,
      status: "active",
      credential: {
        scheme: "scrypt-v1",
        salt,
        hash,
        params: { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, keylen: SCRYPT.keylen },
      },
      bootstrap_authority_receipt_ref: authority,
      created_at: new Date(createdAt).toISOString(),
      updated_at: new Date(createdAt).toISOString(),
    });

    atomicJson(this.#subjectFile(ref), subject);
    atomicJson(this.loginIndexFile, { [loginName]: ref });

    const event = receipt({
      schema: "evercraft.identity.event.v1",
      event_id: "identity_event_" + randomUUID(),
      type: "owner.bootstrapped",
      subject_ref: ref,
      login: loginName,
      authority_receipt_ref: authority,
      occurred_at: new Date(createdAt).toISOString(),
    });
    this.#appendEvent(event);

    return {
      state: "bootstrapped",
      subject: {
        schema: subject.schema,
        subject_ref: subject.subject_ref,
        login: subject.login,
        display_name: subject.display_name,
        status: subject.status,
        created_at: subject.created_at,
        receipt_hash: subject.receipt_hash,
      },
      receipt: event,
    };
    });
  }

  // Trusted local operator entrypoint ONLY. Not a public signup/claim endpoint.
  // The injected authority verifier must independently validate the founder's
  // approval and the adult participant's informed consent for this exact login.
  // Identity creation grants no Passport scopes, entitlement, work or payment.
  provisionAcademyParticipant({
    ownerSubjectRef, login, displayName, password, authorityReceiptRef,
    consentReceiptRef, verifyEnrollment,
  } = {}) {
    const ownerRef = required(ownerSubjectRef, "owner_subject_ref");
    const loginName = safeLogin(login);
    const name = required(displayName, "display_name");
    const secret = validatePassword(password);
    const authority = required(authorityReceiptRef, "authority_receipt_ref");
    const consent = required(consentReceiptRef, "consent_receipt_ref");
    const isHash = x => /^sha256:[a-f0-9]{64}$/.test(x);
    if (name.length > 120 || !isHash(authority) || !isHash(consent) || authority === consent ||
        typeof verifyEnrollment !== "function") throw new Error("participant_enrollment_evidence_required");
    const st = fs.lstatSync(this.stateDir);
    if (!st.isDirectory() || st.isSymbolicLink() || fs.realpathSync(this.stateDir) !== this.stateDir ||
        st.uid !== process.getuid() || (st.mode & 0o077) !== 0) throw new Error("participant_private_identity_root_required");
    return this.#withAccountWrite(() => {
      const index = this.#loginIndex();
      const owner = this.getSubject(ownerRef);
      if (!owner || owner.status !== "active" || !owner.bootstrap_authority_receipt_ref ||
          !Object.hasOwn(index, owner.login) || index[owner.login] !== ownerRef)
        throw new Error("participant_owner_required");
      if (Object.hasOwn(index, loginName) || loginName in Object.prototype)
        throw new Error("participant_login_exists");
      // Derive an opaque subject from the single-use approval, not personal data.
      const ref = "user:academy:" + sha256("academy-enrollment-v1:" + authority).slice(7);
      if (this.getSubject(ref)) throw new Error("participant_enrollment_already_used_or_held");
      const binding = Object.freeze({ owner_subject_ref: ownerRef, login: loginName, display_name: name,
        authority_receipt_ref: authority, consent_receipt_ref: consent });
      const proof = verifyEnrollment(binding);
      if (proof?.approved !== true || proof.adult_eligibility_verified !== true ||
          !Object.keys(binding).every(k => proof[k] === binding[k]) ||
          typeof proof.expires_at !== "string" || !(Date.parse(proof.expires_at) > Date.now()))
        throw new Error("participant_enrollment_denied");
      const now = new Date().toISOString();
      const salt = randomBytes(24).toString("base64url");
      const hash = passwordDigest(secret, salt).toString("base64url");
      const subject = receipt({
        schema: IDENTITY_SCHEMA, subject_ref: ref, login: loginName, display_name: name,
        status: "active", credential: { scheme: "scrypt-v1", salt, hash,
          params: { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, keylen: SCRYPT.keylen } },
        enrollment_authority_receipt_ref: authority, enrollment_consent_receipt_ref: consent,
        created_at: now, updated_at: now,
      });
      const event = receipt({
        schema: "evercraft.identity.event.v1", event_id: "identity_event_" + randomUUID(),
        type: "academy.participant.provisioned", subject_ref: ref, login: loginName,
        authority_receipt_ref: authority, consent_receipt_ref: consent, occurred_at: now,
      });
      // Publish login last. A partial failure may leave an unreachable subject
      // for operator reconciliation; it cannot silently become a login.
      atomicJson(this.#subjectFile(ref), subject);
      this.#appendEvent(event);
      atomicJson(this.loginIndexFile, { ...index, [loginName]: ref });
      return { state: "provisioned", subject: { subject_ref: ref, login: loginName,
        display_name: name, status: "active", receipt_hash: subject.receipt_hash },
        receipt: event, passport_grants_issued: false, compute_entitlement_issued: false };
    });
  }

  authenticatePassword({ login, password } = {}) {
    const subject = this.subjectForLogin(login);
    const supplied = String(password || "");
    const fakeSalt = "evercraft-invalid-login-salt";
    const expected = subject?.credential?.hash
      ? Buffer.from(subject.credential.hash, "base64url")
      : passwordDigest("invalid-password-padding", fakeSalt);
    const actual = passwordDigest(supplied || "invalid-password-padding", subject?.credential?.salt || fakeSalt);
    const matches = expected.length === actual.length && timingSafeEqual(expected, actual);

    if (!subject || subject.status !== "active" || !matches) {
      throw new Error("identity_credentials_invalid");
    }

    return {
      schema: "evercraft.identity.authentication.v1",
      subject_ref: subject.subject_ref,
      display_name: subject.display_name,
      auth_strength: "password",
      authenticated_at: new Date().toISOString(),
    };
  }

  issueSession(authentication, {
    signingSecret,
    signingKeyId = "primary",
    ttlSeconds = 1800,
    now = new Date(),
  } = {}) {
    const secret = required(signingSecret, "signing_secret");
    const keyId = required(signingKeyId, "signing_key_id");
    if (!/^[a-zA-Z0-9._:-]{1,80}$/.test(keyId)) throw new Error("signing_key_id_invalid");
    if (Buffer.byteLength(secret, "utf8") < 32) throw new Error("signing_secret_too_short");
    if (authentication?.schema !== "evercraft.identity.authentication.v1") {
      throw new Error("authentication_required");
    }

    const ttl = Math.max(300, Math.min(8 * 60 * 60, Number(ttlSeconds || 1800)));
    const issuedAt = new Date(now);
    const expiresAt = new Date(issuedAt.getTime() + ttl * 1000);
    const payload = {
      schema: SESSION_SCHEMA,
      session_id: "session_" + randomUUID(),
      subject_ref: authentication.subject_ref,
      display_name: authentication.display_name,
      auth_strength: authentication.auth_strength,
      signing_key_id: keyId,
      issuer_ref: this.issuerRef,
      issued_at: issuedAt.toISOString(),
      expires_at: expiresAt.toISOString(),
    };
    const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const signature = createHmac("sha256", secret).update(encoded).digest("base64url");

    const event = receipt({
      schema: "evercraft.identity.event.v1",
      event_id: "identity_event_" + randomUUID(),
      type: "session.issued",
      subject_ref: payload.subject_ref,
      session_id: payload.session_id,
      auth_strength: payload.auth_strength,
      signing_key_id: payload.signing_key_id,
      expires_at: payload.expires_at,
      occurred_at: issuedAt.toISOString(),
    });
    this.#appendEvent(event);

    return {
      token: encoded + "." + signature,
      session: payload,
      receipt: event,
    };
  }
}

export class IdentityRateLimiter {
  constructor({ maxFailures = 5, windowMs = 10 * 60 * 1000, blockMs = 15 * 60 * 1000 } = {}) {
    this.maxFailures = maxFailures;
    this.windowMs = windowMs;
    this.blockMs = blockMs;
    this.entries = new Map();
  }

  #entry(key, now) {
    const current = this.entries.get(key);
    if (!current || now - current.window_started_at > this.windowMs) {
      const next = { failures: 0, window_started_at: now, blocked_until: 0 };
      this.entries.set(key, next);
      return next;
    }
    return current;
  }

  assertAllowed(key, now = Date.now()) {
    const entry = this.#entry(String(key || "unknown"), now);
    if (entry.blocked_until > now) throw new Error("identity_login_rate_limited");
  }

  recordFailure(key, now = Date.now()) {
    const entry = this.#entry(String(key || "unknown"), now);
    entry.failures += 1;
    if (entry.failures >= this.maxFailures) entry.blocked_until = now + this.blockMs;
  }

  recordSuccess(key) {
    this.entries.delete(String(key || "unknown"));
  }
}
