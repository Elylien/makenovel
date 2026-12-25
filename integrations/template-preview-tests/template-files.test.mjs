import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const { api, extractCss, updateScssFile, readConfig, updateConfig, sourceRow, TemplateFiles, listRecoveryDrafts, relativeTemplatePath,
  templateBackground, templateImageLabel, templateImagePath, uploadedFont, parseFontList, fontListValue } =
  createRequire(import.meta.url)(path.join(process.env.TEMPLATE_PREVIEW_TEST_BUNDLE, 'change.cjs'));
const { scss2cssinjsParser: parsePlaybackStyle } =
  createRequire(import.meta.url)(path.join(process.env.TEMPLATE_PREVIEW_TEST_BUNDLE, 'styleParser.cjs'));

const sample = [
  '\uFEFF/* 作者署名 */', '.Box {', '  background-image: url("data:image/png;base64,abc");',
  '  color: red;', '  /* 其他内容 */', '  &:hover {', '    color: pink;', '  }', '}',
  '.Unrelated { color: black; }', '',
].join('\r\n');

test('playback preserves data URLs, strings, nested rules and top-level keyframes', () => {
  const body = [
    'background: url("data:image/gif;base64,abc");',
    '/* } ; .Hidden { */ content: "semi; \\" } {";',
    'background-image: url(https://assets.invalid/file;1.svg#icon);',
    '&:hover { @media (width > 800px) { color: red; } }',
  ].join('\r\n');
  const animation = '@keyframes fade { from { opacity: 0 } to { opacity: 1 } }';
  const source = `\uFEFF/* @license { */\n.A, .B { ${body} }\n${animation}\n// } \n.尾部 { color: blue; }`;
  assert.deepEqual(parsePlaybackStyle(source), {
    classNameStyles: { A: body, B: body, 尾部: 'color: blue;' }, others: animation,
  });
  assert.match(parsePlaybackStyle(sample).classNameStyles.Box, /data:image\/png;base64,abc/);
  assert.match(parsePlaybackStyle('.A{color:red}.A{display:none}').classNameStyles.A, /color:red;\s*display:none/);
});

test('incomplete preview text retains complete components and stops at unfinished syntax', () => {
  for (const tail of ['.B { content: "}', '/*} .B { }', '.B { url(', '.B {' + '{'.repeat(100000)]) {
    assert.deepEqual(parsePlaybackStyle('.A { color: red; }' + tail).classNameStyles, { A: 'color: red;' });
  }
});

test('a graphical edit changes only its selected declaration and preserves the rest of the source', () => {
  const fields = extractCss(sample, 'Box');
  fields.commonProps.find(x => x.propName === 'color').propValue = 'blue';
  assert.equal(updateScssFile(sample, 'Box', fields), sample.replace('color: red', 'color: blue'));
  fields.propsWithState[0].props[0].propValue = 'purple';
  assert.equal(updateScssFile(sample, 'Box', fields), sample.replace('color: red', 'color: blue').replace('pink', 'purple'));
  const special = '.Box { color: red !important; /* 备注 */ --raw: "a:b;c"; }';
  const data = extractCss(special, 'Box');
  data.commonProps[0].propValue = 'black';
  assert.equal(updateScssFile(special, 'Box', data), special.replace('red', 'black'));
  data.commonProps.shift();
  assert.equal(updateScssFile(special, 'Box', data), '.Box { /* 备注 */ --raw: "a:b;c"; }');
});

