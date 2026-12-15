import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { shortStoryFiles, ROUTE_CASES, AUTHOR_EDITS } from './generate.mjs';
import { diagnoseScene } from '../author-tools/author-tools.mjs';
import { normalizeRunInput } from '../story-runner/contract.mjs';
import { runSnapshots } from '../story-runner/run-route.mjs';

const files = shortStoryFiles('short-story-production-route-test');
const scenes = await Promise.all([...files].filter(([path]) => path.startsWith('game/scene/'))
  .map(async ([path, text]) => ({ path, text, revision: createHash('sha256').update(text).digest('hex'), ...await diagnoseScene(text) })));

for (const expected of ROUTE_CASES) {
  test(`production runner follows both real choices ${expected.choices.join(',')} to ${expected.endingTitle} with explicit presentation omissions`, async () => {
    const report = await runSnapshots({ input: normalizeRunInput({ gameName: 'before-the-light', choices: [...expected.choices],
      maxSteps: 128, presentation: 'record-and-skip', seed: 0 }), scenes });
    assert.equal(report.status, 'completed-with-omissions');
    assert.equal(report.reason, 'end');
    assert.equal(report.summary.choicesUsed, 2);
    assert.equal(report.finalState.path, expected.endingPath);
    assert.equal(report.finalState.stackDepth, 0);
    assert.equal(report.dialogues.length, expected.dialogueCount);
    const texts = report.dialogues.map(item => item.text);
    assert.ok(texts.includes(expected.firstChoiceCheckpoint));
    const otherFirst = ROUTE_CASES.find(item => item.choices[0] !== expected.choices[0]);
    assert.ok(!texts.includes(otherFirst.firstChoiceCheckpoint));
    const editedEnding = AUTHOR_EDITS.find(item => item.path === expected.endingPath);
    assert.equal(texts.at(-1), editedEnding.before);
    assert.ok(!texts.some(text => text.includes(expected.endingTitle === '寄出的明天' ? '【留下的灯】' : '【寄出的明天】')));
    assert.equal(report.omissions.length, 6);
    assert.deepEqual([...new Set(report.omissions.map(item => item.command))].sort(), ['changeBg', 'changeFigure']);
    assert.ok(report.dialogues.every(item => item.path.startsWith('game/scene/') && item.line > 0));
    for (const snapshot of scenes) assert.equal(createHash('sha256').update(snapshot.text).digest('hex'), snapshot.revision);
  });
}
