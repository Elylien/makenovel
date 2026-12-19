// Opt-in reproduction of the local Q4 evaluation. No dependency, model or
// server is installed with Studio, the Player or generated games.
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { evaluate, evaluationSets } from './evaluate.mjs';
import { checkAiGame } from './native.mjs';

const model = 'Qwen3-4B-Instruct-2507-Q4_K_M';
const expectedSha = '3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597';
const tasks = ['connection', 'review', 'route'];

async function loadModel(engine, file) {
  const packageRoot = path.join(engine, 'node_modules/node-llama-cpp');
  const info = JSON.parse(await readFile(path.join(packageRoot, 'package.json'), 'utf8'));
  if (info.name !== 'node-llama-cpp' || info.version !== '3.22.4') throw new Error('Expected node-llama-cpp@3.22.4');
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(file)) hash.update(bytes);
  if (hash.digest('hex') !== expectedSha) throw new Error('Model SHA-256 mismatch');
  const { getLlama, LlamaLogLevel, LlamaChatSession } = await import(pathToFileURL(path.join(packageRoot, 'dist/index.js')).href);
  const llama = await getLlama({ gpu: 'vulkan', build: 'never', skipDownload: true, progressLogs: false,
    logLevel: LlamaLogLevel.error, maxThreads: 6 });
  try {
    const weights = await llama.loadModel({ modelPath: path.resolve(file), gpuLayers: 'auto' });
    const context = await weights.createContext({ sequences: 1, contextSize: 4096, threads: 6 });
    const grammar = await llama.getGrammarFor('json');
    return {
      hardware: { gpu: llama.gpu, layers: weights.gpuLayers },
      async respond([system, user], signal) {
        signal.throwIfAborted();
        const sequence = context.getSequence();
        const session = new LlamaChatSession({ contextSequence: sequence, systemPrompt: system.content });
        const initial = sequence.tokenMeter.getState();
        try {
          const content = await session.prompt(user.content, { maxTokens: 256, temperature: 0, seed: 35, grammar, signal });
          const { usedInputTokens: prompt, usedOutputTokens: completion } = sequence.tokenMeter.diff(initial);
          return {
            choices: [{ message: { role: 'assistant', content }, finish_reason: completion >= 256 ? 'length' : 'stop' }],
            usage: { prompt_tokens: prompt, completion_tokens: completion, total_tokens: prompt + completion },
          };
        } finally { session.dispose(); sequence.dispose(); }
      },
      async dispose() { await context.dispose(); await weights.dispose(); await llama.dispose(); },
    };
  } catch (error) { await llama.dispose(); throw error; }
}

// One private adapter per evaluation. Charge the budget before queuing work,
// including any request that later times out or gets canceled.
export async function serve(engine, budget) {
  if (!Number.isInteger(budget) || budget < 1 || budget > 57) throw new Error('Invalid evaluation budget');
  const apiKey = randomUUID();
  let active = Promise.resolve();
  let remaining = budget;
  const counts = { connection: 0, review: 0, route: 0 };
  const server = createServer(async (request, response) => {
    const end = code => { response.writeHead(code); response.end(); };
    const { origin, authorization } = request.headers;
    if (request.url !== '/v1/chat/completions' || (origin !== undefined && origin !== 'null')) return end(403);
    response.setHeader('Access-Control-Allow-Origin', 'null');
    response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    response.setHeader('Access-Control-Allow-Private-Network', 'true');
    response.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
    if (request.method === 'OPTIONS') return end(204);
    if (request.method !== 'POST' || authorization !== 'Bearer ' + apiKey) return end(403);
    let messages, task;
    try {
      let body = '';
      request.setEncoding('utf8');
      for await (const chunk of request) {
        body += chunk;
        if (body.length > 16384) return end(413);
      }
      const data = JSON.parse(body);
      messages = data.messages;
      if (data.model !== model || !Array.isArray(messages) || messages.length !== 2 ||
          messages[0].role !== 'system' || messages[1].role !== 'user' ||
          messages.some(m => typeof m.content !== 'string')) return end(400);
      task = JSON.parse(messages[1].content).task;
      if (!tasks.includes(task)) return end(400);
    } catch { return end(400); }
    if (!remaining) return end(429);
    --remaining;
    ++counts[task];
    const ctrl = new AbortController();
    response.on('close', () => { if (!response.writableEnded) ctrl.abort(); });
    const run = active.then(() => engine.respond(messages, ctrl.signal));
    active = run.then(() => {}, () => {});
    try {
      const result = await run;
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify(result));
    } catch { if (!response.destroyed) end(500); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  return { port, apiKey, model, endpoint: 'http://127.0.0.1:' + port + '/v1/chat/completions',
    counts: async () => ({ counts: { ...counts } }),
    async close() {
      const closed = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await closed;
      await active;
    } };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { values: { engine, file, set, game } } = parseArgs({
    options: Object.fromEntries(['engine', 'file', 'set', 'game'].map(k => [k, { type: 'string' }])),
  });
  if (!engine || !file || !(game ? set === undefined : evaluationSets.includes(set)))
    throw new Error('Use --engine <npm prefix> --file <gguf> with --set ' + evaluationSets.join('|') + ' or --game <exported demo>');
  const budget = game ? 57 : 56;
  const local = await loadModel(engine, file);
  try {
    const adapter = await serve(local, budget);
    try {
      console.error(JSON.stringify(local.hardware));
      if (game) await checkAiGame(game, adapter);
      else {
        const result = await evaluate({ ...adapter, set, budget, runs: 2 });
        console.log(JSON.stringify(result, null, 2));
        if (result.skipped.length || result.rows.some(r => r.steps.some(s => s.outcome === 'network-error'))) process.exitCode = 1;
      }
    } finally { await adapter.close(); }
  } finally { await local.dispose(); }
}