test('all bundled style classes round-trip and individual value edits preserve unrelated bytes', async () => {
  const base = fileURLToPath(new URL('../../vendor/WebGAL_Terre/packages/terre2/assets/templates/WebGAL_Default_Template/', import.meta.url));
  const files = (await readdir(base, { recursive: true })).filter(k => k.endsWith('.scss'));
  let classes = 0, edits = 0;
  for (const file of files) {
    const original = await readFile(path.join(base, file), 'utf8');
    for (const [, cls] of original.matchAll(/^\.([\w-]+)\s*\{/gm)) {
      const style = extractCss(original, cls);
      assert.equal(updateScssFile(original, cls, style), original);
      classes++;
      for (const group of [style.commonProps, ...style.propsWithState.map(s => s.props)]) for (const field of group) {
        const before = field.propValue;
        field.propValue = 'var(--check-42)';
        const modified = updateScssFile(original, cls, style);
        assert.ok(modified.includes('var(--check-42)'));
        assert.ok(parsePlaybackStyle(modified).classNameStyles[cls]?.includes('var(--check-42)'), cls + ':' + field.propName);
        assert.equal(modified.replace('var(--check-42)', before), original, cls + ':' + field.propName);
        field.propValue = before;
        edits++;
      }
    }
  }
  assert.ok(classes >= 31 && edits >= 212, { classes, edits });
});

test('an empty sheet, new declaration and nested state allow further property edits', () => {
  for (const source of [sample, '', '.Box {}', '.Box { color:orange }']) {
    const before = extractCss(source, 'Box');
    before.commonProps.push({ propName: 'outline', propValue: '2px solid blue' });
    before.propsWithState.push({ state: 'active', props: [{ propName: 'transform', propValue: 'scale(.9)' }] });
    const next = updateScssFile(source, 'Box', before);
    assert.deepEqual(extractCss(next, 'Box'), before);
  }
});

test('ambiguous selectors, fallback declarations and invalid multi-value input stay in the source editor', () => {
  for (const source of ['.Box{} .Box{}', '.Box { color:red;color:blue }', '// comment\n.Box {}',
    '.Box { &:hover{} &:hover{} }', '.Box, .Other {}', '.Box { $tone: red }', '.Box {']) {
    assert.throws(() => extractCss(source, 'Box'), source);
  }
  for (const value of ['blue; padding: 0', 'blue !important', 'blue} .Other {color: red', '']) {
    const fields = extractCss(sample, 'Box');
    fields.commonProps[1].propValue = value;
    assert.throws(() => updateScssFile(sample, 'Box', fields), value);
  }
});

test('template form preserves unedited metadata, handles duplicate fields and can remove the final font', () => {
  const source = '\uFEFF{\r\n  "credit": "甲", "id": 98765432109876543210987,\r\n  "name":"原名"\r\n}\r\n';
  assert.equal(updateConfig(source, '新名', []), source.replace('原名', '新名'));
  const font = { 'font-family': '字体', type: 'woff', url: 'assets/字体.woff', credit: '保留' };
  const created = updateConfig(source, '新名', [font]);
  assert.deepEqual(readConfig(created).fonts, [font]);
  assert.deepEqual(readConfig(updateConfig(created, '新名', [])).fonts, []);
  for (const input of ['{"name":"A","name":"B"}', '{"name":"A","fonts":{}}', '{', 'null']) {
    assert.equal(readConfig(input), null);
    assert.throws(() => updateConfig(input, 'new', []));
  }
});

test('editing a font preserves raw attribution, numeric IDs and escaped paths across row removal and addition', () => {
  const fields = '"url": "assets\\/fonts\\/old.ttf", "type":"truetype", "id": 999999999999999999997, "credit": {"by":"作者"}';
  const source = `\uFEFF{\r\n "name": "初版", "fonts":[{"font-family":"A",${fields}},{"font-family":"B",${fields}}]\r\n}`;
  const rows = readConfig(source).fonts.map((font, index) => ({ ...font, [sourceRow]: index }));
  for (const gap of ['', ' ', '\r\n  ']) {
    const variant = source.replace('}]\r\n}', '}' + gap + ']\r\n}');
    const reduced = updateConfig(variant, '初版', [rows[0]]);
    assert.equal(reduced, variant.replace(',{"font-family":"B",' + fields + '}', ''));
  }
  const edited = { ...rows[1], 'font-family': 'B2' };
  assert.equal(updateConfig(source, '初版', [rows[0], edited]), source.replace('"B"', '"B2"'));
  const added = { 'font-family': 'C', ...uploadedFont('新字体.OTF') };
  const changed = updateConfig(source, '修订', [edited, added]);
  assert.ok(changed.includes(`{"font-family":"B2",${fields}}`));
  assert.deepEqual(readConfig(changed).fonts.map(row => row['font-family']), ['B2', 'C']);
  assert.equal(readConfig(changed).fonts[1].type, 'opentype');
  assert.throws(() => updateConfig(source, '初版', rows.reverse()));
  assert.equal(readConfig(source.replace('"B"', '"B","url":"duplicate.ttf"')), null);
});

test('template image names and font registrations use the right path convention for each file format', () => {
  const path = "子目录/图(1) #2 %20;'&.svg";
  const image = templateBackground(path);
  assert.match(image, /^url\("game\/template\/assets\/[^#'();]+%23.*%2520.*\.svg"\)$/);
  assert.equal(decodeURIComponent(templateImagePath(image)), path);
  assert.equal(templateImageLabel(image), path);
  assert.equal(templateImageLabel('url("data:image/png;base64,abc")'), '内嵌图像');
  assert.equal(templateImagePath('url("./other.png")'), undefined);
  for (const [ext, type] of Object.entries({ ttf: 'truetype', otf: 'opentype', woff: 'woff', woff2: 'woff2', eot: 'embedded-opentype', svg: 'svg' })) {
    const name = '字体 #1 %20.' + ext.toUpperCase();
    assert.deepEqual(uploadedFont(name), { type, url: 'assets/' + name });
  }
  assert.throws(() => uploadedFont('regular.ttf.bak'));
});

test('font lists preserve quoted names and delegate complex CSS to raw input', () => {
  const list = ['字 体', 'Foo,Bar', "John's", 'Quoted "value"', 'a\\b', 'sans-serif'];
  assert.deepEqual(parseFontList(fontListValue(list)), list);
  assert.deepEqual(parseFontList("Arial, 'Fira Sans', serif"), ['Arial', 'Fira Sans', 'serif']);
  for (const input of ['var(--font, serif)', '"unfinished', 'A,', 'Name, , Other', 'a'.repeat(100000) + '(']) {
    assert.equal(parseFontList(input), null);
  }
});

class Store extends Map {
  get length() { return this.size; }
  getItem(key) { return this.get(key) ?? null; }
  setItem(key, value) { this.set(key, value); }
  removeItem(key) { this.delete(key); }
  key(i) { return [...this.keys()][i]; }
}

const directory = '模板 #1 %20';
const style = 'Stage/TextBox/textbox.scss';
const hash = n => String(n).padStart(64, '0');
const initial = { exists: true, text: sample, scope: hash(50), path: style, revision: hash(1) };
function workspace(t) {
  const storage = globalThis.window;
  globalThis.window = { localStorage: new Store(), sessionStorage: new Store() };
  t.after(() => { globalThis.window = storage; });
  const h = { disk: { ...initial }, writes: [], saved: [], before: null, reply: null };
  t.mock.method(api, 'manageTemplateControllerDocument', async body => {
    assert.equal(body.templateDir, directory);
    assert.equal(body.path, style);
    if (body.mode === 'save') {
      h.writes.push(body);
      await h.before?.(body);
      if (h.disk.revision !== body.expectedRevision) {
        throw { response: { data: { message: '已变化', code: 'REVISION_CONFLICT' } } };
      }
      h.disk = { ...h.disk, text: body.text, revision: hash(h.writes.length + 1) };
    }
    return { data: h.reply ? h.reply(body) : { ...h.disk } };
  });
  h.reopen = () => {
    h.files = new TemplateFiles(directory, name => h.saved.push(name));
    h.file = h.files.get(style);
    h.doc = h.file.document;
    return h.file.open();
  };
  return h;
}

test('both modes share one document, coalesce typing, serialize late edits and never reset the current input', async t => {
  const h = workspace(t);
  await h.reopen();
  assert.equal(h.files.get('templates/' + directory + '/' + style), h.file);
  assert.equal(relativeTemplatePath(directory, 'templates/' + directory + '2/style.scss'), 'templates/' + directory + '2/style.scss');
  let finish;
  const gate = new Promise(resolve => { finish = resolve; });
  h.before = () => gate;
  h.file.edit('a', true);
  h.file.edit('ab', true);
  const save = h.file.flush();
  h.file.edit('abc', true);
  assert.equal(h.doc.getSnapshot().text, 'abc');
  assert.equal(h.writes.length, 1);
  finish();
  assert.ok(await save);
  assert.equal(h.disk.text, 'abc');
  assert.deepEqual(h.writes.map(body => [body.text, body.expectedRevision]), [['ab', hash(1)], ['abc', hash(2)]]);
  assert.deepEqual(h.saved, [style, style]);
  assert.equal(h.files.pending().length, 0);
  assert.equal(window.localStorage.size, 0);
  h.file.history('undo');
  await h.files.flush();
  assert.equal(h.disk.text, 'ab');
  h.file.history('redo');
  await h.files.flush();
  assert.equal(h.disk.text, 'abc');
});

test('IME input waits for composition to end, and reverting while a write is pending saves the correct bytes', async t => {
  const h = workspace(t);
  await h.reopen();
  h.file.setComposing(true);
  h.file.edit('拼', true);
  assert.equal(await h.files.flush(), h.file);
  assert.equal(h.writes.length, 0);
  h.file.edit('拼音', true);
  h.file.setComposing(false);
  const saving = h.file.flush();
  h.file.edit(sample);
  await saving;
  assert.equal(h.disk.text, sample);
  assert.deepEqual(h.writes.map(item => item.text), ['拼音', sample]);
});

test('external changes block application; comparison rechecks both versions and archives the chosen alternative', async t => {
  const h = workspace(t);
  await h.reopen();
  h.file.edit('local');
  h.disk = { ...h.disk, text: 'external', revision: hash(33) };
  assert.equal(await h.files.flush(), h.file);
  assert.equal(h.doc.getSnapshot().status, 'conflict');
  assert.deepEqual(h.saved, []);
  const review = await h.doc.compareDisk();
  h.disk = { ...h.disk, text: 'later', revision: hash(34) };
  assert.equal(await h.doc.resolveComparison(review, 'draft'), false);
  assert.equal(h.disk.text, 'later');
  assert.equal(h.doc.getSnapshot().text, 'local');
  assert.equal(await h.doc.resolveComparison(await h.doc.compareDisk(), 'draft'), true);
  assert.equal(await h.files.flush(), h.file, 'review is not permission to save a draft');
  assert.equal(h.disk.text, 'later');
  assert.equal(listRecoveryDrafts(h.doc)[0].text, 'later');
  assert.equal(await h.file.flush(true), true);
  assert.equal(h.writes.at(-1).expectedRevision, hash(34));
  assert.equal(h.disk.text, 'local');
});

test('a recovered session or earlier window never writes to disk without an edit or explicit save', async t => {
  const h = workspace(t);
  await h.reopen();
  h.file.edit('earlier');
  h.before = () => { throw new Error('denied'); };
  assert.equal(await h.file.flush(), false);
  assert.equal(h.doc.getSnapshot().status, 'error');
  h.before = null;
  await h.reopen();
  assert.equal(h.doc.getSnapshot().text, 'earlier');
  assert.equal(await h.files.flush(), h.file);
  window.sessionStorage = new Store();
  await h.reopen();
  assert.equal(h.doc.getSnapshot().text, sample);
  const [copy] = listRecoveryDrafts(h.doc);
  assert.equal(copy.text, 'earlier');
  assert.equal(h.doc.recoverDraft(copy), true);
  assert.equal(await h.files.flush(), h.file);
  assert.equal(h.disk.text, sample);
  assert.equal(h.writes.length, 1);
  assert.ok(await h.file.flush(true));
  assert.equal(h.disk.text, 'earlier');
  assert.deepEqual(h.saved, [style]);
});

test('incorrect acknowledgements and a replaced template folder cannot claim a successful save', async t => {
  const h = workspace(t);
  await h.reopen();
  h.file.edit('mine');
  h.reply = () => ({ ...h.disk, text: 'someone else' });
  assert.equal(await h.file.flush(true), false);
  assert.equal(h.doc.getSnapshot().text, 'mine');
  assert.equal(h.doc.getSnapshot().status, 'error');
  assert.deepEqual(h.saved, []);
  h.reply = () => ({ ...h.disk, scope: hash(99) });
  assert.equal(await h.doc.compareDisk(), null);
  assert.match(h.doc.getSnapshot().message, /目录已替换/);
  assert.equal(h.doc.getSnapshot().text, 'mine');
});
