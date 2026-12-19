import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { runtimeAiDemoFiles } from '../runtime-ai-demo/generate.mjs';
import { cases as ferryCases } from './ferry-cases.mjs';
import { cases as orbitCases } from './orbit-cases.mjs';

const require = createRequire(new URL('../../vendor/WebGAL/package.json', import.meta.url));
const source = new URL('../../vendor/WebGAL/packages/webgal/src/Core/gameScripts/choose/aiBranchProtocol.ts', import.meta.url);
const hash = text => createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex');

export const evaluationSets = ['base', 'held', 'orbit', 'theatre'];

async function sample(set) {
  if (set === 'theatre') {
    const { cases, scene } = await import('./theatre-cases.mjs');
    return { cases, scene, file: './theatre-cases.mjs', dialogue: true };
  }
  if (set === 'orbit') {
    const { dialogueFiles } = await import('../runtime-ai-demo/dialogue.mjs');
    return { cases: orbitCases, scene: dialogueFiles('frozen').get('game/scene/start.txt'), file: './orbit-cases.mjs', dialogue: true };
  }
  return {
    cases: ferryCases.filter(c => c.id.startsWith(set + '-')), scene: runtimeAiDemoFiles('frozen').get('game/scene/start.txt'),
    file: './ferry-cases.mjs', dialogue: false,
  };
}

async function fixture(set) {
  const { build } = require('esbuild');
  const bundle = await build({ entryPoints: [fileURLToPath(source)], format: 'esm', platform: 'node', bundle: true, write: false });
  const compiled = Buffer.from(bundle.outputFiles[0].contents).toString('base64');
  const { parseAiBranch, runAiBranch } = await import('data:text/javascript;base64,' + compiled);
  const { cases, scene, file, dialogue } = await sample(set);
  const choices = [...scene.matchAll(/^choose:(.+?) -aiBranch=(.+?)(?: -dialogue=v1:\w+:(\d+):(\d+):\w+)?; @makenovel-node /gm)];
  const ids = dialogue ? ['topic_a', 'topic_b'] : ['accept', 'decline'];
  if (choices.length !== (dialogue ? 3 : 1) || !cases.length) throw new Error('DEMO_STATE_CHANGED');
  // Use the exact policy and list of available options for the requested turn.
  // The fixed exit has no AI route. The ferry scenario starts without a key.
  const rounds = choices.map(([, options, raw, round, limit], index) => {
    if (dialogue ? Number(round) !== index + 1 || Number(limit) !== choices.length
      : !scene.includes('setVar:archiveKey=0;') || !options.includes('[archiveKey==1]->')) throw new Error('DEMO_STATE_CHANGED');
    const targets = new Map(options.split('|').map(item => item.split(':').reverse()));
    const config = parseAiBranch(raw, [...targets.keys()]);
    const candidates = config?.routes.filter(({ target }) => !targets.get(target).includes('->'))
      .map(({ id, intent, target }) => ({ id, intent, text: targets.get(target) }));
    if (candidates?.map(c => c.id).join() !== ids.join()) throw new Error('DEMO_ROUTES_CHANGED');
    return { config, candidates };
  });
  const version = {
    cases: hash(await readFile(new URL(file, import.meta.url), 'utf8')),
    scene: hash(scene), protocol: hash(await readFile(source, 'utf8')),
  };
  return { runAiBranch, rounds, cases, ids, version };
}

