import assert from 'node:assert/strict';
import { opening, talk } from '../runtime-ai-demo/dialogue.mjs';

// Drive the packaged application exclusively through its own game controls.
// The title and final choice styles distinguish this book from the starter.
export async function testStory({ page, titleStart, panel, advanceUntil, sayVisible, checkMarker,
  snapshot, save, load, mark, events, until, restart }) {
  const read = async (...markers) => {
    for (const marker of markers) {
      await advanceUntil(() => sayVisible(marker));
      await checkMarker(marker);
    }
  };
  const shoot = async name => {
    await page().waitForTimeout(850);
    await snapshot('sunrise-' + name);
  };
  const titleOnRight = async () => {
    await titleStart().waitFor();
    await until(() => titleStart().evaluate(el => el.getBoundingClientRect().left > innerWidth * .53),
      'The transferred title template did not load.');
  };
  const choice = name => page().getByText(name, { exact: true }).first();
  const branch = async () => {
    const paper = choice('发去一张日出照片');
    await advanceUntil(() => paper.isVisible());
    await choice('把快门交给小组').waitFor();
    const style = await paper.evaluate(el => {
      const element = el.closest('[class*="Choose_item"]') ?? el;
      const rect = element.getBoundingClientRect();
      return { right: rect.x + rect.width / 2 > innerWidth * .55, color: getComputedStyle(element).color };
    });
    assert.equal(style.right, true, 'Check right-aligned story choices');
    assert.equal(style.color, 'rgb(215, 255, 250)');
  };
  await titleOnRight();
  await shoot('title');
  await titleStart().click();
  await checkMarker('地面时间清晨五点四十');
  await shoot('start');
  await read('机器人的磁靴', '还差一张', '只写了七张', '第八张是我答应', '他们的观测台', '还有三分钟，我们', opening);
  await advanceUntil(() => panel().isVisible());
  for (const name of [...talk.topics.map(topic => topic.title), talk.exitText]) {
    await panel().getByRole('button', { name }).click({ trial: true });
  }
  await shoot('topics');
  await panel().getByRole('button', { name: talk.topics[1].title }).click();
  await checkMarker(talk.topics[1].replies[0]);
  await shoot('photos');
  await advanceUntil(() => panel().isVisible());
  await panel().getByRole('button', { name: talk.exitText }).click();
  await checkMarker(talk.farewell);
  await read('早班报到', '八号答应给天文小组', '先别关话筒', '我们把三脚架', '窗外的星点', '指令要走两秒', '现在拍', '我有点想自己试试');
  await shoot('relay');
  await save(1, '我有点想');
  await branch();
  await shoot('choice');
  await choice('发去一张日出照片').click();
  await checkMarker('这一张我们来拍');
  await read('我把操场', '金色的弧光', '五点四十三分', '并排印出来', '几天后');
  await shoot('printed');
  await advanceUntil(async () => await sayVisible('同一分钟') && !await sayVisible('几天后'));
  await shoot('print-ending');
  await advanceUntil(() => titleStart().isVisible());
  mark('print-ending-and-return-to-title');

  await restart();
  await titleOnRight();
  await load(1, '我有点想', true);
  await branch();
  await choice('把快门交给小组').click();
  await checkMarker('我报时');
  await read('六、五、四', '按下去了', '一整张白光', '蓝色的是什么', '那是海', '每个星期三', '两秒钟的海');
  await shoot('remote-ending');
  await advanceUntil(() => titleStart().isVisible());
  assert.deepEqual((await events()).counts, { connection: 0, review: 0, route: 0 });
  mark('relay-save-restart-load-remote-ending-no-network');
}
