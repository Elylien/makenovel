import assert from 'node:assert/strict';
import { MOCK_CASES, MOCK_KEY } from '../runtime-ai-demo/mock-provider.mjs';
import { opening, talk } from '../runtime-ai-demo/dialogue.mjs';

// Inspect this disposable game's actual IndexedDB, including the saved history.
// Nothing is loaded into the game via script and no request payload is logged.
async function inspectSlot(page, index, secrets) {
  return page.evaluate(async ({ index, secrets }) => {
    const read = request => new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const db = await read(indexedDB.open('localforage'));
    try {
      const store = () => db.transaction('keyvaluepairs').objectStore('keyvaluepairs');
      const key = (await read(store().getAllKeys())).find(name => String(name).endsWith('-saves' + index));
      if (key === undefined) return null;
      const data = await read(store().get(key));
      const json = JSON.stringify(data);
      const stage = data.nowStageState;
      return { text:stage.showText, progress:stage.dialogueProgress, vars:stage.GameVar,
        history:data.backlog.map(item => item.currentStageState.dialogueProgress).filter(Boolean),
        privateData:secrets.some(secret => json.includes(secret)),
        expression:['inspector.svg','prints.svg'].find(name => JSON.stringify(stage).includes(name)) };
    } finally { db.close(); }
  }, { index, secrets });
}

