'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHandbook, resolveTopic } = require('./help/content.js');
const { buildHandbookSearch, searchExcerpt } = require('./help/search.js');
const { HELP_FILES } = require('./help-window.cjs');
const { version } = require('../package.json');
const hosts = ['studio', 'player', 'standalone'];

test('product prompts do not assume a particular demonstration story or its palette', t => {
  const editor = '../vendor/WebGAL_Terre/packages/origine2/src/';
  // Scan the application sources, including new panels and translated prompts.
  // A user's work, opt-in test cases and upstream sample projects are out of scope.
  const roots = [
    '.', '../player', editor, '../vendor/WebGAL_Terre/packages/terre2/src',
    '../vendor/WebGAL/packages/webgal/src', '../integrations/author-tools',
    '../integrations/player-shell', '../integrations/game-manifest', '../integrations/story-runner',
  ];
  const samples = [
    /雾线以北|末班船|阿棠|林舟|守灯人|挂灯|去信塔|去窗边看看|港口|渡口|钥匙在|旧港|南港|灯塔|上船|汽笛|雨停以后|写下你的第一幕|雾线|码头|船票|站台|钟楼|等雨停|渡口的最后一盏灯|上游演示初稿|北岸|-speaker=林;|回港|点亮信灯|大雾|最后一班船/,
    /第八次日出|环轨观测站|轨道观测站交班|值班机器人八号|长花园小学|两秒钟的海|交班前还有三分钟|检查望远镜、镜片|刚拍摄的照片、图像|交接单签好了|The Eighth Sunrise|Orbital Station/i,
  ];
  const sources = [];
  function collect(folder) {
    for (const entry of fs.readdirSync(path.join(__dirname, folder), { withFileTypes: true })) {
      if (/^(?:node_modules|dist|tests?|__tests__|fixtures)$/.test(entry.name)) continue;
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) collect(file);
      else if (entry.isFile() && /\.(?:[mc]?js|tsx?|s?css|json|html|po)$/.test(file)
        && !/\.(test|spec)\./.test(entry.name)) sources.push(file);
    }
  }
  for (const folder of roots) collect(folder);
  for (const file of sources) {
    const text = readSource(file).replace(/\\u([0-9a-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    for (const pattern of samples) {
      const match = pattern.exec(text);
      assert.equal(match?.[0], undefined, file + ' contains a sample-specific phrase: ' + match?.[0]);
    }
  }
  t.diagnostic('Checked ' + sources.length + ' source and localization files.');
  const ai = readSource(editor + 'pages/editor/GraphicalEditor/components/AiBranchEditor.tsx');
  // Only restore the author's own prior choices. New work starts with no
  // context, role or per-route intent. A stock clarification can remain generic.
  for (const key of ['scope', 'context']) assert.ok(ai.includes(key + ': model.config?.' + key + " ?? ''"));
  assert.match(ai, /intent: ''/);
  const blank = '../vendor/WebGAL_Terre/packages/terre2/assets/templates/MakeNovel_Blank/game/';
  assert.equal(readSource(blank + 'scene/start.txt').trim(), 'end;');
  const config = readSource(blank + 'config.txt');
  assert.match(config, /^Title_img:;$/m);
  assert.match(config, /^Title_bgm:none;$/m);
  assert.match(config, /^Game_key:;$/m);
  for (const file of ['../player/shelf.css', 'help/help.css', 'studio-theme.css',
    editor + 'config/themes/theme.css', editor + 'components/Studio/StudioGuide.module.scss']) {
    assert.doesNotMatch(readSource(file), /(?:horizon|lake|orbit|operator)\.svg|#215850|#ffdf9c|#6cded6|#d7fffa/i, file);
  }
  function readSource(file) { return fs.readFileSync(path.join(__dirname, file), 'utf8'); }
});

test('shared light and dark colors keep normal text, hovered primary actions and keyboard focus legible', () => {
  const read = file => fs.readFileSync(path.resolve(__dirname, file), 'utf8');
  const editor = '../vendor/WebGAL_Terre/packages/origine2/src/';
  const colors = file => [...read(file).matchAll(/:root[^{]*\{([^}]+)\}/g)].slice(0, 2).map(match =>
    Object.fromEntries([...match[1].matchAll(/--([\w-]+):\s*#([a-f\d]{3,6});/gi)].map(([, key, hex]) =>
      [key, hex.length === 3 ? [...hex].map(c => c+c).join('') : hex])));
  const luminance = hex => {
    assert.match(hex, /^[a-f\d]{6}$/i);
    return hex.match(/../g).reduce((total, channel, i) => {
      const value = parseInt(channel, 16) / 255;
      const linear = value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
      return total + [0.2126, 0.7152, 0.0722][i] * linear;
    }, 0);
  };
  const check = (one, two, min = 4.5) => {
    const [a, b] = [luminance(one), luminance(two)].sort((x, y) => x - y);
    const ratio = (b + .05) / (a + .05);
    assert.ok(ratio >= min, '#' + one + ' on #' + two + ' gives ' + ratio.toFixed(2));
  };
  // New works keep the stock light dialogue panel and white outline. Only the read-text fill changes.
  const textbox = read('../vendor/WebGAL_Terre/packages/terre2/assets/templates/MakeNovel_Blank/game/template/Stage/TextBox/textbox.scss');
  const fill = textbox.match(/\.readTextOuter\s*\{[^}]*color:\s*#([0-9a-f]{6});/i)?.[1];
  assert.match(textbox, /background-image:\s*none/);
  for (const backdrop of ['ffffff', 'f5f7fa', 'bdc6de']) check(fill, backdrop);
  const guide = read(editor + 'components/Studio/StudioGuide.module.scss');
  const studio = colors('studio-theme.css'), app = colors(editor + 'config/themes/theme.css');
  const player = colors('../player/shelf.css'), manual = colors('help/help.css');
  for (const i of [0, 1]) {
    const s = studio[i], e = app[i], p = player[i], h = manual[i];
    const palette = [s['text-main'], s.muted, s.accent, s.focus, s['line-strong'], s.paper, s.canvas, s['accent-soft']];
    assert.deepEqual([p.ink, p.muted, p.accent, p.focus, p.control, p.panel, p.canvas, p.selected], palette);
    assert.deepEqual([h.ink, h.muted, h.accent, h.focus, h.border, h.paper, h.window, h.selected], palette);
    assert.deepEqual([e.text, e['text-sub'], e.primary, e['mn-focus'], e['mn-rule'],
      e['bg-card'], e['bg-root'], e['bg-button-hover']], palette);
    assert.equal(s['accent-button'], p.button);
    assert.equal(s['accent-hover'], p.hover);
    for (const background of [s.paper, s.canvas, s['accent-soft']]) {
      for (const foreground of [s['text-main'], s.muted, s.accent]) check(foreground, background);
      check(s.focus, background, 3);
    }
    check(s['line-strong'], s.paper, 3);
    for (const state of ['success', 'warning', 'error']) check(s[state], s[state + '-soft']);
    for (const btn of [p.button, p.hover]) {
      check(studio[0]['on-accent'], btn);
      assert.ok(guide.includes('background: #' + btn + ';'));
    }
  }
  assert.ok(read(editor + 'main.tsx').includes("colorBrandBackgroundHover: '#" + player[1].hover + "'"));
});

test('the offline catalog matches the product version and every article is reachable exactly once per host', () => {
  for (const host of hosts) {
    const book = createHandbook(host);
    assert.equal(book.version, version);
    const ids = book.topics.map(item => item.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.deepEqual(book.groups.flatMap(item => item.ids), ids);
    for (const item of book.topics) {
      assert.match(item.id, /^[a-z][a-z-]{0,39}$/);
      assert.ok(item.entry && item.title && item.summary);
      assert.ok(item.steps.length && item.sections.length && item.related.length);
      for (const [heading, content] of [...item.steps, ...item.sections]) {
        assert.ok(heading && content);
      }
      for (const id of item.related) assert.ok(resolveTopic(book, id), host + '/' + id);
    }
    for (const id of ['getting-started', 'shortcuts', 'troubleshooting', 'version', 'saves', 'exit-save', 'play', 'ai']) {
      assert.ok(resolveTopic(book, id));
    }
    assert.equal(resolveTopic(book, 'tutorial').id, 'getting-started');
    assert.equal(resolveTopic(book, 'invalid-topic'), null);
    assert.equal(resolveTopic(book, '__proto__'), null);
  }
  assert.deepEqual(createHandbook('studio').groups.map(group => group.title),
    ['快速入门', '创作工具', '发布与交付', '游玩与存档', '故障排查']);
  assert.equal(createHandbook(undefined).host, 'studio');
});

test('reader help describes history and gallery, keeping author commands in Studio', () => {
  for (const host of ['studio', 'player', 'standalone']) {
    const book = createHandbook(host);
    const search = buildHandbookSearch(book);
    for (const term of ['鉴赏模式', '播放进度', '单曲循环', '停止试听', '隐藏控件']) assert.equal(search(term)[0]?.topic.id, 'gallery');
    for (const term of ['搜索历史记录', '回到此句', '加载更早记录']) assert.equal(search(term)[0]?.topic.id, 'play');
    assert.equal(search('续玩点未保存')[0]?.topic.id, 'saves');
    const topic = JSON.stringify(resolveTopic(book, 'gallery'));
    for (const term of ['unlockCg', 'unlockBgm', '影片目录', '鉴赏排序']) {
      assert.equal(topic.includes(term), host === 'studio');
      if (host === 'studio') assert.equal(search(term)[0]?.topic.id, 'gallery');
    }
  }
});

test('offline search covers titles, actual menu labels, aliases, error codes, shortcuts and body text', () => {
  const search = buildHandbookSearch(createHandbook('studio'));
  for (const [query, id] of [
    ['发给朋友', 'delivery'], ['打包', 'delivery'], ['导出', 'delivery'], ['存档没了', 'saves'],
    ['epErm', 'troubleshooting'], ['PARSER_UNAVAILABLE', 'troubleshooting'], ['F6', 'shortcuts'],
    ['Ｃｔｒｌ + Shift + Ｆ', 'shortcuts'], ['确认每种条件', 'delivery'],
    ['发布作品', 'delivery'], ['复制交付说明', 'delivery'], ['预览恢复', 'assets'],
    ['生成核对页', 'delivery'], ['核对文件', 'delivery'], ['SHA-256', 'delivery'],
    ['d3dcompiler_47.dll', 'delivery'], ['选择解压目录', 'delivery'],
    ['应用到作品', 'templates'], ['恢复上个模板', 'templates'], ['恢复模板', 'templates'],
    ['备份版本', 'templates'], ['模板历史', 'templates'], ['已读文本', 'templates'],
    ['复制模板', 'templates'], ['导入模板', 'templates'], ['导出模板', 'templates'], ['模板切换中断', 'templates'],
    ['模板草稿', 'template-edit'], ['模板源码', 'template-edit'], ['上传字体文件', 'template-edit'],
    ['配置模板', 'template-edit'], ['template.json', 'template-edit'],
    ['模板背景图', 'template-edit'], ['font-family', 'template-edit'], ['background-image', 'template-edit'],
    ['JSON 草稿', 'json-files'], ['JSON 格式无效', 'json-files'], ['animationTable.json', 'json-files'],
    ['flowchart.json', 'flowchart'], ['添加根节点', 'flowchart'], ['自动保存流程图', 'flowchart'],
    ['关键帧对象', 'json-files'], ['未保存的 JSON 文件', 'json-files'],
    ['保留副本并重新读取', 'json-files'], ['放大预览', 'templates'], ['调整预览高度', 'templates'],
    ['创建短对话', 'dialogue'], ['编辑短对话', 'dialogue'], ['停止循环 ID', 'stage'],
    ['版本与恢复…', 'recovery'], ['比较版本', 'recovery'], ['网页目录', 'delivery'], ['本机副本', 'saves'],
    ['批量整理', 'assets'], ['移动目录', 'assets'], ['引用差异','assets'],
    ['校准锚点', 'stage'], ['重播本段', 'stage'], ['动作编排', 'stage'], ['时间轴', 'stage'],
    ['在作品中查找剧本', 'search-replace'], ['作品恢复仓', 'recovery'], ['练习项目', 'getting-started'],
  ]) assert.equal(search(query)[0]?.topic.id, id, query);
  for (const query of ['', '   ', '.*[[]', '<script>invalid()</script>']) assert.deepEqual(search(query), []);
  assert.deepEqual(searchExcerpt('报错 EPERM 访问失败', 'eperm'), ['报错 ', 'EPERM', ' 访问失败']);
  assert.equal(searchExcerpt('一'.repeat(70) + '选择' + '二'.repeat(70), '选择')[1], '选择');
});

test('players only see the commands and capabilities of the selected host', () => {
  for (const host of ['player', 'standalone']) {
    const search = buildHandbookSearch(createHandbook(host));
    for (const query of ['整理收藏', '收藏已满', '试听语音', '批量移除']) assert.equal(search(query)[0]?.topic.id, 'play', host + query);
  }
  const player = createHandbook('player');
  const standalone = createHandbook('standalone');
  const offline = JSON.stringify(resolveTopic(player, 'ai'));
  assert.match(offline, /固定选项/);
  assert.match(offline, /打开读档菜单/);
  assert.doesNotMatch(offline, /使用此连接|测试连接|提交自由表达/);
  assert.match(JSON.stringify(resolveTopic(standalone, 'ai')), /使用此连接/);
  assert.doesNotMatch(JSON.stringify(standalone), /F10|返回书架|重新定位作品包/);
  assert.equal(resolveTopic(standalone, 'shelf'), null);
  assert.equal(resolveTopic(player, 'standalone'), null);
  assert.equal(buildHandbookSearch(player)('F10')[0].topic.id, 'shortcuts');
  for (const book of [player, standalone]) {
    assert.equal(resolveTopic(book, 'delivery'), null);
    assert.equal(resolveTopic(book, 'dialogue'), null);
    assert.equal(buildHandbookSearch(book)('短对话')[0].topic.id, 'ai');
    assert.equal(buildHandbookSearch(book)('本机副本')[0].topic.id, 'saves');
    for (const label of ['仅导出当前版本', '校验备份文件', '重置本版数据', '清除所有存档', '下载操作前备份', '保留副本并重置', '未清除数据']) {
      assert.equal(buildHandbookSearch(book)(label)[0].topic.id, 'saves');
    }
    assert.match(JSON.stringify(resolveTopic(book, 'saves')), /不含其他版本或本机副本/);
    assert.equal(buildHandbookSearch(book)('创作工具').length, 0);
    assert.equal(buildHandbookSearch(book)('存档没了')[0].topic.id, 'saves');
    for (const term of ['空档位', '覆盖存档', '本次未覆盖', '读取存档失败']) {
      assert.equal(buildHandbookSearch(book)(term)[0].topic.id, 'saves');
    }
    for (const term of ['定位当前场景', '搜索已解锁节点', '文本显示预览']) {
      assert.equal(buildHandbookSearch(book)(term)[0].topic.id, 'play');
    }
    assert.match(JSON.stringify(resolveTopic(book, 'saves')), /20 页，每页 10 个档位/);
    assert.match(JSON.stringify(resolveTopic(book, 'play')), /选项 → 键位/);
    assert.match(JSON.stringify(resolveTopic(book, 'exit-save')), /继续等待/);
    assert.match(JSON.stringify(resolveTopic(book, 'exit-save')), /重试保存/);
    assert.match(JSON.stringify(resolveTopic(book, 'saves')), /下载恢复前备份/);
  }
});

test('the file-based help page ships every referenced asset and requires no network, preload, inline code or dynamic HTML', () => {
  const read = file => {
    assert.ok(HELP_FILES.includes(file), file + ' must be included when distributing the manual');
    return fs.readFileSync(path.join(__dirname, 'help', file), 'utf8');
  };
  const html = read('index.html');
  assert.match(html, /default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'/);
  assert.doesNotMatch(html, /<(?:iframe|object|webview|style)\b|\bon\w+\s*=|<script(?![^>]*\bsrc=)/i);
  const files = [...html.matchAll(/\b(?:href|src)="([^"#]+)"/g)].map(match => match[1]);
  for (const name of files) {
    assert.match(name, /^[\w-]+\.(?:css|js)$/);
    const source = read(name);
    if (name.endsWith('.js')) {
      assert.doesNotMatch(source, /require\(|\b(?:fetch|eval|XMLHttpRequest|WebSocket|localStorage|sessionStorage)\b|\.innerHTML\b/);
    } else {
      for (const [, asset] of source.matchAll(/url\(([^)]+)\)/g)) {
        assert.match(asset, /^[\w-]+\.svg$/);
        assert.doesNotMatch(read(asset), /<script|\b(?:src|href)="(?!#)/i);
      }
    }
  }
});
