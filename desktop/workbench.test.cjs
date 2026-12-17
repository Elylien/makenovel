const { test } = require('node:test');
const assert = require('node:assert/strict');
const { WorkbenchSession } = require('./workbench-session.cjs');
function fixture() {
  const calls = [];
  const proposal = { proposalHash: 'a'.repeat(64), text: 'original' };
  const session = new WorkbenchSession(async (action, value) => {
    calls.push({ action, value });
    if (action === 'propose') return structuredClone(proposal);
    if (action === 'review') return { proposalHash: value.proposalHash };
    if (action === 'validate') return { valid: true, proposalHash: value.proposalHash };
    if (action === 'commit') return { committed: true };
    return [];
  });
  return { session, calls, proposal };
}
test('a renderer cannot commit without a reviewed and validated proposal', async () => {
  const { session, calls } = fixture();
  await assert.rejects(session.perform('commit', { proposal: {} }), /校验/);
  await session.perform('propose', {});
  await assert.rejects(session.perform('commit', {}), /校验/);
  assert.equal(calls.filter(x => x.action === 'commit').length, 0);
});
test('commit uses main-process proposal and consumes validation once', async () => {
  const { session, calls } = fixture();
  await session.perform('propose', {}); await session.perform('validate');
  await session.perform('commit', { proposal: { text: 'malicious replacement' }, hash: 'bad' });
  assert.equal(calls.at(-1).value.proposal.text, 'original');
  assert.equal(calls.at(-1).value.hash, 'a'.repeat(64));
  await assert.rejects(session.perform('commit'), /校验/);
});
test('new proposal invalidates prior validation even if preparation fails', async () => {
  const { session } = fixture();
  await session.perform('propose', {}); await session.perform('validate');
  session.run = async () => { throw new Error('bad proposal'); };
  await assert.rejects(session.perform('propose', {}), /bad/);
  assert.equal(session.proposal, null); assert.equal(session.validatedHash, null);
});
test('failed validation cannot retain an earlier valid digest', async () => {
  const { session } = fixture();
  await session.perform('propose', {}); await session.perform('validate');
  session.run = async () => { throw new Error('REVISION_CONFLICT'); };
  await assert.rejects(session.perform('validate'), /REVISION_CONFLICT/);
  assert.equal(session.validatedHash, null);
});
test('import keeps a private snapshot and serializes pending operations', async () => {
  const { session, proposal } = fixture();
  await session.perform('import', proposal); proposal.text = 'mutated';
  assert.equal(session.proposal.text, 'original');
  let finish; session.run = () => new Promise(resolve => { finish = resolve; });
  const pending = session.perform('source', {});
  await assert.rejects(session.perform('projects'), /正在进行/);
  finish({}); await pending; assert.equal(session.busy, false);
});

test('discard cancels a pending preparation before it can retain or review a proposal', async () => {
  const { session, proposal } = fixture();
  await session.perform('propose', {}); await session.perform('validate');
  let finish; const calls = [];
  session.run = (action) => { calls.push(action); return new Promise(resolve => { finish = resolve; }); };
  const pending = session.perform('propose', {});
  assert.deepEqual(await session.perform('discard'), { discarded: true });
  assert.equal(session.proposal, null); assert.equal(session.validatedHash, null);
  finish(proposal);
  await assert.rejects(pending, { code: 'WORKBENCH_DISCARDED' });
  assert.deepEqual(calls, ['propose']); assert.equal(session.proposal, null);
});

test('discard during review of an imported proposal cannot resurrect old context', async () => {
  const { session, proposal } = fixture();
  let finish; session.run = () => new Promise(resolve => { finish = resolve; });
  const pending = session.perform('import', proposal);
  await session.perform('discard'); finish({ proposalHash: proposal.proposalHash });
  await assert.rejects(pending, { code: 'WORKBENCH_DISCARDED' });
  assert.equal(session.proposal, null); assert.equal(session.busy, false);
});

test('discard during validation invalidates late valid response and future commit', async () => {
  const { session, proposal } = fixture();
  await session.perform('propose', {});
  let finish; session.run = () => new Promise(resolve => { finish = resolve; });
  const pending = session.perform('validate');
  await session.perform('discard'); finish({ valid: true, proposalHash: proposal.proposalHash });
  await assert.rejects(pending, { code: 'WORKBENCH_DISCARDED' });
  await assert.rejects(session.perform('commit'), /校验/);
  assert.equal(session.proposal, null); assert.equal(session.validatedHash, null);
});

test('readonly catalog and inspection forward their target, without creating a proposal', async () => {
  const { session, calls } = fixture();
  for (const action of ['scenes', 'inspect', 'search-story', 'asset-references']) {
    await session.perform(action, { gameName: '中文作品' });
    assert.deepEqual(calls.at(-1), { action, value: { gameName: '中文作品' } });
    assert.equal(session.proposal, null);
  }
  let finish; session.run = () => new Promise(resolve => { finish = resolve; });
  const pending = session.perform('inspect', { gameName: 'old' });
  await session.perform('discard'); finish({ gameName: 'old' });
  await assert.rejects(pending, { code: 'WORKBENCH_DISCARDED' });
});

