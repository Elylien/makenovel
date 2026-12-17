import { pathToFileURL } from 'node:url';
import path from 'node:path';
const tools = await import(pathToFileURL(path.join(process.argv[2], 'author-tools.mjs')).href);
try {
  const parts = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 24 * 1024 * 1024) throw new Error('请求超过 24 MiB。');
    parts.push(chunk);
  }
  const { action, origin, value } = JSON.parse(Buffer.concat(parts).toString('utf8'));
  const client = tools.createClient({ origin, ...(['asset-references','asset-catalog'].includes(action) ? { timeoutMs: 60000 } : {}) });
  let result;
  if (action === 'projects') result = await tools.listProjects(client);
  else if (action === 'scenes') result = await tools.listScenes(client, value);
  else if (action === 'inspect') result = await tools.inspectStory(client, value);
  else if (action === 'search-story') result = await tools.searchStory(client, value);
  else if (action === 'replace-preview') result = await tools.previewDialogueReplace(client, value);
  else if (action === 'replace-prepare') result = await tools.prepareDialogueReplace(client, value);
  else if (action === 'replace-write') result = await tools.writeDialogueScene(client, value);
  else if (action === 'asset-references') result = await tools.listAssetReferences(client, value);
  else if (action === 'asset-catalog') result = await tools.listAssetCatalog(client, value);
  else if (action === 'asset-preview') result = await tools.previewAssetChange(client, value);
  else if (action === 'asset-commit') result = await tools.commitAssetChange(client, value);
  else if (action === 'run-story') result = await tools.runStory(client, value);
  else if (action === 'source') result = await tools.readScene(client, value);
  else if (action === 'propose') result = await tools.createProposal(client, value);
  else if (action === 'review') result = await tools.reviewProposal(value);
  else if (action === 'validate') result = await tools.validateProposal(client, value);
  else if (action === 'commit') result = await tools.commitProposal(client, value.proposal, { expectedProposalHash: value.hash });
  else throw new Error('未知创作工具操作。');
  process.stdout.write(JSON.stringify({ ok: true, result }));
} catch (error) {
  process.stdout.write(JSON.stringify({ ok: false, error: { code: error.code || 'WORKBENCH_ERROR', message: error.message, details: error.details } }));
  process.exitCode = 1;
}
