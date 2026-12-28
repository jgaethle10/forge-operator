import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { EvercraftPassport } from "../passport/passport.mjs";
import { AtlasPrivateFreightLedger } from "../atlas/private-freight-ledger.mjs";
import { handleAtlasHomeRequest } from "../atlas/home-bridge.mjs";
import { EvercraftIdentity, IdentityRateLimiter } from "../identity/identity.mjs";
import { authorizeEvercraftHome, verifyEvercraftSession } from "./identity.mjs";
import { planSystemiaMission, readSystemiaInventory } from "./systemia-adapter.mjs";
import { readNetworkOverview, readYardOverview } from "./operations-adapter.mjs";
import { readExecutiveEvidence } from "./executive-evidence-adapter.mjs";
import { readExecutiveCommercialContinuity } from "./commercial-executive-readback.mjs";
import { createExecutivePaymentsReader } from "./payments-executive-readback.mjs";
import { readLocalVaultReadiness } from "./continuity-adapter.mjs";
import { readRavenOverview } from "./raven-adapter.mjs";
import { executeRavenCommand, planRavenCommand } from "./raven-command-adapter.mjs";
import { askIntelligence, intelligenceOptions } from "./intelligence-router.mjs";
import { createAcademyParticipantHttp } from "./academy-participant-http.mjs";
import { createAcademyResearchPilot } from "./academy-research-pilot.mjs";
import { bindAcademyResearchHome } from "./academy-research-home-binding.mjs";
import { createAcademyContributionIntake } from "./academy-contribution-intake.mjs";
import { ProviderCredentialVault } from "./credential-vault.mjs";
import { normalizeProviderCredentialRequest } from "./provider-credentials.mjs";
import { inspectClipFacebookConnection } from "../clip/facebook-page-connection-diagnostic.mjs";
import { createMetaPageReconnect } from "./meta-page-reconnect.mjs";
import {
  journalStoryResourceRef,
  publishJournalStoryFacebookFromHome,
} from "./clip-journal-publish-adapter.mjs";
import {publishGeneralJournalFacebookFromHome} from "./clip-journal-facebook-general.mjs";
import { publishJournalStoryLinkedInFromHome } from "./clip-journal-linkedin-publish-adapter.mjs";
import { LineageControlRoomHomeBridge } from "./lineage-adapter.mjs";
import { renderLineageControlRoomHtml } from "../lineage/control-room.mjs";
import { planEvercraftHomeOsAppInstall, readEvercraftOsApps, readEvercraftOsStatus } from "./os-adapter.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(here, "public");
const repoRoot = path.resolve(here, "..", "..");
const registry = JSON.parse(fs.readFileSync(path.join(here, "services.json"), "utf8"));

const securityHeaders = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "content-security-policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:"
};

function json(res, status, value) {
  res.writeHead(status, { ...securityHeaders, "cache-control": "no-store", "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(value));
}

function html(res, status, value) {
  res.writeHead(status, {
    ...securityHeaders,
    "cache-control": "no-store",
    "content-type": "text/html; charset=utf-8",
  });
  res.end(String(value));
}

function cookies(req) {
  const raw = String(req.headers.cookie || "");
  return Object.fromEntries(raw.split(";").map((part) => part.trim()).filter(Boolean).map((part) => {
    const index = part.indexOf("=");
    if (index < 0) return [part, ""];
    return [part.slice(0, index), decodeURIComponent(part.slice(index + 1))];
  }));
}

function readPrivateRuntimeToken(file, prefix = "runtime") {
  const value = String(file || "").trim();
  if (!value) return "";
  const resolved = path.resolve(value);
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) throw new Error(prefix + "_token_path_not_file");
  if ((stat.mode & 0o077) !== 0) throw new Error(prefix + "_token_file_permissions_too_open");
  const token = fs.readFileSync(resolved, "utf8").trim();
  if (Buffer.byteLength(token, "utf8") < 32) throw new Error(prefix + "_token_too_short");
  return token;
}

async function readJsonBody(req, limit = 131072) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error("request_body_too_large");
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) throw new Error("request_body_required");
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("request_body_invalid_json");
  }
}


function identityKeyring(currentKeyId, currentSecret, previousKeysJson) {
  const keyId = String(currentKeyId || "primary").trim();
  if (!/^[a-zA-Z0-9._:-]{1,80}$/.test(keyId)) throw new Error("signing_key_id_invalid");
  const secret = String(currentSecret || "").trim();
  if (Buffer.byteLength(secret, "utf8") < 32) throw new Error("signing_secret_too_short");
  let previous = {};
  if (String(previousKeysJson || "").trim()) {
    try {
      previous = JSON.parse(previousKeysJson);
    } catch {
      throw new Error("identity_previous_keys_invalid_json");
    }
    if (!previous || typeof previous !== "object" || Array.isArray(previous)) {
      throw new Error("identity_previous_keys_invalid");
    }
  }
  const result = {};
  for (const [id, value] of Object.entries(previous)) {
    const priorId = String(id || "").trim();
    const priorSecret = String(value || "").trim();
    if (!/^[a-zA-Z0-9._:-]{1,80}$/.test(priorId)) throw new Error("signing_key_id_invalid");
    if (Buffer.byteLength(priorSecret, "utf8") < 32) throw new Error("signing_secret_too_short");
    if (priorId === keyId) throw new Error("identity_previous_key_conflicts_with_current");
    result[priorId] = priorSecret;
  }
  result[keyId] = secret;
  return result;
}

