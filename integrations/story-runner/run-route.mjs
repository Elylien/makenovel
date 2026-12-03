import { Worker } from 'node:worker_threads';
import { StoryRunError, STORY_RUN_LIMITS, normalizeRunInput } from './contract.mjs';

/** One disposable worker per run. No continuation state, filesystem scenes or player profiles. */
export async function runSnapshots({ input, scenes }, { signal } = {}) {
  input = normalizeRunInput(input);
  if (!Array.isArray(scenes) || scenes.length > 512 || scenes.some(scene => !scene || typeof scene.path !== 'string' || typeof scene.text !== 'string')
    || scenes.reduce((sum, scene) => sum + Buffer.byteLength(scene.text, 'utf8'), 0) > 16 * 1024 * 1024)
    throw new StoryRunError('INVALID_RUN_SNAPSHOTS', 'Supply at most 512 checked text snapshots within 16 MiB.');
  if (signal?.aborted) throw signal.reason;
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.mjs', import.meta.url), { workerData: { input, scenes },
      resourceLimits: { maxOldGenerationSizeMb: 128, stackSizeMb: 4 } });
    let finished = false;
    const finish = (error, result) => {
      if (finished) return; finished = true; clearTimeout(timer); signal?.removeEventListener('abort', aborted);
      void worker.terminate(); if (error) reject(error); else resolve(result);
    };
    const aborted = () => finish(signal.reason || new StoryRunError('RUN_CANCELLED', 'Route request cancelled.'));
    const timer = setTimeout(() => finish(new StoryRunError('RUN_TIMEOUT', 'Route worker exceeded 30 seconds; no author or player data was changed.')), STORY_RUN_LIMITS.timeoutMs);
    signal?.addEventListener('abort', aborted, { once: true });
    worker.once('error', error => finish(new StoryRunError('RUN_WORKER_ERROR', error.message)));
    worker.once('exit', code => { if (!finished) finish(new StoryRunError('RUN_WORKER_EXIT', `Route worker exited without a result (${code}).`)); });
    worker.once('message', message => {
      if (!message?.ok) finish(new StoryRunError(message?.error?.code || 'RUN_WORKER_ERROR', message?.error?.message || 'Invalid route worker response.', message?.error?.details));
      else finish(null, message.result);
    });
  });
}
