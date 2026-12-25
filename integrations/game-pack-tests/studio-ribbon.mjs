import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

// A visible button can still be half outside the ribbon or under its scrollbar.
// Inspect the whole row without scrolling individual commands into view.
function commandLayout(first) {
  const row = first.closest('[role="group"]').parentElement;
  const area = row.parentElement;
  const start = area.getBoundingClientRect();
  const right = start.left + area.clientWidth;
  const bottom = start.top + area.clientHeight;
  const commands = Array.from(row.querySelectorAll('button'), item => {
    const r = item.getBoundingClientRect();
    const style = getComputedStyle(item);
    const ring = item.matches(':focus-visible')
      ? Math.max(0, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset)) : 0;
    const fits = r.left - ring >= start.left - 1 && r.top - ring >= start.top - 1 &&
      r.right + ring <= right + 1 && r.bottom + ring <= bottom + 1 &&
      r.width >= 24 && r.height >= 24 && item.scrollWidth <= item.clientWidth + 1;
    return { name: item.textContent.trim(), fits };
  });
  return {
    width: innerWidth, height: innerHeight,
    names: commands.map(c => c.name),
    clipped: commands.filter(c => !c.fits).map(c => c.name),
    icons: !!first.querySelector('svg')?.getBoundingClientRect().width,
    overflow: [area.scrollWidth - area.clientWidth, area.scrollHeight - area.clientHeight],
  };
}

// A longer translation needs the scrollable layout even for the command tab.
// Use a real locale change in the isolated profile, then return to Chinese.
async function checkWideCommands(editor, button, tab, snap) {
  await button(editor, '语言').first().click();
  await editor.getByRole('menuitem', { name: 'English', exact: true }).click();
  const add = tab('Add statement');
  await add.waitFor();
  if (await add.getAttribute('aria-selected') !== 'true') await add.click();
  const first = button(editor, 'General dialogue').first();
  await first.waitFor();
  for (const name of ['Save script', 'Add dialogue', 'New branch', 'New conversation', 'Versions & recovery…']) {
    await button(editor, name).waitFor();
  }
  const { names, overflow } = await first.evaluate(commandLayout);
  assert.equal(names.length, 33);
  assert.equal(names.at(-1), 'End game');
  assert(overflow[0] > 0 && overflow[1] === 0);
  assert(!names.some(name => /[\u4e00-\u9fff]/u.test(name)));
  await first.focus();
  for (const [key, order] of [['Tab', names.slice(1)], ['Shift+Tab', names.slice(0, -1).reverse()]]) {
    for (const name of order) {
      await editor.keyboard.press(key);
      const current = await first.evaluate(commandLayout);
      assert.equal(await editor.evaluate(() => document.activeElement?.textContent.trim()), name);
      assert(!current.clipped.includes(name), key + ' left the active command clipped: ' + name);
    }
    if (key === 'Tab') await snap(editor, 'commands-english');
  }
  await tab('Settings').click();
  await button(editor, 'Language').first().click();
  await editor.getByRole('menuitem', { name: '简体中文', exact: true }).click();
  await tab('添加语句').waitFor();
}

async function checkSystemColors(editor, arrow, snap) {
  try {
    for (const colorScheme of ['light', 'dark']) {
      await editor.emulateMedia({ colorScheme, forcedColors: 'active', reducedMotion: 'reduce' });
      const colors = await arrow.evaluate(b => ({
        active: matchMedia('(forced-colors: active)').matches,
        adjust: getComputedStyle(b).forcedColorAdjust,
        text: getComputedStyle(b).color,
        surface: getComputedStyle(b.parentElement).backgroundColor,
      }));
      assert(colors.active && colors.adjust === 'auto', JSON.stringify(colors));
      assert.notEqual(colors.text, colors.surface);
      await snap(editor, 'commands-contrast-' + colorScheme);
    }
  } finally {
    await editor.emulateMedia({ colorScheme: null, forcedColors: null, reducedMotion: null });
  }
}

export async function checkRibbon({ editor, scene, result, button, snap, until, resizeProduction }) {
  const saved = await fs.readFile(scene);
  const resize = (w, h) => resizeProduction(editor, w, h);
  const tab = name => editor.getByRole('tab', { name, exact: true });
  const first = button(editor, '普通对话');
  const left = button(editor, '向左滚动功能区');
  const right = button(editor, '向右滚动功能区');
  if (!await first.isVisible()) await tab('添加语句').click();
  await first.waitFor();
  await editor.evaluate(() => document.fonts.ready.then(() => true));
  const names = (await first.evaluate(commandLayout)).names;
  assert.equal(names.length, 33);
  assert.equal(names.at(-1), '结束游戏');
  result.ribbon = [];
  for (const [width, height] of [[1460, 900], [1366, 720], [1280, 720], [1244, 680],
    [1236, 680], [1200, 680], [1120, 680], [1060, 680], [1024, 680], [1000, 680]]) {
    await resize(width, height);
    const { names: actual, ...layout } = await first.evaluate(commandLayout);
    result.ribbon.push(layout);
    assert.deepEqual(actual, names);
    assert.deepEqual(layout.clipped, [], JSON.stringify(layout));
    assert.deepEqual(layout.overflow, [0, 0]);
    assert.equal(layout.icons, layout.width >= 1240);
    await right.waitFor({ state: 'detached' });
  }
  await first.focus();
  for (const name of names.slice(1)) {
    await editor.keyboard.press('Tab');
    assert.equal(await editor.evaluate(() => document.activeElement?.textContent.trim()), name);
    assert.deepEqual((await first.evaluate(commandLayout)).clipped, []);
  }
  await snap(editor, 'commands-compact');
  await editor.keyboard.press('Space');
  await editor.locator('[data-source-start-line="1"]').waitFor();
  await button(editor, '撤销').click();
  await editor.locator('[data-source-start-line="1"]').waitFor({ state: 'detached' });
  await until(() => button(editor, '保存脚本').isDisabled(), 'undo last ribbon command');

  for (const [name, image] of [['设置', 'settings'], ['配置', 'config']]) {
    await tab(name).click();
    await right.waitFor();
    const at = async edge => until(async () => await edge.getAttribute('aria-disabled') === 'true', 'reached edge: ' + name);
    await at(left);
    await right.press('Enter');
    await at(right);
    assert.equal(await left.getAttribute('aria-disabled'), 'false');
    await snap(editor, 'commands-' + image);
    if (name === '配置') await checkSystemColors(editor, left, snap);
    await left.click();
    await at(left);
  }
  await tab('设置').click();
  await checkWideCommands(editor, button, tab, snap);
  await tab('视图').click();
  await left.waitFor({ state: 'detached' });
  await tab('添加语句').click();
  await resize(1460, 900);
  await first.waitFor();
  assert.deepEqual((await first.evaluate(commandLayout)).clipped, []);
  assert.deepEqual(await fs.readFile(scene), saved);
}
