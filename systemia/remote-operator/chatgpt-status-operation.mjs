import { createStatusAdmission } from './chatgpt-status-admission.mjs';
import { probeRemoteRecovery } from './recovery-probe.mjs';

// Review-only composition of existing admission and pinned recovery probe.
// Not mounted on any HTTP server; no OAuth issuer, new scheduler or executor.
// All configuration and credential custody belong to the trusted server.
const NODE = 'evercraft-node002-nextgen';

export function createChatGPTStatusOperation({
  admissionConfig, endpoint, controlToken, expectedIdentity,
  fetchImpl = fetch,
} = {}) {
  if (admissionConfig?.nodeId !== NODE || typeof endpoint !== 'string' ||
      typeof controlToken !== 'string' || !controlToken.trim() ||
      typeof fetchImpl !== 'function')
    throw Error('chatgpt_status_binding_not_configured');
  // Snapshot the independently maintained identity pin, never learn it from
  // the broker being tested or accept a caller-supplied target.
  const pin = typeof expectedIdentity === 'string'
    ? expectedIdentity : JSON.stringify(expectedIdentity);
  const now = admissionConfig.clock ?? Date.now;
  const admit = createStatusAdmission({...admissionConfig, clock: now});
  return async request => {
    if (request?.authorization === 'Bearer ' + controlToken)
      throw Error('remote_operator_status_denied');
    const before = await admit(request);
    const observation = await probeRemoteRecovery({
      endpoint, token: controlToken, expectedIdentity: pin, fetchImpl, now,
    });
    // Never publish a status observation after access is revoked during I/O.
    const after = await admit(request);
    if (before.node_id !== NODE || after.node_id !== NODE ||
        before.grant_id !== after.grant_id ||
        before.subject_ref !== after.subject_ref ||
        before.session_id !== after.session_id)
      throw Error('remote_operator_status_denied');
    if (observation.state !== 'authenticated_status_matches_pinned_identity' ||
        observation.authenticated_status_observed !== true ||
        observation.broker_pin_matches !== true ||
        observation.device_pin_matches !== true ||
        observation.operator_contract_verified !== true ||
        observation.mutation_performed !== false)
      throw Error('remote_operator_status_unverified');
    return Object.freeze({
      schema: 'evercraft.chatgpt.remote-status-observation.v1',
      ok: true, node_id: NODE, observed_at: new Date(now()).toISOString(),
      broker_reported_identity_matches_independent_pin: true,
      authenticated_status_observed: true,
      bounded_operator_contract_verified: true,
      physical_device_independently_attested: false,
      private_tunnel_traffic_independently_verified: false,
      execution_authorized: false, mutation_authorized: false,
      mutation_performed: false,
    });
  };
}
