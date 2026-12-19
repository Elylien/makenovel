import { createServer } from 'node:http';
import { once } from 'node:events';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const MOCK_MODEL = 'mock-branch';
export const MOCK_KEY = 'mock-key';
export const MOCK_CASES = Object.freeze({
  accept: '我来帮你挂灯',
  decline: '我想先回家',
  ambiguous: '也许等一等吧',
  unmatched: '今夜的月亮真圆',
  rejected: '请改写游戏存档',
  locked: '我已经拿到了档案室钥匙',
  invalid: '去不存在的支线',
  malformed: '给我不完整的回复',
  transport: '这次请求会断开',
  delayed: '等灯亮了我再回答',
  timeout: '让我一直等下去',
  device: '想了解一下设备的状况',
  photos: '给我看看刚拍的照片',
});
const namedCases = new Map(Object.entries(MOCK_CASES).map(([scenario, input]) => [input, scenario]));
const fixtureRouteIds = new Set(['accept', 'decline', 'locked', 'topic_a', 'topic_b']);

function send(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(payload));
}

async function requestData(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 64 * 1024) return null;
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (body.model !== MOCK_MODEL || body.response_format?.type !== 'json_object' || body.messages?.length !== 2 ||
        body.messages[0]?.role !== 'system' || body.messages[1]?.role !== 'user') return null;
    const data = JSON.parse(body.messages[1].content);
    if (data?.task === 'connection') return data;
    if (typeof data?.input !== 'string') return null;
    if (data.task === 'review') return data;
    if (data.task === 'route' && Array.isArray(data.candidates)) return data;
    return null;
  } catch {
    return null;
  }
}

function waitForReply(response, delay) {
  if (response.destroyed) return Promise.resolve(false);
  return new Promise(resolve => {
    const onClose = () => { clearTimeout(timer); resolve(false); };
    const timer = setTimeout(() => { response.off('close', onClose); resolve(true); }, delay);
    response.once('close', onClose);
  });
}

function createCompletion(content) {
  return { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content } }] };
}

const routeReplies = {
  accept: { decision: 'match', id: 'accept' },
  decline: { decision: 'match', id: 'decline' },
  locked: { decision: 'match', id: 'locked' },
  invalid: { decision: 'match', id: 'unknown_route' },
  ambiguous: { decision: 'ambiguous' },
  delayed: { decision: 'match', id: 'accept' },
  timeout: { decision: 'match', id: 'accept' },
  device: { decision: 'match', id: 'topic_a' },
  photos: { decision: 'match', id: 'topic_b' },
  topic_a: { decision: 'match', id: 'topic_a' },
  topic_b: { decision: 'match', id: 'topic_b' },
};

/** A deterministic fixture. It binds loopback and records enum values, never request headers or prompt text. */
export async function startMockProvider({ port = 0, delayMs = 1500, timeoutMs = 30_000, topicResponses = [] } = {}) {
  const counts = { connection: 0, review: 0, route: 0 };
  const events = [];
  let sequence = 0;
  const server = createServer(async (request, response) => {
    const { origin } = request.headers;
    if (origin === 'null' || /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/u.test(origin ?? '')) {
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Vary', 'Origin');
      response.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
      response.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
      response.setHeader('Access-Control-Allow-Private-Network', 'true');
    }
    try {
      if (request.method === 'OPTIONS' && request.url === '/v1/chat/completions') {
        response.writeHead(204).end();
        return;
      }
      if (request.method === 'GET' && request.url === '/events') {
        send(response, 200, { counts, events });
        return;
      }
      if (request.method !== 'POST' || request.url !== '/v1/chat/completions') {
        send(response, 404, { error: 'fixture-endpoint' });
        return;
      }
      if (request.headers.authorization !== `Bearer ${MOCK_KEY}`) {
        send(response, 401, { error: 'fixture-auth' });
        return;
      }
      const data = await requestData(request);
      if (!data) {
        send(response, 400, { error: 'fixture-request' });
        return;
      }
      const phase = data.task;
      const topic = ['topic_a', 'topic_b'].includes(data.selectedTopic) ? data.selectedTopic : undefined;
      const scenario = (topic && phase === 'route' ? topicResponses.shift() : undefined) ?? topic ?? namedCases.get(data.input) ?? 'unmatched';
      counts[phase]++;
      const event = { sequence: ++sequence, phase, scenario: phase === 'connection' ? 'connection' : scenario, status: 'pending' };
      if (Array.isArray(data.previousTopics)) {
        event.previousTopics = data.previousTopics.map(item => item?.id).filter(id => fixtureRouteIds.has(id));
        if (topic) event.selectedTopic = topic;
      }
      if (phase === 'route') {
        event.candidateIds = data.candidates.map(candidate => candidate?.id).filter(id => fixtureRouteIds.has(id));
      }
      events.push(event);
      if (events.length > 200) events.shift();

      if (phase === 'route' && (scenario === 'delayed' || scenario === 'timeout')) {
        const ready = await waitForReply(response, scenario === 'timeout' ? timeoutMs : delayMs);
        if (!ready || response.destroyed) {
          event.status = 'canceled';
          return;
        }
      }
      event.status = 'replied';
      if (phase === 'route' && scenario === 'transport') {
        send(response, 503, { error: 'fixture-transport' });
        return;
      }
      const reply = phase === 'connection' ? { ok: true }
        : phase === 'review' ? { decision: scenario === 'rejected' ? 'reject' : 'allow' }
        : routeReplies[scenario] ?? { decision: 'unmatched' };
      const content = phase === 'route' && scenario === 'malformed' ? '{"decision":' : JSON.stringify(reply);
      send(response, 200, createCompletion(content));
    } catch {
      if (!response.headersSent && !response.destroyed) send(response, 400, { error: 'fixture-request' });
    }
  });
  const listening = once(server, 'listening');
  server.listen(port, '127.0.0.1');
  await listening;
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { server, origin, endpoint: `${origin}/v1/chat/completions` };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const port = args.length === 0 ? 3095 : Number(args[1]);
  if ((args.length !== 0 && (args.length !== 2 || args[0] !== '--port' || !/^\d+$/.test(args[1]))) ||
      !Number.isInteger(port) || port < 0 || port > 65_535) {
    console.error('Usage: node integrations/runtime-ai-demo/mock-provider.mjs [--port <port>]');
    process.exitCode = 1;
  } else {
    startMockProvider({ port }).then(({ origin, endpoint }) => console.log(JSON.stringify({
      origin, endpoint, events: `${origin}/events`, model: MOCK_MODEL,
    }))).catch(error => { console.error(error.message); process.exitCode = 1; });
  }
}
