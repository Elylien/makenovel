/** Real Player profiles. Exercise all three author-defined spoiler policies. */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { sealGame } from '../game-manifest/manifest.mjs';
import { writePack } from '../game-manifest/pack-writer.mjs';
import { checkPlayerMenus } from './reader-menus.mjs';

const chapter = '从目录同名场景返回后，仍然需要完整保留的超长节点名称 · 中文及 Latin 123';
const future = '未读节点的标题';
const side = '未读的另一条支线';
const node = (id, label, sceneName, isRoot = false) =>
  ({ id, position: { x: 0, y: 0 }, data: { label, sceneName, isRoot } });

async function packFor(folder, policy) {
  const root = folder('routes-' + policy);
  const story = path.join(root, 'game');
  const pack = folder('路线-' + policy + '.mnpkg');
  const chapterDir = path.join(story, 'scene/section');
  await fs.mkdir(chapterDir, { recursive: true });
  await fs.writeFile(path.join(story, 'config.txt'), [
    'Game_name:路线检查;', 'Game_key:routes-' + policy + ';', 'Default_Language:zh_CN;',
    'Enable_flowchart:true;', 'Flowchart_Locked_Node_Visibility:' + policy + ';', '',
  ].join('\n'));
  await fs.mkdir(path.join(story, 'background'));
  await fs.copyFile(new URL('../../desktop/lesson-assets/背景.png', import.meta.url), path.join(story, 'background/背景.png'));
  await fs.writeFile(path.join(story, 'scene/start.txt'), 'changeBg:背景.png -next;\n旁白:起始段落。;\nchangeScene:section/start.txt;\n');
  await fs.writeFile(path.join(chapterDir, 'start.txt'), '旁白:目录中的场景。;\n旁白:场景的结尾。;\nend;\n');
  await fs.writeFile(path.join(story, 'scene/future.txt'), '旁白:未读段落。;\nend;\n');
  const children = Array.from({ length: 15 }, (_, i) => i === 11
    ? node('chapter', chapter, 'section/start.txt') : node('future-' + i, future + ' ' + i, 'future.txt'));
  const flowcharts = [
    { id: 'main', name: '主线', type: 'main', nodes: [node('root', '起始节点', 'start.txt', true), ...children],
      edges: children.map(n => ({ id: 'to-' + n.id, source: 'root', target: n.id })) },
    { id: 'route', name: '已读支线', type: 'character', nodes: [node('a', '支线入口', 'section/start.txt', true)], edges: [] },
    { id: 'unseen', name: side, type: 'character', nodes: [node('b', future, 'future.txt', true)], edges: [] },
  ];
  await fs.writeFile(path.join(story, 'flowchart.json'), JSON.stringify({ flowcharts }));
  await sealGame(root, { init: true, backupRoot: folder('snapshots-' + policy) });
  await writePack({ gameRoot: root, output: pack });
  return pack;
}

function assertVisibleInside(container, item) {
  return Promise.all([container.boundingBox(), item.boundingBox()]).then(([area, entry]) => {
    assert(area && entry);
    for (const [axis, length] of [['x', 'width'], ['y', 'height']]) {
      assert(entry[axis] >= area[axis] - 1 && entry[axis] + entry[length] <= area[axis] + area[length] + 1,
        JSON.stringify({ area, entry }));
    }
  });
}

