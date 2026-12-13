import os from 'node:os';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

export function evaluate({platform, architecture, nodeVersion, provider, model, origin}) {
  const match = typeof origin === 'string' && /^http:\/\/127\.0\.0\.1(?::([0-9]{1,5}))?\/?$/.exec(origin);
  const localOrigin = Boolean(match && match[0] === origin && (!match[1] || (Number(match[1]) >= 1 && Number(match[1]) <= 65535)));
  const version = typeof nodeVersion === 'string' && /^v?([0-9]+)\.[0-9]+\.[0-9]+$/.exec(nodeVersion);
  const checks = {
    linux: platform === 'linux',
    candidateArchitecture: ['x64','arm64'].includes(architecture),
    candidateNodeVersion: Boolean(version && version[0] === nodeVersion && Number(version[1]) >= 20),
    explicitLocalProvider: provider === 'ollama',
    explicitModel: typeof model === 'string' && /^[a-zA-Z0-9._:-]{1,160}$/.test(model) && !/[\r\n]/.test(model),
    literalLoopbackOrigin: localOrigin
  };
  return {checks, passed: Object.values(checks).every(Boolean)};
}

function selfTest() {
  const valid = {platform:'linux',architecture:'x64',nodeVersion:'v22.0.0',provider:'ollama',model:'test-model',origin:'http://127.0.0.1:11434'};
  assert.equal(evaluate(valid).passed,true);
  for (const invalid of [{provider:'openai'},{model:''},{origin:'http://localhost:11434'},{origin:'http://192.0.2.1:11434'},{origin:'http://x:y@127.0.0.1:11434'},{origin:'https://127.0.0.1'},{origin:'http://127.0.0.1/?x=1'},{platform:'win32'},{nodeVersion:'v18.0.0'},{nodeVersion:'v22.bad'},{origin:'http://2130706433:11434'},{origin:'http://127.1:11434'},{origin:'http://127.0.0.1:0'},{origin:'http://127.0.0.1:65536'},{origin:' http://127.0.0.1'},{origin:'http://127.0.0.1/#'},{origin:'http://127.0.0.1\n'},{nodeVersion:'v22.0.0\n'},{origin:'http://[::1]:11434'},{model:'a b'},{model:'a\n'},{model:'a'.repeat(161)}]) {
    assert.equal(evaluate({...valid,...invalid}).passed,false);
  }
  console.log('23 synthetic preflight assertions passed; no deployment tested');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest();
  else {
    const result = evaluate({platform:os.platform(),architecture:os.arch(),nodeVersion:process.version,
      provider:process.env.RAVEN_INFERENCE_PROVIDER,model:process.env.RAVEN_INFERENCE_MODEL,
      origin:process.env.RAVEN_OLLAMA_ORIGIN ?? 'http://127.0.0.1:11434'});
    console.log(JSON.stringify({schema:'evercraft.sovereign-ai.preflight.r0',host:{platform:os.platform(),architecture:os.arch(),nodeVersion:process.version,cpuCount:os.cpus().length,totalMemoryBytes:os.totalmem()},...result,limitations:['candidate compatibility only','no network or model probe','no installation or security attestation']},null,2));
    process.exitCode = result.passed ? 0 : 1;
  }
}