test('an active commit cannot be misrepresented as a cancelled operation', async () => {
  const { session } = fixture();
  await session.perform('propose', {}); await session.perform('validate');
  let finish; session.run = () => new Promise(resolve => { finish = resolve; });
  const pending = session.perform('commit');
  await assert.rejects(session.perform('discard'), { code: 'WORKBENCH_COMMITTING' });
  finish({ committed: true });
  assert.deepEqual(await pending, { committed: true });
  assert.equal(session.committing, false); assert.equal(session.proposal, null);
});

test('a validation response for another digest never enables commit', async () => {
  const { session } = fixture();
  await session.perform('propose', {});
  session.run = async () => ({ valid: true, proposalHash: 'b'.repeat(64) });
  await assert.rejects(session.perform('validate'), /不属于当前提案/);
  assert.equal(session.validatedHash, null);
});

test('running a story cannot create or change a reviewed proposal', async () => {
  const { session, calls } = fixture();
  await session.perform('propose', {}); await session.perform('validate');
  const proposal = session.proposal;
  const validated = session.validatedHash;
  const input = { gameName: '短篇', choices: [1, 2], maxSteps: 64, presentation: 'stop' };
  await session.perform('run-story', input);
  assert.deepEqual(calls.at(-1), { action: 'run-story', value: input });
  assert.equal(session.proposal, proposal);
  assert.equal(session.validatedHash, validated);
  assert.equal(calls.some(call => call.action === 'commit'), false);
});

test('navigation discards a late story execution report from the previous context', async () => {
  const { session } = fixture();
  let finish;
  session.run = () => new Promise(resolve => { finish = resolve; });
  const pending = session.perform('run-story', { gameName: 'old' });
  await session.perform('discard');
  finish({ gameName: 'old', status: 'completed' });
  await assert.rejects(pending, { code: 'WORKBENCH_DISCARDED' });
  assert.equal(session.proposal, null);
  assert.equal(session.busy, false);
});

test('asset commits send only the reviewed bytes and target, preserve the proposal and consume the plan', async () => {
  const { session, proposal } = fixture();
  await session.perform('import', proposal); await session.perform('validate');
  const hash = 'd'.repeat(64);
  let committed;
  session.run = async (action, input) => {
    if (action === 'asset-preview') return { canCommit: true, planHash: hash };
    committed = input; return { committed: true };
  };
  const original = { gameName: '甲作品', path: 'game/background/车站.png', operation: 'replace',
    expectedWorkspaceId: 'b'.repeat(64), contentBase64: 'aGVsbG8=' };
  await session.perform('asset-preview', original);
  await assert.rejects(session.perform('asset-commit', { planHash: 'e'.repeat(64) }), /重新预览/);
  await session.perform('asset-commit', { planHash: hash, path: 'another.png', contentBase64: 'changed' });
  assert.deepEqual(committed, { ...original, expectedPlanHash: hash });
  assert.equal(session.validatedHash, proposal.proposalHash);
  await assert.rejects(session.perform('asset-commit', { planHash: hash }), /重新预览/);
});

test('a reviewed batch is immutable after preview and cleared on commit or navigation', async () => {
  const { session } = fixture();
  const selected = {path:'game/figure/a.png',destination:'game/figure/b.png'};
  const mappings = [{...selected}];
  let committed;
  session.run = async (action,input) => {
    if (action === 'asset-preview') return { canCommit:true, planHash:'hash', mappings:input.mappings, kind:'batch', destination:selected.destination };
    committed = input;
    return { committed:true };
  };
  await session.perform('asset-preview',{operation:'move-batch',path:selected.path,mappings});
  mappings[0].destination='new.png';
  await session.perform('asset-commit',{planHash:'hash',mappings:[]});
  assert.deepEqual(committed.mappings,[selected]);
  assert.equal(session.assetReport,null);
  await session.perform('asset-preview',{operation:'move-batch',path:selected.path,mappings});
  await session.perform('discard');
  assert.equal(session.assetReport,null);
});

test('closing or blocking an asset preview prevents its commit while keeping the scene proposal', async () => {
  const { session, proposal } = fixture();
  await session.perform('import', proposal);
  let canCommit = true;
  session.run = async () => ({ canCommit, planHash: 'h' });
  await session.perform('asset-preview', { operation: 'delete' });
  await session.perform('asset-cancel');
  await assert.rejects(session.perform('asset-commit', { planHash: 'h' }), /重新预览/);
  canCommit = false;
  await session.perform('asset-preview', { operation: 'delete' });
  await assert.rejects(session.perform('asset-commit', { planHash: 'h' }), /重新预览/);
  assert.deepEqual(session.proposal, proposal);
});
