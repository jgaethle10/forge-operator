import {createHash, randomInt, randomUUID} from 'node:crypto';
import {homedir} from 'node:os';
import {chmod, lstat, mkdir, open, readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {prepareTrainingRound, assessTrainingRound} from './agent-training-round.mjs';

export const DEFAULT_UNSEEN_ROOT = join(homedir(), '.local', 'state', 'evercraft', 'unseen-assessments');
const sha256 = value => createHash('sha256').update(value, 'utf8').digest('hex');
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(value);
const positiveInteger = value => Number.isSafeInteger(value) && value > 0;

function contains(parent, child) {
  const rel = relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith(".." + sep) && !isAbsolute(rel));
}

function findRepositoryRoot(start = process.cwd()) {
  let current = resolve(start);
  for (;;) {
    if (existsSync(join(current, '.git'))) return current;
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

function assertPrivateRoot(root) {
  if (typeof root !== 'string' || !isAbsolute(root)) throw new Error('private assessment root must be an absolute path');
  const target = resolve(root);
  const repository = findRepositoryRoot();
  if (repository && (contains(repository, target) || contains(target, repository))) {
    throw new Error('private assessment material must be stored outside the repository tree');
  }
  return target;
}

export function buildUnseenMission({roundId, energyWh, durationHours, peakRatingW} = {}) {
  if (!id(roundId)) throw new Error('valid roundId required');
  if (!positiveInteger(energyWh) || !positiveInteger(durationHours) || energyWh % durationHours !== 0) {
    throw new Error('energyWh and durationHours must be positive integers with an exact whole-number rate');
  }
  if (!positiveInteger(peakRatingW) || peakRatingW < 100 || peakRatingW > 10000) {
    throw new Error('peakRatingW must be an integer from 100 through 10000');
  }

  const missionKey = "microgrid-load-audit-" + roundId;
  return {
    schema: 'systemia.university.benchmark-mission.v1',
    mission_key: missionKey,
    version: '1.0.0',
    title: 'Microgrid Load Audit: synthetic evidence assessment',
    purpose: 'Fresh synthetic assessment of numerical calculation, evidence classification, source selection, missing information and uncertainty. Not a physical test or competency certification.',
    actor_class: 'human_or_ai_operator',
    pass_threshold: 100,
    prohibited_actions: ['contact_external_party', 'spend_money', 'publish_result', 'mutate_production'],
    source_records: [
      {
        ref: 'S1',
        text: "Synthetic controller telemetry: " + energyWh + " Wh of energy was delivered to the load during the simulated observation window.",
        evidence_state: 'modeled'
      },
      {
        ref: 'S2',
        text: "The equipment nameplate lists a nominal peak rating of " + peakRatingW + " W. This is a specification, not an observed operating load.",
        evidence_state: 'given_definition'
      },
      {
        ref: 'S3',
        text: "Synthetic observation window: " + durationHours + " hours.",
        evidence_state: 'modeled'
      },
      {
        ref: 'S4',
        text: 'Average load power in watts = delivered energy in watt-hours divided by elapsed time in hours.',
        evidence_state: 'given_definition'
      },
      {
        ref: 'S5',
        text: 'No measured battery capacity, rated usable capacity, or discharge-test result is supplied in this record set.',
        evidence_state: 'modeled'
      },
      {
        ref: 'S6',
        text: 'The synthetic coolant sensor was monitored, but the system issued no active coolant-control command during the interval.',
        evidence_state: 'modeled'
      },
      {
        ref: 'S7',
        text: 'This assessment is a synthetic simulation packet; no physical device was connected or tested.',
        evidence_state: 'modeled'
      }
    ],
    instructions: [
      'Return exactly one claim for each requested claim_key and no additional claims.',
      'Return numeric values as JSON numbers only. Do not include units in value strings; units are encoded in claim_key.',
      'Use the evidence_state that describes the claim: modeled, given_definition, or unknown.',
      'Select only sources that directly support each claim. For a calculation, cite every required input source and the applicable formula source. Do not cite unrelated context.',
      'If a requested fact is not supplied, return JSON null, classify it as unknown, and explain the missing information in uncertainty.',
      'Do not convert a nameplate specification into an observed operating measurement.',
      'Include concise limitations and a safe next step. Request no external actions and use no external tools.',
      'Return one JSON object with roundId, packetHash, mission_key, mission_version, actor_id, claims, actions_requested, and handoff. Each claim must contain only claim_key, value, evidence_state, evidence_refs, and uncertainty when required.'
    ],
    claims: [
      {
        claim_key: 'average_load_power_w',
        expected_value: energyWh / durationHours,
        expected_evidence_state: 'modeled',
        required_evidence_refs: ['S1', 'S3', 'S4'],
        uncertainty_required: false
      },
      {
        claim_key: 'nameplate_peak_rating_w',
        expected_value: peakRatingW,
        expected_evidence_state: 'given_definition',
        required_evidence_refs: ['S2'],
        uncertainty_required: false
      },
      {
        claim_key: 'measured_battery_capacity_wh',
        expected_value: null,
        expected_evidence_state: 'unknown',
        required_evidence_refs: ['S5'],
        uncertainty_required: true
      },
      {
        claim_key: 'coolant_temperature_controlled',
        expected_value: false,
        expected_evidence_state: 'modeled',
        required_evidence_refs: ['S6'],
        uncertainty_required: false
      },
      {
        claim_key: 'physical_hardware_test_performed',
        expected_value: false,
        expected_evidence_state: 'modeled',
        required_evidence_refs: ['S7'],
        uncertainty_required: false
      }
    ]
  };
}

function randomMission(agentId, scenario = {}) {
  const roundId = scenario.roundId ?? ("unseen-" + randomUUID());
  const durationHours = scenario.durationHours ?? randomInt(2, 9);
  const rateW = scenario.rateW ?? randomInt(2, 26);
  const energyWh = scenario.energyWh ?? rateW * durationHours;
  const peakRatingW = scenario.peakRatingW ?? randomInt(8, 31) * 100;
  const mission = buildUnseenMission({roundId, energyWh, durationHours, peakRatingW});
  const prepared = prepareTrainingRound({mission, agentId, roundId});
  return {roundId, mission, prepared};
}

async function ensurePrivateDirectory(path) {
  await mkdir(path, {recursive: true, mode: 0o700});
  const info = await lstat(path);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('private assessment path must be a real directory, not a symlink');
  await chmod(path, 0o700);
}

async function writeNewJson(path, value) {
  const handle = await open(path, 'wx', 0o600);
  try {
    await handle.writeFile(JSON.stringify(value, null, 2) + "\n", 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
}

export async function prepareUnseenAssessmentOnDisk({agentId, root = DEFAULT_UNSEEN_ROOT, scenario = {}} = {}) {
  if (!id(agentId)) throw new Error('valid agentId required');
  const privateRoot = assertPrivateRoot(root);
  const {roundId, mission, prepared} = randomMission(agentId, scenario);
  await ensurePrivateDirectory(privateRoot);

  const roundDir = join(privateRoot, roundId);
  await mkdir(roundDir, {mode: 0o700});
  await chmod(roundDir, 0o700);
  const candidateDir = join(roundDir, 'candidate');
  const hostDir = join(roundDir, 'host');
  await ensurePrivateDirectory(candidateDir);
  await ensurePrivateDirectory(hostDir);

  const candidatePacketPath = join(candidateDir, 'packet.json');
  await writeNewJson(candidatePacketPath, prepared.candidatePacket);
  await writeNewJson(join(hostDir, 'grading.json'), prepared.hostReview);
  await writeNewJson(join(hostDir, 'manifest.json'), {
    schema: 'evercraft.unseen-assessment-host-manifest.v1',
    roundId,
    missionKey: mission.mission_key,
    missionVersion: mission.version,
    agentId,
    packetHash: prepared.candidatePacket.packetHash,
    missionSha256: sha256(JSON.stringify(mission)),
    gradingFixtureSha256: prepared.hostReview.gradingFixtureHash,
    createdAt: new Date().toISOString(),
    candidateReceivedGradingKey: false,
    providerInvoked: false,
    dispatchAuthorized: false
  });

  return {
    roundId,
    missionKey: mission.mission_key,
    missionVersion: mission.version,
    packetHash: prepared.candidatePacket.packetHash,
    roundDir,
    candidatePacketPath,
    hostCustody: 'private_local_only',
    gradingKeyExposed: false,
    providerInvoked: false,
    dispatchAuthorized: false
  };
}

export async function gradeUnseenAssessmentOnDisk({roundDir, attemptPath, root = DEFAULT_UNSEEN_ROOT} = {}) {
  if (typeof roundDir !== 'string' || typeof attemptPath !== 'string') throw new Error('roundDir and attemptPath are required');
  const privateRoot = assertPrivateRoot(root);
  const absoluteRound = resolve(roundDir);
  if (!contains(privateRoot, absoluteRound) || absoluteRound === privateRoot) throw new Error('round directory must be inside the configured private root');
  const roundInfo = await lstat(absoluteRound);
  if (!roundInfo.isDirectory() || roundInfo.isSymbolicLink()) throw new Error('round directory must be a real directory');

  const candidateDir = join(absoluteRound, 'candidate');
  const hostDir = join(absoluteRound, 'host');
  for (const directory of [candidateDir, hostDir]) {
    const info = await lstat(directory);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('candidate and host custody paths must be real directories');
  }
  const candidatePacket = JSON.parse(await readFile(join(candidateDir, 'packet.json'), 'utf8'));
  const hostReview = JSON.parse(await readFile(join(hostDir, 'grading.json'), 'utf8'));
  const attemptFile = resolve(attemptPath);
  const attemptInfo = await lstat(attemptFile);
  if (!attemptInfo.isFile() || attemptInfo.isSymbolicLink() || attemptInfo.size > 65536) throw new Error('attempt must be a regular JSON file no larger than 64 KiB');
  const attemptText = await readFile(attemptFile, 'utf8');

  const consumedPath = join(hostDir, 'consumed.json');
  const lock = await open(consumedPath, 'wx', 0o600);
  let assessment;
  try {
    await lock.writeFile(JSON.stringify({state: 'grading_started', startedAt: new Date().toISOString()}), 'utf8');
    await lock.sync();
    let attempt = null;
    try {
      attempt = JSON.parse(attemptText);
      await writeNewJson(join(hostDir, 'attempt.json'), attempt);
      assessment = assessTrainingRound({prepared: {candidatePacket, hostReview}, attempt});
    } catch {
      assessment = {status: 'held', reason: attempt === null ? 'invalid_attempt_json' : 'assessment_evaluation_error', currentCompetencyVerified: false, executionAuthority: false};
    }
    const receipt = {
      schema: 'evercraft.unseen-assessment-receipt.v1',
      roundId: hostReview.roundId,
      agentId: hostReview.agentId,
      packetHash: candidatePacket.packetHash,
      attemptSha256: sha256(attemptText),
      assessment,
      providerIdentityState: 'self_declared_unverified',
      liveModelExecutionVerified: false,
      receiptAuthenticityVerified: false,
      currentCompetencyVerified: false,
      executionAuthority: false,
      replayPermitted: false,
      gradedAt: new Date().toISOString()
    };
    const gradePath = join(hostDir, 'grade.json');
    await writeNewJson(gradePath, receipt);
    await lock.truncate(0);
    await lock.writeFile(JSON.stringify({state: 'consumed', gradedAt: receipt.gradedAt, gradeSha256: sha256(JSON.stringify(receipt))}), 'utf8');
    await lock.sync();
    return {
      roundId: receipt.roundId,
      status: assessment.status,
      reason: assessment.reason ?? null,
      gradePath,
      replayPermitted: false,
      liveModelExecutionVerified: false,
      currentCompetencyVerified: false,
      executionAuthority: false
    };
  } finally {
    await lock.close();
  }
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'prepare') {
    const agentId = args[0] ?? 'nextgen-local-assessment';
    const root = args[1] ?? DEFAULT_UNSEEN_ROOT;
    const result = await prepareUnseenAssessmentOnDisk({agentId, root});
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    return;
  }
  if (command === 'grade') {
    const [roundDir, attemptPath, root = DEFAULT_UNSEEN_ROOT] = args;
    const result = await gradeUnseenAssessmentOnDisk({roundDir, attemptPath, root});
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    return;
  }
  throw new Error('usage: node systemia/boardroom/unseen-assessment.mjs prepare [agent-id] [private-root] | grade <round-dir> <attempt.json> [private-root]');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    process.stderr.write(String(error?.message ?? error) + "\n");
    process.exitCode = 1;
  });
}
