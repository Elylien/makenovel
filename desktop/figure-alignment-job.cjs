'use strict';
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { workerData, parentPort } = require('node:worker_threads');
const { createRequire } = require('node:module');
const { createFigureService } = require('./figure-alignment.cjs');
const { createPlanStore } = require('./figure-plans.cjs');

async function run({ projectDir, backendRoot, authorToolsRoot, origin, gameName, action, value }) {
  const tools = await import(pathToFileURL(path.join(authorToolsRoot, 'author-tools.mjs')).href);
  const client = tools.createClient({origin, timeoutMs: 60000});
  const requireBackend = createRequire(path.join(backendRoot, 'package.json'));
  const { PNG } = requireBackend('pngjs');
  // Use Terre's own cross-process project lock for plans referenced by asset deletion.
  const { TextFileTransactions } = requireBackend('./dist/src/Modules/webgal-fs/text-file-transaction.js');
  const service = createFigureService({projectDir, PNG,
    readCatalog: () => tools.listAssetCatalog(client,{ gameName, category: 'figure' })});
  const plans = createPlanStore(projectDir, items => service.validateSelection(items),
    new TextFileTransactions(() => path.dirname(projectDir)));
  switch (action) {
    case 'stagePlans': return plans.forImage(value);
    case 'stageMarks': return plans.marks(value, service.mark);
    case 'list': {
      const [assets, saved] = await Promise.all([service.list(),plans.list()]);
      return {gameName, assets, plans: saved};
    }
    case 'inspect': return service.inspect(value);
    case 'generate': return service.generate(value);
    case 'savePlan': return plans.save(value);
    case 'loadPlan': return plans.load(value);
    default: throw new Error('未知的立绘校准操作。');
  }
}
run(workerData).then(result => parentPort.postMessage({result}), error => parentPort.postMessage({error: error.message}));
