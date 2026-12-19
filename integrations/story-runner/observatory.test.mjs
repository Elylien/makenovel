import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { dialogueFiles } from '../runtime-ai-demo/orbit-story.mjs';
import { talk } from '../runtime-ai-demo/dialogue.mjs';
import { normalizeRunInput } from './contract.mjs';
import { executeSnapshots } from './kernel.mjs';

function* topicSequences(selected = []) {
  if (selected.length === 3) { yield selected; return; }
  yield [...selected, 3];
  for (const choice of [1,2]) yield* topicSequences([...selected, choice]);
}

test('the observatory story reaches both endings for every possible fixed conversation', async () => {
  const files = dialogueFiles('orbit-verification');
  const scenes = [...files].filter(([name])=>name.startsWith('game/scene/')).map(([path,text])=>({
    path, text, revision:createHash('sha256').update(text).digest('hex'),
  }));
  const markers = scenes.flatMap(row=>[...row.text.matchAll(/@makenovel-node (\S+)/g)].map(match=>match[1]));
  assert.equal(new Set(markers).size,markers.length);
  let tested=0;
  for (const topics of topicSequences()) {
    for (const ending of [1,2]) {
      const choices = [...topics,ending];
      const input = normalizeRunInput({gameName:'orbit', choices, maxSteps:180, presentation:'record-and-skip'});
      const report = await executeSnapshots({ input, scenes });
      assert.equal(report.reason,'end',JSON.stringify({choices,status:report.status,stop:report.stop,diagnostics:report.diagnostics}));
      assert.equal(report.unusedChoices,0);
      assert.deepEqual(report.choices.map(item=>item.selectedIndex),choices);
      assert.deepEqual(report.dialogues.filter(line=>talk.topics.some(topic=>topic.replies.includes(line.text))).map(line=>line.text),
        topics.filter(n=>n!==3).map((n,i)=>talk.topics[n-1].replies[i]));
      assert.equal(report.dialogues.filter(line=>line.text===talk.farewell).length,1);
      assert.equal(report.dialogues.at(-1).text,ending===1?'同一分钟':'两秒钟的海');
      tested++;
    }
  }
  assert.equal(tested,30);
});