export async function testDialogue({ offline, page, titleStart, panel, advanceUntil, sayVisible, checkMarker, snapshot,
  save, load, mark, events, input, status, submit, enterSettings, caseStatus, ensureCanceled, until, topicResponses, restart }) {
  const button = name => panel().getByRole('button', { name, exact:true });
  const topic = index => button(talk.topics[index].title);
  const leave = () => button(talk.exitText).click();
  const reply = (topic,round) => talk.topics[topic].replies[round-1];
  const audit = async index => inspectSlot(page(), index, [MOCK_KEY, MOCK_CASES.photos, MOCK_CASES.device, MOCK_CASES.rejected]);
  const counts = async () => (await events()).counts;
  const noRequests = async () => assert.deepEqual(await counts(), { connection:0, review:0, route:0 });
  const round = async n => {
    await advanceUntil(() => panel().isVisible());
    await panel().getByRole('heading', { name:`选择话题 · 第 ${n} / 3 轮` }).waitFor();
    assert(await button(talk.exitText).isEnabled());
    if (offline) {
      assert.equal(await panel().getByRole('textbox').count(), 0);
      assert.doesNotMatch(await panel().innerText(), /API|连接设置|提交自由表达/);
    }
  };
  async function checkpoint(index, text, mode, topics, expression) {
    await checkMarker(text);
    await page().waitForTimeout(600);
    await save(index, text.slice(0,6));
    const saved = await audit(index);
    assert.ok(saved);
    assert.equal(saved.privateData, false);
    assert.equal(saved.text, text);
    if (topics) {
      assert.equal(saved.progress.mode,mode);
      assert.deepEqual(saved.progress.topics,topics);
      assert.equal(saved.expression,expression);
      assert(saved.history.some(item => item.mode === mode && item.topics.join() === topics.join()));
    } else assert.equal(saved.progress, undefined);
    return saved;
  }

  await page().waitForTimeout(850);
  await snapshot('observatory-title');
  await titleStart().click();
  const first = await checkpoint(1, opening);
  await snapshot('opening');
  await round(1);
  await snapshot('fixed-dialogue');
  await topic(0).click();
  const fixed = await checkpoint(2, reply(0,1), 'fixed', ['topic_a'], 'inspector.svg');
  await snapshot('authored-motion-left');
  assert.deepEqual(fixed.vars,first.vars);
  if (offline) {
    await restart();
    await load(2,reply(0,1).slice(0,6), true);
  }
  await round(2);
  await topic(1).click();
  await checkMarker(reply(1,2));
  await page().waitForTimeout(630);
  await snapshot('authored-motion-right');
  await round(3);
  await topic(0).click();
  await checkMarker(reply(0,3));
  await advanceUntil(() => sayVisible(talk.farewell.slice(0,4)));
  const finished = await checkpoint(3,talk.farewell);
  assert.deepEqual(finished.vars,first.vars);
  await noRequests();
  mark('fixed-both-actions-and-limit-no-network');
  await load(1, opening.slice(0,6));
  await round(1);
  await leave();
  await checkMarker(talk.farewell);
  await noRequests();
  mark('immediate-farewell');
  if (offline) { mark('offline-only-reopened-reply'); return; }

  // Enter midway through a saved, fixed conversation. A rejected or edited
  // utterance cannot alter the accepted history or the player's route.
  await load(2,reply(0,1).slice(0,6));
  await round(2);
  await button('自由表达…').click();
  await enterSettings();
  await input().fill('字'.repeat(241));
  await submit().click();
  await until(async () => /240/.test(await status().innerText()), 'length guard');
  assert.equal((await counts()).review,0);
  await caseStatus('rejected', /未通过/, { review:1, route:0 });
  await caseStatus('invalid', /不符合分支协议/);
  await caseStatus('device', /请确认话题/);
  await input().fill(MOCK_CASES.photos);
  assert.equal(await button('进入「检查设备」').count(),0);
  await submit().click();
  const confirm = button('进入「查看照片」');
  await confirm.waitFor();
  const suggested = await counts();
  await snapshot('confirm-topic');
  await confirm.click();
  const dynamic = await checkpoint(4,reply(1,2),'dynamic',['topic_a','topic_b'],'prints.svg');
  assert.deepEqual(dynamic.vars,first.vars);
  assert.deepEqual(await counts(),suggested);
  assert.deepEqual((await events()).events.at(-1).previousTopics,['topic_a']);
  mark('only-confirmed-match-committed');
  await restart();
  await load(4,reply(1,2).slice(0,6),true);
  await round(3);
  assert.deepEqual(await counts(),suggested);
  assert(await topic(0).isDisabled());
  await panel().getByText('AI 连接设置',{exact:true}).click();
  assert.equal(await panel().getByLabel('API 密钥').inputValue(),'');
  await panel().getByText('AI 连接设置',{exact:true}).click();
  await enterSettings();
  await snapshot('dynamic-turn');
  mark('dynamic-restart-without-secret-or-resend');

  // A service cannot substitute the other recommended option. Retry uses
  // exactly one authored intent and the same two previously committed IDs.
  topicResponses.push('topic_b');
  await topic(0).click();
  await until(async () => /不符合分支协议/.test(await status().innerText()),'wrong topic was not rejected');
  assert(await topic(0).isEnabled());
  const old = await counts();
  await topic(0).click();
  await checkpoint(5,reply(0,3),'dynamic',['topic_a','topic_b','topic_a'],'inspector.svg');
  const sent = (await events()).events.slice(-2);
  assert.deepEqual(sent.map(row=>row.phase),['review','route']);
  assert.equal((await counts()).route,old.route+1);
  assert.equal((await counts()).review,old.review+1);
  for (const event of sent) {
    assert.deepEqual(event.previousTopics,['topic_a','topic_b']);
    assert.equal(event.selectedTopic,'topic_a');
  }
  assert.deepEqual(sent[1].candidateIds,['topic_a']);
  mark('dynamic-recommendation-checked-and-accepted-once');

  await load(4,reply(1,2).slice(0,6));
  await round(3);
  const delayed = async () => {
    topicResponses.push('delayed');
    await topic(1).click();
    await until(async () => (await events()).events.at(-1)?.status === 'pending','held topic');
    assert(await topic(1).isDisabled());
    assert(await button(talk.exitText).isEnabled());
    return (await events()).events.at(-1).sequence;
  };
  const cancelled = await delayed();
  await button('取消请求').click();
  await ensureCanceled(cancelled);
  assert(await topic(1).isEnabled());
  const beforeExit = await delayed();
  const pending = await counts();
  await leave();
  await checkMarker(talk.farewell);
  await ensureCanceled(beforeExit);
  assert.deepEqual(await counts(),pending);
  assert.deepEqual(await audit(4),dynamic);
  mark('cancel-retry-and-exit-in-flight');
}
