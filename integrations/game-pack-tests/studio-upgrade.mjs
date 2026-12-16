/** A synthetic author library for the optional Studio-to-Studio compatibility test. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { REPO_ROOT } from '../game-manifest/manifest.mjs';

export async function createUpgradeBook(author) {
  const title = '旧版作品';
  const game = path.join(author, 'games', title, 'game');
  // Deliberately include a term that must not appear in the product's defaults.
  // It belongs to this author. Neither a migration nor a UI cleanup may erase it.
  const prompts = ['自定的匹配范围', '守灯人只出现在这部旧作。', '作者原有的澄清提示？', '自定甲路线', '自定乙路线'];
  await fs.mkdir(path.join(author, 'games'));
  await fs.mkdir(path.dirname(game));
  await fs.mkdir(game);
  for (const dir of ['scene', 'background', 'bgm', 'figure', 'vocal', 'se', 'video', 'animation', 'template']) {
    await fs.mkdir(path.join(game, dir));
  }
  await fs.copyFile(path.join(REPO_ROOT, 'desktop/tests/fixtures/display-p3.png'), path.join(game, 'background/自绘.png'));
  await fs.writeFile(path.join(game, 'config.txt'), [
    'Game_name:' + title + ';', 'Game_key:independent-previous-studio;', 'Title_img:自绘.png;',
    'Title_bgm:none;', 'Default_Language:zh_CN;', 'Enable_Continue:true;', 'Enable_flowchart:false;', '',
  ].join('\r\n'));
  await fs.writeFile(path.join(game, 'userStyleSheet.css'), ':root { --custom-fixture-accent: #a84b77; }\n');
  await fs.writeFile(path.join(game, 'template/template.json'), '{"name":"自制样式"}\n');
  const lines = [
    'choose:甲选项:one|乙选项:two;', 'label:one;', 'say:旧工程对白甲 -speaker=角色甲;', 'end;',
    'label:two;', 'say:旧工程对白乙 -speaker=角色乙;', 'end;',
  ];
  const scene = path.join(game, 'scene/start.txt');
  await fs.writeFile(scene, lines.map(line => line + '; @makenovel-node node-' + randomUUID()).join('\r\n') + '\r\n');
  return { title, game, scene, prompts };
}

export async function exerciseUpgradeForm(book, fixture, { previous, snap, until }) {
  const action = name => book.getByRole('button', { name, exact: true });
  const edit = action(previous ? '添加自由表达' : '编辑自由表达');
  const shortcut = action('打开 start.txt');
  const item = book.getByText('start.txt', { exact: true }).first();
  if (previous) {
    const scenes = book.getByText('场景', { exact: true }).first();
    await edit.or(item).or(scenes).first().waitFor();
    if (!await edit.isVisible() && !await item.isVisible()) await scenes.click();
    if (!await edit.isVisible()) await item.dblclick();
  } else {
    await edit.or(shortcut).first().waitFor();
    if (!await edit.isVisible()) await shortcut.click();
  }
  const graphical = book.getByText('图形编辑器', { exact: true }).first();
  if (!await edit.isVisible() && await graphical.isVisible()) await graphical.click();
  await edit.click();
  const dialog = book.locator('[data-makenovel-ai-branch-editor]');
  const fields = dialog.locator('textarea');
  await fields.first().waitFor();
  assert.equal(await fields.count(), 5);
  if (previous) {
    for (const [index, value] of fixture.prompts.entries()) await fields.nth(index).fill(value);
    await action('应用到草稿').click();
    await action('保存脚本').click();
    await until(async () => (await fs.readFile(fixture.scene, 'utf8')).includes(fixture.prompts[1]), 'legacy save');
    await until(() => action('保存脚本').isDisabled(), 'legacy editor saved');
    const text = await fs.readFile(fixture.scene, 'utf8');
    for (const value of fixture.prompts) assert(text.includes(value));
  } else {
    const read = () => fields.evaluateAll(list => list.map(el => el.value));
    assert.deepEqual(await read(), fixture.prompts);
    const hints = await fields.evaluateAll(list => list.map(el => el.placeholder));
    assert.doesNotMatch(hints.join(' '), /守灯|挂灯|渡船|甲选项|乙选项|自定/);
    await snap(book, 'existing-prompts');
    await fields.first().fill('未确认的修改');
    const cancel = dialog.getByRole('button', { name: '取消', exact: true });
    await cancel.click();
    await edit.click();
    await fields.first().waitFor();
    assert.deepEqual(await read(), fixture.prompts);
    await cancel.click();
  }
}