export async function checkPlayerCharts({ openPack, folder, snap, step, button, stageText, advance, until, result }) {
  result.visibility = [];
  for (const policy of ['all', 'none']) {
    const pack = await packFor(folder, policy);
    const page = await openPack(pack);
    await page.locator('.html-body__title-enter').click({ timeout: 25000 });
    await page.getByText(/^(开始游戏|Start Game)$/i).first().locator('..').click();
    const first = stageText(page, '起始段落。');
    const second = stageText(page, '目录中的场景。');
    const chart = page.getByRole('region', { name: '流程图', exact: true });
    const map = chart.getByRole('region', { name: '节点图', exact: true });
    const open = async () => {
      await page.getByText('流程图', { exact: true }).first().locator('..').click();
      await chart.waitFor();
    };
    const keys = () => map.locator('svg g[role=button]');
    const locked = () => map.locator('svg g[role=img]');
    const list = number => chart.getByRole('button', { name: new RegExp('^已解锁\\s*' + number + '$') });
    const search = chart.getByRole('searchbox', { name: '搜索已解锁节点' });
    await first.waitFor();
    await open();
    await list(1).waitFor();
    await button(map, '起始节点').waitFor();
    assert.equal(await keys().count(), 1);
    assert.equal(await locked().count(), policy === 'all' ? 15 : 0);
    assert.doesNotMatch(await chart.innerHTML(), /未读的另一条支线|已读支线/);
    if (policy === 'none') {
      assert(!((await chart.innerHTML()).includes(chapter)));
      assert(!((await chart.innerHTML()).includes(future)));
    } else {
      assert((await chart.innerHTML()).includes(chapter));
      assert((await chart.innerHTML()).includes(future));
      assert.equal(await locked().first().getAttribute('tabindex'), null);
    }
    await list(1).click();
    await search.fill(future);
    await chart.getByText('无匹配节点', { exact: true }).waitFor();
    assert(!((await chart.innerHTML()).includes(chapter)));
    await search.clear();
    await button(page, '返回').click();
    await chart.waitFor({ state: 'hidden' });
    await advance(page, second);
    await open();
    await list(2).waitFor();
    const active = button(map, chapter);
    await active.waitFor();
    await until(async () => await active.getAttribute('aria-current') === 'location', 'nested active scene');
    assert.equal(await button(map, '起始节点').getAttribute('aria-current'), null);
    assert.equal(await keys().count(), 2);
    assert.equal(await locked().count(), policy === 'all' ? 14 : 0);
    assert(!((await chart.innerHTML()).includes(side)));
    await assertVisibleInside(map, active);
    await button(chart, '已读支线').click();
    await button(map, '支线入口').waitFor();
    await chart.getByRole('button', { name: /^主线/ }).click();
    await active.waitFor();
    await button(chart, '定位当前场景').click();
    await assertVisibleInside(map, active);
    await snap(page, 'chart-policy-' + policy);

    if (policy === 'all') {
      const percent = button(chart, '重置缩放');
      await button(chart, '放大').click();
      assert.equal(await percent.innerText(), '125%');
      await button(chart, '缩小').click();
      assert.equal(await percent.innerText(), '100%');
      const before = await map.evaluate(el => ({ scroll: el.scrollLeft, width: el.scrollWidth, view: el.clientWidth }));
      assert(before.scroll > 0 && before.width > before.view);
      const box = await active.boundingBox();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 110, y + 4, { steps: 10 });
      await page.mouse.up();
      await until(async () => (await map.evaluate(el => el.scrollLeft)) < before.scroll - 40, 'pan without jumping');
      await button(chart, '定位当前场景').click();
      await until(async () => Math.abs((await map.evaluate(el => el.scrollLeft)) - before.scroll) < 2, 'center on current node');
      await percent.click();
      await active.focus();
      await active.press('Enter');
      await chart.waitFor({ state: 'hidden' });
      await second.waitFor();
      await open();
    }
    await list(2).click();
    await search.fill('Latin 123');
    const row = chart.getByRole('button', { name: /超长节点名称/ });
    await row.waitFor();
    await assertVisibleInside(chart, row);
    assert.equal(await row.getAttribute('aria-current'), 'location');
    await snap(page, 'chart-list-' + policy);
    await search.fill('起始节点');
    await chart.getByRole('button', { name: /^起始节点/ }).click();
    await chart.waitFor({ state: 'hidden' });
    await first.waitFor();
    await open();
    await list(2).waitFor();
    assert.equal(await button(map, '起始节点').getAttribute('aria-current'), 'location');
    assert(!((await chart.innerHTML()).includes(side)));
    result.visibility.push({ policy, visible: await keys().count(), locked: await locked().count() });
    step('Player ' + policy + ': located a nested scene, respected hidden routes and locked names, searched long labels and returned to the root.');
    if (policy === 'all') {
      await checkPlayerMenus({ page, snap, step, button, until, result, stageText, reopen: () => openPack(pack) });
    }
  }
}