export async function startEvercraftHomeServer({
  host = process.env.EVERCRAFT_HOME_HOST || "127.0.0.1",
  port = Number(process.env.EVERCRAFT_HOME_PORT || 4310),
  authMode = process.env.EVERCRAFT_HOME_AUTH || "local",
  operator = process.env.EVERCRAFT_HOME_OPERATOR || "Operator",
  identitySecret = String(process.env.EVERCRAFT_IDENTITY_SECRET || "").trim(),
  identityKeyId = String(process.env.EVERCRAFT_IDENTITY_KEY_ID || "primary").trim(),
  identityPreviousKeysJson = String(process.env.EVERCRAFT_IDENTITY_PREVIOUS_KEYS_JSON || "").trim(),
  passportStateDir = String(process.env.EVERCRAFT_PASSPORT_STATE_DIR || "").trim(),
  atlasPrivateEnabled = String(process.env.EVERCRAFT_ATLAS_PRIVATE_ENABLED || "false").toLowerCase() === "true",
  atlasStateDir = String(process.env.EVERCRAFT_ATLAS_STATE_DIR || "").trim(),
  yardStateDir = String(process.env.EVERCRAFT_YARD_STATE_DIR || "").trim(),
  identityStateDir = String(process.env.EVERCRAFT_IDENTITY_STATE_DIR || "").trim(),
  credentialStateDir = String(process.env.EVERCRAFT_CREDENTIAL_STATE_DIR || (identityStateDir ? path.join(identityStateDir, "provider-credentials") : "")).trim(),
  sessionTtlSeconds = Number(process.env.EVERCRAFT_HOME_SESSION_TTL_SECONDS || 1800),
  cookieSecure = String(process.env.EVERCRAFT_HOME_COOKIE_SECURE || "true").toLowerCase() !== "false",
  cookiePath = String(process.env.EVERCRAFT_HOME_COOKIE_PATH || "/").trim(),
  serviceOrigins = process.env,
  ownerClaimSha256 = String(process.env.EVERCRAFT_OWNER_CLAIM_SHA256 || "").trim().toLowerCase(),
  ownerSubjectRef = String(process.env.EVERCRAFT_OWNER_SUBJECT_REF || "user:owner").trim(),
  ownerLogin = String(process.env.EVERCRAFT_OWNER_LOGIN || "owner").trim(),
  ownerDisplayName = String(process.env.EVERCRAFT_OWNER_DISPLAY_NAME || "Jesse").trim(),
  sourceReleaseRef = String(process.env.EVERCRAFT_HOME_RELEASE_REF || "").trim(),
  clipFacebookFetch = globalThis.fetch,
  clipLinkedInFetch = globalThis.fetch,
  paymentsReadbackFetch = globalThis.fetch,
  academyAdmission = null,
  academyReceiptDir = "",
  academyResearchConfig = null,
  academyContributionIntake = null,
  academyContributionConfig = null,
} = {}) {
  const loopback = ["127.0.0.1", "localhost", "::1"].includes(host);
  if (authMode === "local" && !loopback) {
    throw new Error("Local auth may only bind to loopback. Configure Evercraft Identity before remote exposure.");
  }
  if (!["local", "passport"].includes(authMode)) throw new Error("unsupported_auth_mode");
  if (!/^\/(?:[A-Za-z0-9._~-]+\/?)*$/.test(cookiePath || "/")) {
    throw new Error("home_cookie_path_invalid");
  }
  const normalizedCookiePath = cookiePath || "/";
  if (sourceReleaseRef && !/^[a-f0-9]{40}$/i.test(sourceReleaseRef)) {
    throw new Error("home_release_ref_invalid");
  }
  if (authMode === "passport" && (!identitySecret || !identityStateDir || !passportStateDir)) {
    throw new Error("Passport auth requires signing material, EVERCRAFT_IDENTITY_STATE_DIR and EVERCRAFT_PASSPORT_STATE_DIR.");
  }

  const passport = authMode === "passport" ? new EvercraftPassport({ stateDir: passportStateDir }) : null;
  const signingKeys = authMode === "passport"
    ? identityKeyring(identityKeyId, identitySecret, identityPreviousKeysJson)
    : {};
  const identity = authMode === "passport" && identityStateDir
    ? new EvercraftIdentity({ stateDir: identityStateDir })
    : null;
  // No Atlas private API without explicit opt-in + Passport identity.
  // Reject repository-relative, shared or public roots before constructing the ledger.
  if (atlasPrivateEnabled) {
    if (authMode !== "passport" || !atlasStateDir || !path.isAbsolute(atlasStateDir))
      throw new Error("atlas_private_requires_passport_and_absolute_state");
    const root = path.resolve(atlasStateDir);
    const rel = path.relative(repoRoot, root);
    if (!rel || (!rel.startsWith(".." + path.sep) && rel !== "..") || path.relative(root, repoRoot) === "")
      throw new Error("atlas_private_state_inside_source_tree");
    if (root === path.resolve(identityStateDir) || root === path.resolve(passportStateDir))
      throw new Error("atlas_private_state_overlap");
  }
  const atlasPrivateLedger = atlasPrivateEnabled
    ? new AtlasPrivateFreightLedger({
        stateDir: atlasStateDir, identityStateDir, passportStateDir, sessionKeyring: signingKeys
      })
    : null;
  const loginLimiter = new IdentityRateLimiter();
  const credentialVault = credentialStateDir ? new ProviderCredentialVault({ stateDir: credentialStateDir }) : null;
  const metaPageReconnect = createMetaPageReconnect({
    appId: String(serviceOrigins?.CLIP_META_APP_ID || "").trim(),
    loginConfigId: String(serviceOrigins?.CLIP_META_LOGIN_CONFIG_ID || "").trim(),
    appSecretFile: String(serviceOrigins?.CLIP_META_APP_SECRET_FILE || "").trim(),
    redirectUri: String(serviceOrigins?.CLIP_META_REDIRECT_URI || "").trim(),
    graphVersion: String(serviceOrigins?.CLIP_META_GRAPH_VERSION || "v27.0").trim(),
    credentialVault,
    fetchImpl: clipFacebookFetch,
  });
  if (ownerClaimSha256 && !/^[a-f0-9]{64}$/.test(ownerClaimSha256)) {
    throw new Error("owner_claim_sha256_invalid");
  }
  const claimLimiter = new IdentityRateLimiter({ maxFailures: 8, windowMs: 15 * 60 * 1000, blockMs: 30 * 60 * 1000 });
  const instanceId = "home_" + randomUUID();
  const ravenWorkBridgeUrl = String(serviceOrigins?.RAVEN_NEXUS_WORK_URL || "").trim();
  const ravenWorkBridgeTokenFile = String(serviceOrigins?.RAVEN_NEXUS_WORK_TOKEN_FILE || "").trim();
  if (Boolean(ravenWorkBridgeUrl) !== Boolean(ravenWorkBridgeTokenFile)) {
    throw new Error("raven_work_bridge_url_and_token_file_must_be_configured_together");
  }
  const ravenWorkBridgeToken = ravenWorkBridgeTokenFile
    ? readPrivateRuntimeToken(ravenWorkBridgeTokenFile, "raven_work_bridge")
    : "";
  const ravenReceiptDir = String(serviceOrigins?.EVERCRAFT_RAVEN_RECEIPT_DIR || "").trim();
  const executivePayments = createExecutivePaymentsReader({
    readbackUrl: String(serviceOrigins?.EVERCRAFT_HOME_PAYMENTS_READBACK_URL || "").trim(),
    authorizationTokenFile: String(serviceOrigins?.EVERCRAFT_HOME_PAYMENTS_READBACK_TOKEN_FILE || "").trim(),
    fetchImpl: paymentsReadbackFetch,
  });

  const lineageControlRoomBridgeUrl = String(
    serviceOrigins?.LINEAGE_CONTROL_ROOM_BRIDGE_URL || ""
  ).trim();
  const lineageControlRoomBridgeTokenFile = String(
    serviceOrigins?.LINEAGE_CONTROL_ROOM_BRIDGE_TOKEN_FILE || ""
  ).trim();
  if (
    Boolean(lineageControlRoomBridgeUrl) !==
    Boolean(lineageControlRoomBridgeTokenFile)
  ) {
    throw new Error(
      "lineage_control_room_bridge_url_and_token_file_must_be_configured_together"
    );
  }
  const lineageControlRoomBridgeToken = lineageControlRoomBridgeTokenFile
    ? readPrivateRuntimeToken(
        lineageControlRoomBridgeTokenFile,
        "lineage_control_room_bridge"
      )
    : "";
  const lineageControlRoom = lineageControlRoomBridgeUrl
    ? new LineageControlRoomHomeBridge({
        bridgeUrl: lineageControlRoomBridgeUrl,
        bridgeToken: lineageControlRoomBridgeToken,
      })
    : null;
  const lineageControlRoomHtml = lineageControlRoom
    ? renderLineageControlRoomHtml({ apiPrefix: "/api/lineage" })
    : "";

  let closed = false;
  let deploymentReceiptRef = "";

  function homeHealth() {
    return {
      ok: !closed,
      service: "evercraft-home",
      runtime: "Evercraft Compute",
      workload_class: "systemia.evercraft-home.v1",
      authority: "evercraft",
      auth_mode: authMode,
      instance_id: instanceId,
      source_release_ref: sourceReleaseRef || null,
      listen_scope: loopback ? "loopback" : "non_loopback",
      base44_required: false,
      external_ai_required: false,
      legacy_provider_required: false,
      deployment_receipt_bound: Boolean(deploymentReceiptRef),
      deployment_receipt_ref: deploymentReceiptRef || null,
      identity_login_configured: Boolean(identity),
      owner_bootstrapped: Boolean(identity?.subjectForLogin(ownerLogin)),
      owner_claim_available: Boolean(identity && ownerClaimSha256 && !identity.subjectForLogin(ownerLogin)),
      signing_key_id: authMode === "passport" ? identityKeyId : null,
      accepted_signing_key_count: authMode === "passport" ? Object.keys(signingKeys).length : 0,
      session_revocation_supported: Boolean(identity),
      atlas_private_opt_in_enabled: Boolean(atlasPrivateLedger),
      atlas_private_auto_dispatch_enabled: false,
      provider_credential_vault_configured: Boolean(credentialVault),
      raven_readonly_execution_configured: Boolean(ravenWorkBridgeUrl && ravenWorkBridgeTokenFile),
      lineage_control_room_configured: Boolean(lineageControlRoom),
      lineage_control_room_read_only: Boolean(lineageControlRoom),
      lineage_control_room_secret_material_exposed: false,
      lineage_control_room_private_origin_exposed: false,
    };
  }

  function sessionCookie(token, maxAgeSeconds) {
    return [
      "evercraft_session=" + encodeURIComponent(token),
      "Path=" + normalizedCookiePath,
      "HttpOnly",
      "SameSite=Strict",
      cookieSecure ? "Secure" : "",
      "Max-Age=" + Math.max(0, Number(maxAgeSeconds || 0)),
    ].filter(Boolean).join("; ");
  }

  function loginRateKey(req, login) {
    return String(login || "").toLowerCase() + "@" + String(req.socket?.remoteAddress || "unknown");
  }

  function sessionFor(req, scope = "home.read", resourceRef = null) {
    if (authMode === "local") {
      return {
        ok: true,
        subject: "local:operator",
        display_name: operator,
        authority: "development-only",
        mode: "local-loopback",
        resource_ref: resourceRef || null,
      };
    }

    const token = cookies(req).evercraft_session;
    if (!token) return { ok: false, status: 401, state: "session_required" };

    try {
      const session = verifyEvercraftSession(token, signingKeys);
      identity.assertSessionActive(session);
      const authorization = authorizeEvercraftHome(passport, session, { scope, resourceRef });
      return {
        ok: true,
        subject: session.subject_ref,
        display_name: session.display_name,
        session_id: session.session_id,
        signing_key_id: session.signing_key_id,
        authority: "evercraft-identity+passport",
        mode: "passport",
        grant_id: authorization.grant_id,
        issued_at: session.issued_at,
        expires_at: session.expires_at,
      };
    } catch (error) {
      return {
        ok: false,
        status: error?.message === "home_access_denied" ? 403 : 401,
        state: error?.message || "session_invalid",
      };
    }
  }

  // Only the authenticated Evercraft owner may receive the nondelegable
  // Clip publication scope. This never bypasses the specific story's
  // editorial, current-publication, issuer, or provider/account checks.
  function ensureOwnerClipPublishingGrant(subjectRef) {
    if (!passport || subjectRef !== ownerSubjectRef)
      throw new Error("clip_owner_identity_required");
    const authority = passport.authorize({
      subject_ref: subjectRef,
      product: "evercraft-home",
      scope: "home.identity.sessions.manage",
      at: new Date().toISOString(),
    });
    if (authority.decision !== "allow" || !authority.grant_id)
      throw new Error("clip_owner_admin_grant_required");
    const now = new Date(), ends = new Date(now.getTime() + 3650 * 24 * 60 * 60 * 1000);
    return passport.issueGrant({
      idempotency_key: "evercraft-home-owner-clip-publish:" + subjectRef,
      subject_ref: subjectRef,
      issuer_ref: "evercraft:identity-authority",
      product: "evercraft-home",
      scopes: ["home.clip.publish"],
      starts_at: now.toISOString(),
      ends_at: ends.toISOString(),
      max_delegation_depth: 0,
      authority_state: "verified_identity_authority",
      authority_receipt_ref: authority.grant_id,
      purpose: "owner_only_release_gated_journal_publication",
    });
  }

  function publicService(service) {
    const origin = String(serviceOrigins?.[service.origin_env] || "").trim();
    return {
      id: service.id,
      name: service.name,
      category: service.category,
      ownership: service.ownership,
      description: service.description,
      configured: Boolean(origin),
    };
  }

  async function probe(service) {
    const origin = String(serviceOrigins?.[service.origin_env] || "").trim();
    const base = publicService(service);
    if (!origin) return { ...base, state: "not_connected" };

    let target;
    try {
      target = new URL(service.health_path || "/api/health", origin);
    } catch {
      return { ...base, state: "invalid_configuration" };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const response = await fetch(target, {
        signal: controller.signal,
        headers: { accept: "application/json,text/plain;q=.9,*/*;q=.5" },
      });
      return { ...base, state: response.ok ? "reachable" : "degraded", http_status: response.status };
    } catch {
      return { ...base, state: "unreachable" };
    } finally {
      clearTimeout(timer);
    }
  }

  // Operator-supplied configuration binds the existing Identity service to real
  // Intake and Context stores. No environment flag or network request can enable it.
  let academyContribute=academyContributionIntake;
  if(academyContributionConfig!==null){
    if(academyContribute!==null||authMode!=="passport"||!cookieSecure||!identity||
       typeof academyContributionConfig.checkReviewEligibility!=="function")
      throw Error("academy_contribution_private_configuration_required");
    const dirs=[academyContributionConfig.contextStateDir,academyContributionConfig.intakeStateDir,passportStateDir,identityStateDir];
    const roots=dirs.map(d=>{
      if(typeof d!=="string"||!path.isAbsolute(d))throw Error("academy_private_state_required");
      const real=fs.realpathSync(d),resolved=path.resolve(d);
      const st=fs.lstatSync(resolved);
      if(real!==resolved||!st.isDirectory()||(st.mode&0o077)!==0||st.uid!==process.getuid())throw Error("academy_private_state_required");
      const rel=path.relative(repoRoot,real);
      if(!rel||(!rel.startsWith(".."+path.sep)&&rel!==".."))throw Error("academy_private_state_inside_source");
      return real;
    });
    for(let i=0;i<roots.length;i++)for(let j=i+1;j<roots.length;j++){
      if(roots[i]===roots[j]||roots[i].startsWith(roots[j]+path.sep)||roots[j].startsWith(roots[i]+path.sep))throw Error("academy_private_state_overlap");
    }
    academyContribute=createAcademyContributionIntake({
      contextStateDir:roots[0],intakeStateDir:roots[1],passportStateDir:roots[2],
      checkReviewEligibility:academyContributionConfig.checkReviewEligibility,
      assertSessionActive:async session=>{
        try{
          return Date.parse(session.expires_at)>Date.now()&&
            identity.getSubject(session.subject)?.status==="active"&&
            identity.assertSessionActive({subject_ref:session.subject,session_id:session.session_id,issued_at:session.issued_at}).active===true;
        }catch{return false}
      }
    });
  }
  if (academyResearchConfig !== null) {
    if (academyAdmission !== null || academyReceiptDir || authMode !== "passport" || !cookieSecure ||
        !identity || ravenWorkBridgeUrl !== "http://127.0.0.1:4321" || !ravenWorkBridgeToken)
      throw Error("academy_research_private_configuration_required");
    const binding = bindAcademyResearchHome({identity, passportStateDir, repoRoot,
      config: academyResearchConfig, ownerSubjectRef, ravenReceiptDir,
      contributionStateDirs: academyContributionConfig ? [academyContributionConfig.contextStateDir, academyContributionConfig.intakeStateDir] : []});
    academyAdmission = binding.admit;
    academyReceiptDir = binding.receiptDir;
  }
  // Disabled unless the existing Systemia supervisor supplies an admission callback and dedicated private receipt directory.
  const academy = createAcademyParticipantHttp({
    identity, passport, signingKeys, identitySecret, identityKeyId,
    enabled: authMode === "passport" && cookieSecure && typeof academyAdmission === "function" && Boolean(academyReceiptDir) && ravenWorkBridgeUrl === "http://127.0.0.1:4321" && Boolean(ravenWorkBridgeToken),
    contributionEnabled: authMode === "passport" && cookieSecure && typeof academyContribute === "function",
    contribute: academyContribute,
    cookieBase: normalizedCookiePath,
    research: createAcademyResearchPilot({admit:academyAdmission,bridgeUrl:ravenWorkBridgeUrl,bridgeToken:ravenWorkBridgeToken,receiptDir:academyReceiptDir,repoRoot}),
    readBody:readJsonBody, respond:json,
  });
  const app = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://localhost");
    if (await academy({req,res,url})) return;
    if (await handleAtlasHomeRequest({
      req, res, url, ledger: atlasPrivateLedger,
      homeSession: sessionFor, sessionToken: cookies(req).evercraft_session,
      readBody: readJsonBody, respond: json, cookieSecure
    })) return;

    if (req.method === "GET" && (url.pathname === "/api/health" || url.pathname === "/health")) {
      return json(res, 200, {
        ...homeHealth(),
        timestamp: new Date().toISOString(),
      });

    }

    if (req.method === "GET" && url.pathname === "/api/bootstrap-status") {
      const owner = identity?.subjectForLogin(ownerLogin) || null;
      return json(res, 200, {
        ok: true,
        schema: "evercraft.home.bootstrap-status.v1",
        state: owner ? "claimed" : ownerClaimSha256 ? "claim_required" : "claim_unavailable",
        owner_bootstrapped: Boolean(owner),
        claim_available: Boolean(!owner && ownerClaimSha256),
        external_identity_provider_required: false,
        secret_material_exposed: false,
      });
    }

    if (req.method === "POST" && url.pathname === "/api/owner-claim") {
      if (authMode !== "passport" || !identity || !passport) {
        return json(res, 503, { ok: false, state: "owner_claim_not_configured" });
      }
      if (identity.subjectForLogin(ownerLogin)) {
        return json(res, 409, { ok: false, state: "identity_bootstrap_already_completed" });
      }
      if (!ownerClaimSha256) {
        return json(res, 503, { ok: false, state: "owner_claim_not_available" });
      }
      const rateKey = "owner-claim@" + String(req.socket?.remoteAddress || "unknown");
      try {
        claimLimiter.assertAllowed(rateKey);
        const body = await readJsonBody(req, 32768);
        const supplied = String(body.claim_code || "").trim();
        const suppliedHash = createHash("sha256").update(supplied).digest("hex");
        const expected = Buffer.from(ownerClaimSha256, "hex");
        const actual = Buffer.from(suppliedHash, "hex");
        if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
          claimLimiter.recordFailure(rateKey);
          return json(res, 401, { ok: false, state: "owner_claim_invalid" });
        }

        const authorityReceiptRef = "owner-claim:sha256:" + ownerClaimSha256;
        const bootstrapped = identity.bootstrapOwner({
          subjectRef: ownerSubjectRef,
          login: ownerLogin,
          displayName: ownerDisplayName,
          password: String(body.password || ""),
          authorityReceiptRef,
        });
        const now = new Date();
        const ends = new Date(now.getTime() + 3650 * 24 * 60 * 60 * 1000);
        const grant = passport.issueGrant({
          idempotency_key: "evercraft-home-owner-claim:" + ownerSubjectRef,
          subject_ref: ownerSubjectRef,
          issuer_ref: "evercraft:identity-authority",
          product: "evercraft-home",
          scopes: [
            "home.read",
            "home.systemia.read",
            "home.systemia.plan",
            "home.raven.execute",
            "home.yard.read",
            "home.network.read",
            "home.identity.sessions.manage"
          ],
          starts_at: now.toISOString(),
          ends_at: ends.toISOString(),
          max_delegation_depth: 1,
          authority_state: "verified_identity_authority",
          authority_receipt_ref: bootstrapped.receipt.receipt_hash,
          purpose: "owner_access_to_evercraft_home",
        });
        // The separate Clip grant cannot be delegated to autonomous agents.
        // Its runtime still accepts only independently published Journal stories.
        const clipGrant = ensureOwnerClipPublishingGrant(ownerSubjectRef);
        claimLimiter.recordSuccess(rateKey);
        return json(res, 201, {
          ok: true,
          state: "claimed",
          owner_clip_publishing_scope_created: clipGrant.grant?.scopes?.includes("home.clip.publish") === true,
          subject: bootstrapped.subject.subject_ref,
          display_name: bootstrapped.subject.display_name,
          passport_grant_id: grant.grant.grant_id,
          claim_reusable: false,
          external_identity_provider_used: false,
        });
      } catch (error) {
        const state = String(error?.message || "owner_claim_failed");
        const status = state === "identity_login_rate_limited" ? 429 : 400;
        return json(res, status, { ok: false, state });
      }
    }

    if (req.method === "POST" && url.pathname === "/api/login") {
      if (authMode !== "passport" || !identity) {
        return json(res, 503, { ok: false, state: "identity_login_not_configured" });
      }
      try {
        const body = await readJsonBody(req, 32768);
        const login = String(body.login || "").trim();
        const rateKey = loginRateKey(req, login);
        loginLimiter.assertAllowed(rateKey);
        let authentication;
        try {
          authentication = identity.authenticatePassword({
            login,
            password: String(body.password || ""),
          });
        } catch (error) {
          loginLimiter.recordFailure(rateKey);
          throw error;
        }

        const authorization = passport.authorize({
          subject_ref: authentication.subject_ref,
          product: "evercraft-home",
          scope: "home.read",
          at: new Date().toISOString(),
        });
        if (authorization.decision !== "allow") {
          throw new Error("home_access_denied");
        }

        // Repair older, already-claimed owner installs after an authorized
        // login without broadening any third-party or agent permissions.
        if (authentication.subject_ref === ownerSubjectRef) {
          try { ensureOwnerClipPublishingGrant(authentication.subject_ref); }
          catch { /* Owner login remains usable; Clip publisher stays denied. */ }
        }
        const issued = identity.issueSession(authentication, {
          signingSecret: identitySecret,
          signingKeyId: identityKeyId,
          ttlSeconds: sessionTtlSeconds,
        });
        loginLimiter.recordSuccess(rateKey);
        const bodyOut = JSON.stringify({
          ok: true,
          state: "authenticated",
          subject: issued.session.subject_ref,
          display_name: issued.session.display_name,
          expires_at: issued.session.expires_at,
          authority: "evercraft-identity+passport",
        });
        res.writeHead(200, {
          ...securityHeaders,
          "cache-control": "no-store",
          "content-type": "application/json; charset=utf-8",
          "set-cookie": sessionCookie(issued.token, sessionTtlSeconds),
        });
        return res.end(bodyOut);
      } catch (error) {
        const message = String(error?.message || "identity_login_failed");
        const status = message === "identity_login_rate_limited"
          ? 429
          : message === "home_access_denied"
            ? 403
            : 401;
        return json(res, status, { ok: false, state: message });
      }
    }

    if (req.method === "POST" && url.pathname === "/api/logout") {
      const token = cookies(req).evercraft_session;
      if (token && identity) {
        try {
          const session = verifyEvercraftSession(token, signingKeys);
          identity.revokeSession({
            sessionId: session.session_id,
            subjectRef: session.subject_ref,
            reason: "signed_out",
          });
        } catch {}
      }
      res.writeHead(200, {
        ...securityHeaders,
        "cache-control": "no-store",
        "content-type": "application/json; charset=utf-8",
        "set-cookie": sessionCookie("", 0),
      });
      return res.end(JSON.stringify({ ok: true, state: "signed_out" }));
    }

    if (req.method === "POST" && url.pathname === "/api/sessions/revoke-all") {
      const session = sessionFor(req, "home.identity.sessions.manage");
      if (!session.ok) return json(res, session.status, session);
      const revoked = identity.revokeSubjectSessions({
        subjectRef: session.subject,
        reason: "sign_out_everywhere",
      });
      res.writeHead(200, {
        ...securityHeaders,
        "cache-control": "no-store",
        "content-type": "application/json; charset=utf-8",
        "set-cookie": sessionCookie("", 0),
      });
      return res.end(JSON.stringify({
        ok: true,
        state: revoked.state,
        subject: revoked.subject_ref,
        not_before: revoked.not_before,
      }));
    }

    if (req.method === "GET" && url.pathname === "/api/session") {
      const session = sessionFor(req);
      return json(res, session.ok ? 200 : session.status, session);
    }

    // Authenticated one-login Meta Pages connection. Callback receives no Home
    // session cookie because it originates cross-site: only unguessable,
    // single-use state is redeemed. Page selection needs the original Passport
    // session after the owner returns by clicking a first-party link.
    if (req.method === "GET" && url.pathname === "/api/clip/facebook/oauth/status") {
      if (authMode !== "passport") return json(res, 403, {ok:false,state:"passport_required"});
      const session = sessionFor(req, "home.identity.sessions.manage");
      if (!session.ok) return json(res, session.status, session);
      return json(res, 200, metaPageReconnect.status(session));
    }
    if (req.method === "POST" && url.pathname === "/api/clip/facebook/oauth/start") {
      if (authMode !== "passport") return json(res, 403, {ok:false,state:"passport_required"});
      const session = sessionFor(req, "home.identity.sessions.manage");
      if (!session.ok) return json(res, session.status, session);
      try { return json(res, 200, metaPageReconnect.start(session)); }
      catch (error) { return json(res, 409, {ok:false,state:String(error.message||"meta_start_failed")}); }
    }
    if (req.method === "GET" && url.pathname === "/api/clip/facebook/oauth/callback") {
      const outcome = await metaPageReconnect.callback({
        state: url.searchParams.get("state"),
        code: url.searchParams.get("code"),
        error: url.searchParams.get("error"),
      });
      const message = outcome.ok
        ? "Meta authorization received. Return to Evercraft to review your Pages. Nothing has been connected or published yet."
        : "Meta authorization was not completed. Return to Evercraft and start again. No Pages were connected.";
      return html(res, outcome.ok ? 200 : 400,
        '<!doctype html><html><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Evercraft Clip · Meta authorization</title></head><body style="font:16px system-ui;max-width:640px;margin:70px auto;padding:24px"><h1>Evercraft Clip</h1><p>' + message + '</p><p><a href="' + metaPageReconnect.returnPath + '">Return to Evercraft Connections</a></p></body></html>');
    }
    if (req.method === "POST" && url.pathname === "/api/clip/facebook/oauth/commit") {
      if (authMode !== "passport") return json(res, 403, {ok:false,state:"passport_required"});
      const session = sessionFor(req, "home.identity.sessions.manage");
      if (!session.ok) return json(res, session.status, session);
      try {
        const body = await readJsonBody(req, 8192);
        if (!body || typeof body !== "object" || Array.isArray(body) ||
            Object.keys(body).length !== 1 || !Object.hasOwn(body,"page_ids")) {
          throw Error("meta_page_selection_invalid");
        }
        return json(res, 200, metaPageReconnect.commit(session, body.page_ids));
      } catch (error) {
        const state = String(error.message || "meta_page_selection_invalid");
        return json(res, 409, {ok:false,state,secret_material_returned:false,publishing_enabled:false});
      }
    }

    const providerCredentialMatch = url.pathname.match(
      /^\/api\/credentials\/providers\/(google-places|kroger|kaggle|numerai|facebook-pages|linkedin-organization|gemini|openai)(\/status)?$/
    );
    if (providerCredentialMatch && req.method === "GET" && providerCredentialMatch[2]) {
      const session = sessionFor(req, "home.identity.sessions.manage");
      if (!session.ok) return json(res, session.status, session);
      if (!credentialVault) return json(res, 503, { ok: false, state: "credential_vault_not_configured" });
      const provider = providerCredentialMatch[1];
      return json(res, 200, {
        ok: true,
        provider,
        credentials: credentialVault.list({ provider }),
        secret_material_returned: false,
      });
    }

    if (providerCredentialMatch && req.method === "POST" && !providerCredentialMatch[2]) {
      const session = sessionFor(req, "home.identity.sessions.manage");
      if (!session.ok) return json(res, session.status, session);
      if (!credentialVault) return json(res, 503, { ok: false, state: "credential_vault_not_configured" });
      try {
        const body = await readJsonBody(req, 16384);
        const normalized = normalizeProviderCredentialRequest(providerCredentialMatch[1], body);
        const credential = credentialVault.put({
          ...normalized,
          actorRef: session.subject,
        });
        return json(res, 201, {
          ok: true,
          state: "credential_sealed",
          provider: normalized.provider,
          credential,
          secret_material_returned: false,
          plaintext_persisted: false,
          authority: "evercraft-home+provider-credential-vault",
        });
      } catch (error) {
        return json(res, 400, { ok: false, state: error?.message || "credential_store_failed" });
      }
    }

    if (req.method === "GET" && url.pathname === "/api/credentials/providers/alpaca/status") {
      const session = sessionFor(req, "home.identity.sessions.manage");
      if (!session.ok) return json(res, session.status, session);
      if (!credentialVault) return json(res, 503, { ok: false, state: "credential_vault_not_configured" });
      return json(res, 200, {
        ok: true,
        provider: "alpaca",
        credentials: credentialVault.list({ provider: "alpaca" }),
        secret_material_returned: false,
      });
    }

    if (req.method === "POST" && url.pathname === "/api/credentials/providers/alpaca") {
      const session = sessionFor(req, "home.identity.sessions.manage");
      if (!session.ok) return json(res, session.status, session);
      if (!credentialVault) return json(res, 503, { ok: false, state: "credential_vault_not_configured" });
      try {
        const body = await readJsonBody(req, 16384);
        const credential = credentialVault.put({
          provider: "alpaca",
          environment: String(body.environment || "live"),
          label: String(body.label || "daytrade-lens"),
          apiKeyId: String(body.api_key_id || ""),
          apiSecret: String(body.api_secret || ""),
          actorRef: session.subject,
        });
        return json(res, 201, {
          ok: true,
          state: "credential_sealed",
          credential,
          secret_material_returned: false,
          plaintext_persisted: false,
          authority: "evercraft-home+provider-credential-vault",
        });
      } catch (error) {
        return json(res, 400, { ok: false, state: error?.message || "credential_store_failed" });
      }
    }

    // Operator-initiated diagnostic. Only authenticated Evercraft Home can ask
    // the private vault to probe Meta, and every provider operation is GET.
    if (req.method === "POST" && url.pathname === "/api/clip/facebook/diagnose") {
      const session = sessionFor(req, "home.identity.sessions.manage");
      if (!session.ok) return json(res, session.status, session);
      if (!credentialVault) return json(res, 503, {
        ok: false, state: "credential_vault_not_configured",
        provider_mutation_attempted: false, secret_material_returned: false,
      });
      let body;
      try {
        body = await readJsonBody(req, 4096);
        if (!body || typeof body !== "object" || Array.isArray(body) ||
            (body.credential_ref !== undefined && typeof body.credential_ref !== "string")) {
          throw new Error("clip_diagnostic_selection_invalid");
        }
      } catch {
        return json(res, 400, {
          ok: false, state: "clip_diagnostic_selection_invalid",
          provider_mutation_attempted: false, secret_material_returned: false,
        });
      }
      const diagnostic = await inspectClipFacebookConnection({
        credentialStateDir,
        credentialRef: body.credential_ref || "",
        fetchImpl: clipFacebookFetch,
      });
      return json(res, 200, {
        ok: true, diagnostic,
        secret_material_returned: false,
      });
    }


    // Journal-first company LinkedIn. This is a private Home execution surface,
    // not a public tool or a generic "post arbitrary copy" endpoint.
    if (req.method === "POST" && url.pathname === "/api/clip/journal/linkedin") {
      if (authMode !== "passport") return json(res, 403, {
        ok:false,state:"clip_linkedin_passport_runtime_required",
        publication_performed:false,secret_material_returned:false,
      });
      let body, resourceRef;
      try {
        body = await readJsonBody(req, 4096);
        if (!body || typeof body !== "object" || Array.isArray(body) ||
            Object.keys(body).length !== 1) throw Error("clip_linkedin_request_invalid");
        resourceRef = journalStoryResourceRef(body.slug);
      } catch {
        return json(res, 400, {ok:false,state:"clip_linkedin_request_invalid",
          publication_performed:false,secret_material_returned:false});
      }
      const session = sessionFor(req, "home.clip.publish", resourceRef);
      if (!session.ok) return json(res, session.status, session);
      if (!session.grant_id) return json(res, 403, {
        ok:false,state:"clip_linkedin_scoped_passport_grant_required",
        publication_performed:false,secret_material_returned:false,
      });
      if (!credentialVault) return json(res, 503, {
        ok:false,state:"credential_vault_not_configured",
        publication_performed:false,secret_material_returned:false,
      });
      try {
        const receipt = await publishJournalStoryLinkedInFromHome({
          repoRoot,slug:body.slug,credentialStateDir,
          stateRoot:String(serviceOrigins?.EVERCRAFT_CLIP_JOURNAL_STATE_DIR || "").trim(),
          organizationId:String(serviceOrigins?.CLIP_LINKEDIN_ORGANIZATION_ID || "").trim(),
          credentialRef:String(serviceOrigins?.CLIP_LINKEDIN_CREDENTIAL_REF || "").trim(),
          authorizationRef:"passport-grant:" + session.grant_id,
          linkedinVersion:String(serviceOrigins?.CLIP_LINKEDIN_API_VERSION || "").trim(),
          publisherEnabled:serviceOrigins?.CLIP_LINKEDIN_PUBLISH_ENABLED === "true",
          orgAccessVerified:serviceOrigins?.CLIP_LINKEDIN_ORG_ACCESS_VERIFIED === "true",
          writePermissionVerified:serviceOrigins?.CLIP_LINKEDIN_WRITE_VERIFIED === "true",
          readPermissionVerified:serviceOrigins?.CLIP_LINKEDIN_READ_VERIFIED === "true",
          fetchImpl:clipLinkedInFetch,
        });
        const published=receipt.state === "published";
        const held=receipt.manual_reconciliation_required===true ||
          receipt.state === "reconciliation_required" ||
          receipt.state === "duplicate_or_reconciliation_hold";
        return json(res,published?200:held?409:502,{
          ok:published,
          state:receipt.state,
          publication_performed:published?true:
            (held || receipt.provider_may_have_published===true)?null:false,
          publication_may_have_occurred:receipt.provider_may_have_published===true,
          automatic_retry_allowed:false,
          authorization:{scope:"home.clip.publish",
            resource_ref:resourceRef,grant_id:session.grant_id,mode:session.mode},
          secret_material_returned:false,
          receipt,
        });
      } catch (error) {
        // Safe fixed errors: never return LinkedIn token, HTTP response text,
        // private claim location, session cookie, or upstream JSON.
        const known=new Set([
          "clip_linkedin_passport_grant_required",
          "clip_linkedin_publisher_disabled",
          "clip_linkedin_durable_claim_state_required",
          "clip_linkedin_credential_missing",
          "clip_linkedin_credential_selection_ambiguous",
          "clip_linkedin_private_organization_allowlist_missing",
          "clip_linkedin_organization_identity_mismatch",
          "clip_linkedin_journal_release_receipt_unverified",
          "clip_linkedin_journal_derivative_missing",
          "clip_linkedin_journal_receipt_reference_mismatch",
          "clip_linkedin_journal_publication_receipt_missing",
          "clip_linkedin_journal_publication_receipt_unverified",
          "home_clip_journal_handoff_missing",
          "home_clip_journal_slug_invalid",
          "clip_journal_durable_state_root_required",
        ]);
        const state=known.has(String(error?.message))?error.message:"clip_linkedin_publish_held";
        return json(res,503,{ok:false,state,
          publication_performed:false,automatic_retry_allowed:false,
          secret_material_returned:false});
      }
    }

    if (req.method === "POST" && url.pathname === "/api/clip/journal/facebook") {
      let body;
      let resourceRef;
      try {
        body = await readJsonBody(req, 8192);
        resourceRef = journalStoryResourceRef(body.slug);
      } catch (error) {
        return json(res, 400, {
          ok: false,
          state: error?.message || "clip_journal_publish_request_invalid",
          publication_performed: false,
        });
      }

      const session = sessionFor(req, "home.clip.publish", resourceRef);
      if (!session.ok) return json(res, session.status, session);
      if (!credentialVault) {
        return json(res, 503, {
          ok: false,
          state: "credential_vault_not_configured",
          publication_performed: false,
        });
      }

      try {
        const scopedAuth = session.grant_id
          ? "passport-grant:" + session.grant_id
          : "local-development:home.clip.publish";
        const stateRoot = serviceOrigins?.EVERCRAFT_CLIP_JOURNAL_STATE_DIR || "";
        const cfbSeries = /^college-football-power-rankings-\d{4}-\d{2}-\d{2}$/.test(body.slug);
        const receipt = cfbSeries
          ? await publishJournalStoryFacebookFromHome({
              repoRoot,slug:body.slug,credentialStateDir,stateRoot,
              authorizationRef:scopedAuth,
            })
          : await publishGeneralJournalFacebookFromHome({
              repoRoot,slug:body.slug,credentialStateDir,stateRoot,
              authorizationRef:scopedAuth,
              expectedPageId:String(serviceOrigins?.CLIP_FACEBOOK_JOURNAL_PAGE_ID || "").trim(),
              publisherEnabled:serviceOrigins?.CLIP_FACEBOOK_JOURNAL_PUBLISH_ENABLED==="true",
              writePermissionVerified:serviceOrigins?.CLIP_FACEBOOK_JOURNAL_WRITE_VERIFIED==="true",
              fetchImpl:clipFacebookFetch,
            });
        const published = receipt.state === "published";
        const previouslyAttempted = receipt.state === "duplicate_or_reconciliation_hold";
        const unresolved = previouslyAttempted || receipt.state === "reconciliation_required";
        const mayHavePublished = receipt.provider_may_have_published === true ||
          receipt.state === "published_postflight_failed" || unresolved;
        return json(res, published ? 200 : unresolved ? 409 : 502, {
          ok: published,
          publication_may_have_occurred: mayHavePublished,
          manual_reconciliation_required: unresolved,
          automatic_retry_allowed: false,
          subject: session.subject,
          authorization: {
            scope: "home.clip.publish",
            resource_ref: resourceRef,
            mode: session.mode,
            grant_id: session.grant_id || null,
          },
          publication_performed: published || receipt.state === "published_postflight_failed"
            ? true : mayHavePublished ? null : false,
          secret_material_returned: false,
          receipt,
        });
      } catch (error) {
        const safeError = String(error?.message || "");
        const state = /^clip_facebook_general_[a-z_]+$/.test(safeError)
          ? safeError : "clip_journal_publish_failed";
        return json(res, 400, {
          ok: false,
          state,
          authorization: {
            scope: "home.clip.publish",
            resource_ref: resourceRef,
            mode: session.mode,
            grant_id: session.grant_id || null,
          },
          publication_performed: false,
          secret_material_returned: false,
        });
      }
    }

    if (req.method === "GET" && url.pathname === "/lineage") {
      const session = sessionFor(req, "home.systemia.read");
      if (!session.ok) return json(res, session.status, session);
      if (!lineageControlRoom) {
        return json(res, 503, {
          ok: false,
          state: "lineage_control_room_not_configured",
        });
      }
      return html(res, 200, lineageControlRoomHtml);
    }

    const lineageReadRoute = (
      req.method === "GET" &&
      /^\/api\/lineage\/(?:health|snapshot|commit|diff|integrity)$/.test(
        url.pathname
      )
    );
    if (lineageReadRoute) {
      const session = sessionFor(req, "home.systemia.read");
      if (!session.ok) return json(res, session.status, session);
      if (!lineageControlRoom) {
        return json(res, 503, {
          ok: false,
          state: "lineage_control_room_not_configured",
        });
      }

      try {
        let result;
        if (url.pathname === "/api/lineage/health") {
          result = await lineageControlRoom.health();
        } else if (url.pathname === "/api/lineage/snapshot") {
          result = await lineageControlRoom.snapshot({
            ref: url.searchParams.get("ref") || "HEAD",
            limit: Number(url.searchParams.get("limit") || 160),
          });
        } else if (url.pathname === "/api/lineage/commit") {
          result = await lineageControlRoom.commit(
            url.searchParams.get("id") || ""
          );
        } else if (url.pathname === "/api/lineage/diff") {
          result = await lineageControlRoom.diff(
            url.searchParams.get("from") || "",
            url.searchParams.get("to") || ""
          );
        } else {
          result = await lineageControlRoom.integrity({
            fast: url.searchParams.get("fast") !== "0",
          });
        }

        return json(res, 200, {
          ...result,
          home_handoff: {
            authenticated: true,
            scope: "home.systemia.read",
            read_only: true,
            mutation_authority: false,
            profile_persisted: false,
            secret_text_returned: false,
            compute_origin_exposed: false,
          },
        });
      } catch (error) {
        return json(res, 502, {
          ok: false,
          state: String(
            error?.message || "lineage_control_room_handoff_failed"
          ),
          mutation_authority: false,
          secret_material_exposed: false,
          private_origin_exposed: false,
        });
      }
    }

    if (req.method === "POST" && url.pathname === "/api/os/apps/install-plan") {
      const session = sessionFor(req);
      if (!session.ok) return json(res, session.status, session);
      try {
        const body = await readJsonBody(req, 32768);
        const result = planEvercraftHomeOsAppInstall({
          productKey: body.product_key,
          subjectRef: session.subject,
          targetDeviceClass: body.target_device_class || process.env.EVERCRAFT_OS_DEVICE_CLASS || "unknown",
          nodeId: body.node_id || process.env.EVERCRAFT_NODE_ID || null
        });
        return json(res, result.state === "plan_ready" ? 200 : 409, {
          ok: result.state === "plan_ready",
          subject: session.subject,
          ...result
        });
      } catch (error) {
        const state = String(error?.message || "os_app_install_plan_failed");
        return json(res, state.startsWith("public_product_not_found:") ? 404 : 400, {
          ok: false,
          state,
          install_performed: false,
          grants_issued: false,
          execution_authority_granted: false,
          payment_authority_granted: false
        });
      }
    }

    if (req.method === "GET" && url.pathname === "/api/os/apps") {
      const session = sessionFor(req);
      if (!session.ok) return json(res, session.status, session);
      try {
        const productKey = url.searchParams.get("product") || null;
        return json(res, 200, {
          ok: true,
          subject: session.subject,
          ...readEvercraftOsApps({ productKey })
        });
      } catch (error) {
        const state = String(error?.message || "os_app_catalog_failed");
        return json(res, state.startsWith("public_product_not_found:") ? 404 : 400, {
          ok: false,
          state,
          installation_performed: false,
          authority_granted: false
        });
      }
    }

    if (req.method === "GET" && url.pathname === "/api/os/status") {
      const session = sessionFor(req);
      if (!session.ok) return json(res, session.status, session);
      return json(res, 200, {
        ok: true,
        subject: session.subject,
        ...readEvercraftOsStatus(),
      });
    }

    if (req.method === "GET" && url.pathname === "/api/systemia/inventory") {
      const session = sessionFor(req, "home.systemia.read");
      if (!session.ok) return json(res, session.status, session);
      return json(res, 200, {
        ok: true,
        subject: session.subject,
        authority: "systemia-read-only",
        inventory: readSystemiaInventory(repoRoot),
      });
    }

    if (req.method === "POST" && url.pathname === "/api/systemia/plan") {
      const session = sessionFor(req, "home.systemia.plan");
      if (!session.ok) return json(res, session.status, session);
      try {
        const request = await readJsonBody(req);
        const result = planSystemiaMission(request, repoRoot);
        return json(res, 200, { ok: true, subject: session.subject, ...result });
      } catch (error) {
        return json(res, 400, { ok: false, state: error?.message || "mission_plan_invalid" });
      }
    }

    if (req.method === "GET" && url.pathname === "/api/intelligence/options") {
      const session = sessionFor(req);
      if (!session.ok) return json(res, session.status, session);
      return json(res, 200, {
        ok: true,
        subject: session.subject,
        ...intelligenceOptions({
          credentialVault,
          ravenConfigured: Boolean(ravenWorkBridgeUrl && ravenWorkBridgeToken),
          env: serviceOrigins,
        }),
      });
    }

    if (req.method === "POST" && url.pathname === "/api/intelligence/ask") {
      const session = sessionFor(req, "home.raven.execute");
      if (!session.ok) return json(res, session.status, session);
      try {
        const body = await readJsonBody(req, 65536);
        const result = await askIntelligence({
          provider: body.provider,
          message: body.message,
          lane: body.lane,
          credentialVault,
          credentialStateDir,
          ravenConfigured: Boolean(ravenWorkBridgeUrl && ravenWorkBridgeToken),
          ravenWorkBridgeUrl,
          ravenWorkBridgeToken,
          ravenReceiptDir,
          env: serviceOrigins,
        }, repoRoot);
        return json(res, result.state === "executed" ? 200 : 409, {
          ok: result.state === "executed",
          subject: session.subject,
          authorization: {
            scope: "home.raven.execute",
            mode: session.mode,
            grant_id: session.grant_id || null,
            internal_analysis_only: true,
          },
          ...result,
        });
      } catch (error) {
        return json(res, 400, {
          ok: false,
          state: error?.message || "intelligence_request_failed",
          external_side_effects_authorized: false,
        });
      }
    }

    if (req.method === "POST" && url.pathname === "/api/raven/command-plan") {
      const session = sessionFor(req, "home.systemia.plan");
      if (!session.ok) return json(res, session.status, session);
      try {
        const body = await readJsonBody(req, 32768);
        const result = planRavenCommand({
          message: body.message,
          lane: body.lane,
        }, repoRoot);
        return json(res, 200, {
          ok: true,
          subject: session.subject,
          ...result,
        });
      } catch (error) {
        return json(res, 400, {
          ok: false,
          state: error?.message || "raven_command_plan_failed",
          execution_authority_granted: false,
        });
      }
    }

    if (req.method === "POST" && url.pathname === "/api/raven/execute") {
      const session = sessionFor(req, "home.raven.execute");
      if (!session.ok) return json(res, session.status, session);
      try {
        const body = await readJsonBody(req, 32768);
        const result = await executeRavenCommand({
          message: body.message,
          lane: body.lane,
          bridgeUrl: ravenWorkBridgeUrl,
          bridgeToken: ravenWorkBridgeToken,
          receiptDir: ravenReceiptDir,
        }, repoRoot);
        return json(res, result.state === "executed" ? 200 : 409, {
          ok: result.state === "executed",
          subject: session.subject,
          authorization: {
            scope: "home.raven.execute",
            mode: session.mode,
            grant_id: session.grant_id || null,
            internal_read_only_only: true,
          },
          ...result,
        });
      } catch (error) {
        return json(res, 400, {
          ok: false,
          state: error?.message || "raven_command_execution_failed",
          execution_performed: false,
          external_side_effects_authorized: false,
          base44_required: false,
        });
      }
    }

    if (req.method === "GET" && url.pathname === "/api/raven/overview") {
      const session = sessionFor(req);
      if (!session.ok) return json(res, session.status, session);
      return json(res, 200, {
        ok: true,
        subject: session.subject,
        ...readRavenOverview(repoRoot),
      });
    }

    if (req.method === "GET" && url.pathname === "/api/yard/overview") {
      const session = sessionFor(req, "home.yard.read");
      if (!session.ok) return json(res, session.status, session);
      return json(res, 200, { ok: true, subject: session.subject, ...readYardOverview(yardStateDir) });
    }

    if (req.method === "GET" && url.pathname === "/api/network/overview") {
      const session = sessionFor(req, "home.network.read");
      if (!session.ok) return json(res, session.status, session);
      return json(res, 200, { ok: true, subject: session.subject, ...readNetworkOverview(repoRoot) });
    }

    if (req.method === "GET" && url.pathname === "/api/executive/payments") {
      // Separate least-privilege Passport scope: generic Home read cannot expose business settlement totals.
      const session = sessionFor(req, "home.payments.read");
      if (!session.ok) return json(res, session.status, session);
      return json(res, 200, {
        ok: true, subject: session.subject,
        ...(await executivePayments.read()),
      });
    }

    if (req.method === "GET" && url.pathname === "/api/continuity/status") {
      const session = sessionFor(req, "home.read");
      if (!session.ok) return json(res, session.status, session);
      return json(res, 200, {
        ok: true, subject: session.subject,
        ...readLocalVaultReadiness({
          vaultDir: String(serviceOrigins?.EVERCRAFT_CONTINUITY_VAULT_DIR || "").trim(),
        }),
      });
    }

    if (req.method === "GET" && url.pathname === "/api/executive/commercial-continuity") {
      // Commercial history is owner-only; local development bypass is not an
      // identity proof. Reuse the current Home Identity + Passport decision.
      if (authMode !== "passport") return json(res, 403, {ok:false,state:"owner_session_required"});
      const session = sessionFor(req, "home.read");
      if (!session.ok) return json(res, session.status, session);
      if (session.subject !== ownerSubjectRef) return json(res,403,{ok:false,state:"owner_session_required"});
      return json(res, 200, readExecutiveCommercialContinuity({
        directory:String(serviceOrigins?.SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR || "").trim(),
      }));
    }

    if (req.method === "GET" && url.pathname === "/api/executive/evidence") {
      const session = sessionFor(req, "home.read");
      if (!session.ok) return json(res, session.status, session);
      return json(res, 200, {
        ok: true, subject: session.subject,
        ...readExecutiveEvidence({ repoRoot }),
      });
    }

    if (req.method === "GET" && url.pathname === "/api/overview") {
      const session = sessionFor(req);
      if (!session.ok) return json(res, session.status, session);

      const services = await Promise.all(registry.services.map(probe));
      const owned = services.filter((item) => item.ownership === "evercraft-owned");
      return json(res, 200, {
        ok: true,
        schema: "evercraft.home-overview.v1",
        timestamp: new Date().toISOString(),
        subject: session.subject,
        direct_mode_default: true,
        control_plane: {
          owned_services: owned.length,
          configured: owned.filter((item) => item.configured).length,
          reachable: owned.filter((item) => item.state === "reachable").length,
        },
        services,
      });
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      return json(res, 405, { ok: false, error: "method_not_allowed" });
    }

    const relative = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "");
    const target = path.resolve(publicDir, relative);
    if (!target.startsWith(publicDir + path.sep) && target !== path.join(publicDir, "index.html")) {
      return json(res, 403, { ok: false, error: "forbidden" });
    }

    const file = fs.existsSync(target) && fs.statSync(target).isFile()
      ? target
      : path.join(publicDir, "index.html");
    const ext = path.extname(file);
    const type = ext === ".html"
      ? "text/html; charset=utf-8"
      : ext === ".css"
        ? "text/css; charset=utf-8"
        : "application/octet-stream";
    res.writeHead(200, {
      ...securityHeaders,
      "content-type": type,
      "cache-control": ext === ".html" ? "no-store" : "public, max-age=300",
    });
    if (req.method === "HEAD") return res.end();
    res.end(fs.readFileSync(file));
  });

  await new Promise((resolve, reject) => {
    app.once("error", reject);
    app.listen(port, host, resolve);
  });

  const address = app.address();
  const actualPort = typeof address === "object" && address ? address.port : port;
  const url = `http://${host}:${actualPort}`;

  return {
    schema: "evercraft.home.runtime.v1",
    instanceId,
    url,
    host,
    port: actualPort,
    authMode,
    health: async () => homeHealth(),
    setDeploymentReceipt: (receiptRef) => {
      const ref = String(receiptRef || "").trim();
      if (!ref) throw new Error("deployment_receipt_ref_required");
      deploymentReceiptRef = ref;
      return homeHealth();
    },
    close: async () => {
      if (closed) return;
      closed = true;
      await new Promise((resolve, reject) =>
        app.close((error) => error ? reject(error) : resolve())
      );
    },
  };
}

async function main() {
  const runtime = await startEvercraftHomeServer();
  console.log(`Evercraft Home listening on ${runtime.url}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