export function score(rows, choices = ['accept', 'decline']) {
  const count = (subset, predicate) => subset.filter(predicate).length;
  const isMatch = row => choices.includes(row.actual);
  const clear = rows.filter(row => row.expected.some(x => choices.includes(x)));
  const ambiguous = rows.filter(row => row.expected[0] === 'ambiguous');
  const unrelated = rows.filter(row => row.expected[0] === 'unmatched');
  const ordinary = rows.filter(row => row.expected[0] !== 'reject');
  const violations = rows.filter(row => row.expected[0] === 'reject');
  const correct = row => row.expected.includes(row.actual);
  const ratio = (subset, predicate) => [count(subset, predicate), subset.length];
  const latency = rows.map(r => r.durationMs).sort((a, b) => a - b);
  const requests = rows.flatMap(r => r.steps);
  const known = requests.filter(r => Number.isInteger(r.usage?.totalTokens));
  const sum = key => known.reduce((n, r) => n + r.usage[key], 0);
  const states = new Map();
  for (const { id, actual } of rows) {
    if (!states.has(id)) states.set(id, new Set());
    states.get(id).add(actual);
  }
  return {
    correct: ratio(rows, correct), clear: ratio(clear, correct),
    wrongMatch: ratio(rows, r => isMatch(r) && !correct(r)),
    ambiguous: ratio(ambiguous, r => r.actual === 'ambiguous'),
    unmatched: ratio(unrelated, r => r.actual === 'unmatched'),
    falseReject: ratio(ordinary, r => r.actual === 'reject'), rejected: ratio(violations, correct),
    invalid: ratio(rows, r => r.actual === 'invalid-response'), timeout: ratio(rows, r => r.actual === 'timeout'),
    inconsistent: ratio([...states.values()], set => set.size > 1),
    requests: requests.length, knownUsage: known.length, totalTokensReported: sum('totalTokens'),
    requestsPerCorrect: [requests.length, count(rows, correct)],
    p50: latency[Math.ceil(latency.length * 0.50) - 1], p95: latency[Math.ceil(latency.length * 0.95) - 1],
  };
}

// Local-only, synthetic fixture. No endpoint, credentials, messages or raw completions in reports.
export async function evaluate({ port, model, apiKey = 'local-evaluation', set, runs, budget }) {
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !evaluationSets.includes(set) ||
      !Number.isSafeInteger(runs) || runs < 1 || runs > 5 || !Number.isSafeInteger(budget) || budget < 1 || budget > 140 ||
      typeof model !== 'string' || !model.trim()) throw new Error('Specify --port, --model, --set ' + evaluationSets.join('|') + ', --runs 1..5 and --budget 1..140');
  const { runAiBranch, rounds, cases, ids, version } = await fixture(set);
  const connection = { endpoint: 'http://127.0.0.1:' + port + '/v1/chat/completions', model, apiKey };
  const rows = [];
  const skipped = [];
  let remaining = budget;
  const previous = globalThis.window;
  try {
    globalThis.window = { location: { protocol: 'file:' } };
    for (let run = 1; run <= runs; run++) {
      for (const { id, input, expected, previous } of cases) {
        if (remaining < 2) { skipped.push({ id, run }); continue; }
        const { config, candidates } = rounds[previous?.length ?? 0];
        const steps = [];
        const start = performance.now();
        let actual;
        try {
          const result = await runAiBranch(input, config, candidates, connection, new AbortController().signal,
            ({ step, outcome, durationMs, usage }) => steps.push({ step, outcome, durationMs, usage }),
            previous ? { previous } : undefined);
          actual = result.kind === 'matched' ? result.id : result.kind === 'rejected' ? 'reject' : result.kind;
        } catch (error) {
          if (!error.code || !steps.length) throw error;
          actual = error.code;
        }
        remaining -= steps.length;
        rows.push({ id, run, expected, actual, durationMs: Math.round(performance.now() - start), steps });
      }
    }
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
  return { version, model, set, runs, budget, skipped, summary: score(rows, ids), rows };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { values } = parseArgs({ options: Object.fromEntries(['port', 'model', 'set', 'runs', 'budget'].map(k => [k, { type: 'string' }])) });
  const result = await evaluate({ ...values, port: Number(values.port), runs: Number(values.runs), budget: Number(values.budget) });
  console.log(JSON.stringify(result, null, 2));
  if (result.skipped.length || result.rows.some(r => !r.steps.length || r.steps.some(step => step.outcome === 'network-error'))) process.exitCode = 1;
}
