import { normalizeRunInput, STORY_RUN_LIMITS } from '../story-runner/contract.mjs';
import { runSnapshots } from '../story-runner/run-route.mjs';
import { STORY_INSPECTION_LIMITS } from './story-inspection.mjs';

/** Freeze saved snapshots in memory, execute, then refuse any detected source/catalog change. */
export function createStoryExecutor({ request, checkedSnapshot, target, listScenes, loadNative, AuthorToolError }) {
  return async function runStory(client, value) {
    let input;
    try { input = normalizeRunInput(value); }
    catch (error) { throw new AuthorToolError(error.code, error.message, error.details); }
    target({ gameName: input.gameName, path: input.entryPath });
    const controller = new AbortController();
    const fail = (code, message, details = {}) => { throw new AuthorToolError(code, message, details); };
    const check = () => { if (controller.signal.aborted) throw controller.signal.reason; };
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const error = new AuthorToolError('RUN_TIMEOUT', 'Route request exceeded 30 seconds; no author or player data was changed.');
        controller.abort(error); reject(error);
      }, STORY_RUN_LIMITS.timeoutMs);
    });
    async function batches(items, worker) {
      const result = [];
      for (let index = 0; index < items.length; index += STORY_INSPECTION_LIMITS.concurrency) {
        check(); result.push(...await Promise.all(items.slice(index, index + STORY_INSPECTION_LIMITS.concurrency).map(worker)));
      }
      return result;
    }
    const work = async () => {
      const catalog = await listScenes(client, { gameName: input.gameName }, { signal: controller.signal }); check();
      const native = await loadNative(); check();
      let workspaceId = null, bytes = 0, lines = 0;
      const scenes = await batches(catalog.scenes, async file => {
        const snapshot = checkedSnapshot(await request(client, 'textSnapshot', { gameName: input.gameName, path: file.path }, { signal: controller.signal }));
        if (workspaceId === null) workspaceId = snapshot.workspaceId;
        if (snapshot.workspaceId !== workspaceId) fail('WORKSPACE_CHANGED', 'Workspace changed while collecting route snapshots.');
        bytes += Buffer.byteLength(snapshot.text, 'utf8'); lines += snapshot.text.split('\n').length;
        if (bytes > STORY_INSPECTION_LIMITS.maxTotalSourceBytes || lines > STORY_INSPECTION_LIMITS.maxSourceLines) fail('RUN_SOURCE_LIMIT', 'Saved source exceeds 16 MiB or 100000 lines.');
        return { ...file, ...snapshot, analysis: native.analyzeScene(snapshot.text), nodes: native.inspectSceneIdentity(snapshot.text, native.parseNative(snapshot.text)).nodes };
      });
      const result = await runSnapshots({ input, scenes }, { signal: controller.signal }); check();
      const afterCatalog = await listScenes(client, { gameName: input.gameName }, { signal: controller.signal }); check();
      if (JSON.stringify(afterCatalog.scenes) !== JSON.stringify(catalog.scenes)) fail('SCENE_CATALOG_CHANGED', 'Scene catalog changed during route execution; rerun from the same initial input.');
      await batches(scenes, async scene => {
        const current = checkedSnapshot(await request(client, 'textSnapshot', { gameName: input.gameName, path: scene.path }, { signal: controller.signal }));
        if (current.workspaceId !== workspaceId) fail('WORKSPACE_CHANGED', 'Workspace changed during route execution.');
        if (current.revision !== scene.revision) fail('SCENE_CHANGED', 'Saved source changed during route execution; no mixed-version result is returned.', { path: scene.path });
      });
      return { ...result, gameName: input.gameName, workspaceId, consistency: 'rechecked-snapshots-and-catalog-not-atomic' };
    };
    try { return await Promise.race([work(), deadline]); }
    catch (error) { if (error instanceof AuthorToolError) throw error; throw new AuthorToolError(error.code || 'RUN_FAILED', error.message, error.details); }
    finally { clearTimeout(timer); controller.abort(new AuthorToolError('RUN_FINISHED', 'Route request finished.')); }
  };
}
