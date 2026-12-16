import { parentPort, workerData } from 'node:worker_threads';
import { executeSnapshots } from './kernel.mjs';
import { STORY_RUN_LIMITS } from './contract.mjs';

try {
  const result = await executeSnapshots(workerData);
  if (Buffer.byteLength(JSON.stringify(result)) > STORY_RUN_LIMITS.maxReportBytes) {
    // Preserve the existing report budget for routes saved before checkpoints.
    // A checked case treats unavailable observations as unresolved, never equal.
    delete result.checkpointTrace;
    if (Buffer.byteLength(JSON.stringify(result)) > STORY_RUN_LIMITS.maxReportBytes)
      throw Object.assign(new Error('Route report exceeds 4 MiB; lower maxSteps or shorten dialogue.'), { code: 'RUN_REPORT_TOO_LARGE' });
  }
  parentPort.postMessage({ ok: true, result });
} catch (error) {
  parentPort.postMessage({ ok: false, error: { code: error.code || 'RUN_WORKER_ERROR', message: String(error.message || error), details: error.details || {} } });
}
