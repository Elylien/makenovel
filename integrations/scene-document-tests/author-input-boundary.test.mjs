import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const bundle = process.env.AUTHOR_INPUT_TEST_BUNDLE;
if (!bundle) throw new Error('Run run-author-input-tests.mjs first');
const load = name => import(pathToFileURL(path.join(bundle, `${name}.mjs`)));
const [{ default: Sidebar }, { ChooseTargetDialog }, { GameConfigEditor }, { default: Assets }, { default: FileElement },
  { default: ResourceDisplay, ResourceType }, { default: ChooseFile }] =
  await Promise.all(['sidebar', 'choose', 'config', 'assets', 'file', 'preview', 'assetPicker'].map(load));

class Hooks {
  slots = []; cursor = 0;
  state(initial) {
    const index = this.cursor++;
    if (!(index in this.slots)) this.slots[index] = typeof initial === 'function' ? initial() : initial;
    return [this.slots[index], value => { this.slots[index] = typeof value === 'function' ? value(this.slots[index]) : value; }];
  }
  ref(initial) { return this.state({ current: initial })[0]; }
  render(component, props) { this.cursor = 0; globalThis.__authorInputHooks = this; return component(props); }
}
function nodes(tree, predicate) {
  if (Array.isArray(tree)) return tree.flatMap(item => nodes(item, predicate));
  if (!tree || typeof tree !== 'object') return [];
  return [...(predicate(tree) ? [tree] : []), ...nodes(tree.props?.children, predicate)];
}
const first = (tree, predicate) => {
  const node = nodes(tree, predicate)[0];
  assert.ok(node, 'Expected production control to render');
  return node;
};
const type = name => node => node.type === name;
const input = (tree, placeholder) => first(tree, node => node.type === 'Input' && node.props.placeholder === placeholder);
const noop = () => {};

test('Studio creates a blank project once, keeps failed drafts, and requires an explicit template choice', async t => {
  globalThis.__authorDesktop = { studio: noop };
  t.after(() => { delete globalThis.__authorDesktop; });
  const hooks = new Hooks(), created = [];
  let finish;
  const props = {
    gameList: [{ name: '其他作品', dir: 'Existing' }], currentSetGame: null, setCurrentGame: noop,
    library: { serial: 0, offer: 'closed', setOffer: noop },
    createGame: data => new Promise((resolve, reject) => { created.push(data); finish = { resolve, reject }; }),
  };
  const render = () => hooks.render(Sidebar, props);
  const title = () => input(render(), '作品名称').props;
  const dir = () => input(render(), '目录名称').props;
  const create = () => first(render(), n => n.type === 'Button' && n.props.appearance === 'primary' && n.props.children === '创建').props;
  const popover = () => first(render(), type('Popover')).props;
  popover().onOpenChange({}, { open: true });
  assert.equal(title().value, '');
  assert.equal(dir().value, '');
  assert.equal(create().disabled, true);
  title().onChange({ target: { value: '测试' } });
  assert.equal(dir().value, '测试');
  dir().onChange({ target: { value: 'existing' } });
  assert.equal(create().disabled, true);
  dir().onChange({ target: { value: 'CON' } });
  assert.equal(create().disabled, true);
  dir().onChange({ target: { value: '独立目录' } });
  title().onChange({ target: { value: '无效;名称' } });
  assert.equal(create().disabled, true);
  title().onChange({ target: { value: '标题' } });
  assert.equal(dir().value, '独立目录');
  const submit = create().onClick;
  const firstTry = submit();
  await submit();
  assert.deepEqual(created, [{ gameName: '标题', gameDir: '独立目录', ignoreTemplate: false, templateDir: undefined, derivative: undefined }]);
  popover().onOpenChange({}, { open: false });
  assert.equal(popover().open, true);
  finish.reject({ error: { code: 'TARGET_EXISTS' } });
  await firstTry;
  assert.equal(title().value, '标题');
  assert.equal(first(render(), n => n.props?.role === 'alert').props.children, '这个目录已存在。');
  dir().onChange({ target: { value: '第二个目录' } });
  const templates = first(render(), n => n.props?.['aria-label'] === '作品界面').props;
  assert.equal(templates.value, 'MakeNovel');
  templates.onOptionSelect({}, { optionValue: 'WebGAL_Default_Template' });
  const nextTry = create().onClick();
  assert.equal(created[1].templateDir, 'WebGAL_Default_Template');
  finish.resolve();
  await nextTry;
  assert.equal(popover().open, false);
  assert.equal(dir().value + title().value, '');
});

test('background picker encodes literal percent signs and semicolons and reopens at the physical path', async () => {
  const received = [];
  for (const [stored, selectedPath, submitted] of [
    ['100% complete.png', ['100% complete.png'], '100%25 complete.png'],
    ['chapters%20/cover%20night.png', ['chapters%20', 'cover%20night.png'], 'chapters%2520/cover%2520night.png'],
    ['cover night.png', ['cover night.png'], 'cover night.png'],
    ['scene;night;final.png', ['scene;night;final.png'], 'scene%3Bnight%3Bfinal.png'],
    ['场景#1/夜#景.png', ['场景#1', '夜#景.png'], '场景%231/夜%23景.png'],
  ]) {
    // Existing source may already use %20 for a space. New selections can keep the space literal.
    const existingUrl = stored === 'cover night.png' ? 'cover%20night.png' : submitted;
    const tree = new Hooks().render(ChooseFile, { basePath: ['background'], assetUrl: true,
      selectedFilePath: existingUrl, onChange: file => received.push(file.name) });
    const picker = first(tree, node => node.props?.fileFunction?.open);
    assert.deepEqual(picker.props.selectedFilePath, selectedPath);
    await picker.props.fileFunction.open({ path: 'background/' + stored }, 'asset');
    assert.equal(received.at(-1), submitted);
  }
  const scenePicker = first(new Hooks().render(ChooseFile, { basePath: ['scene'], onChange: assert.fail }),
    node => node.props?.fileFunction?.open);
  await scenePicker.props.fileFunction.open({ path: 'scene/100%.txt' }, 'scene');
});
globalThis.HTMLInputElement = class HTMLInputElement {};
const event = (flags = {}, value = '中文名称') => ({
  key: 'Enter', target: Object.assign(new HTMLInputElement(), { value }), nativeEvent: {}, defaultPrevented: false,
  preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...flags,
});
const variants = [
  ['native composition flag', { nativeEvent: { isComposing: true } }],
  ['native keyCode 229 fallback', { nativeEvent: { isComposing: false, keyCode: 229 } }],
  ['synthetic keyCode 229 fallback', { keyCode: 229 }],
];

test('a native asset picker button is the focusable trigger, including for gallery video', () => {
  const render = props => new Hooks().render(ChooseFile, { basePath: ['video'], onChange: assert.fail, ...props });
  const button = { type: 'button', props: { type: 'button', children: '影片目录' } };
  assert.equal(first(render({ button }), type('PopoverTrigger')).props.children, button);
  const caption = first(render({ button: '选择文件' }), type('PopoverTrigger')).props.children;
  assert.equal(caption.type, 'div');
  assert.equal(caption.props.children, '选择文件');
  assert.equal(nodes(render({ inline: true }), type('PopoverTrigger')).length, 0);
});

test('asset upload retains original percent names and previews address each file separately', async t => {
  const uploads = [];
  globalThis.__authorInputUploads = uploads;
  t.after(() => { delete globalThis.__authorInputUploads; });
  const rootPath = ['games', '封面测试', 'game'];
  const names = ['100% complete.png', 'cover%20night.png', 'cover night.png'];
  const files = names.map(name => new File(['sample'], name, { type: 'image/png' }));
  const panel = new Hooks().render(Assets, { rootPath, basePath: ['background'] });
  await first(panel, node => typeof node.props.onUpload === 'function').props.onUpload(files);
  assert.equal(uploads.length, 1);
  const [[route, form]] = uploads;
  assert.equal(route, '/api/assets/upload');
  assert.equal(form.get('targetDirectory'), [...rootPath, 'background'].join('/'));
  assert.deepEqual(form.getAll('files').map(file => file.name), names);

  for (const name of names) {
    const file = { name, path: 'background/' + name, extName: '.png', isDir: false, lastModified: 42 };
    const row = new Hooks().render(FileElement, { rootPath, file, type: 'grid', checkHasFile: () => false });
    const thumbnail = first(row, node => node.type === 'img' && node.props.draggable === 'false');
    const expected = [...rootPath, 'background', name].map(encodeURIComponent).join('/');
    assert.equal(thumbnail.props.src, expected + '?v=42');
    const preview = ResourceDisplay({ resourceType: ResourceType.Image, resourceUrl: [...rootPath, file.path].join('/') });
    assert.equal(preview.props.children.type().props.src, expected);
  }
});

test('asset panel reads and opens the selected directory under a literal percent project name', async t => {
  const fetchers = new Map();
  globalThis.__authorInputFetchers = fetchers;
  t.after(() => { delete globalThis.__authorInputFetchers; });
  for (const name of ['心动100%', '心动%20版', '心动 版']) {
    const rootPath = ['games', name, 'game'], basePath = ['background', '港口%20号'];
    const parts = [...rootPath, ...basePath];
    globalThis.__authorInputApi = [];
    const tree = new Hooks().render(Assets, { rootPath, basePath });
    await fetchers.get(parts.join('/'))();
    await first(tree, node => node.type === 'MenuItem' && node.props.children === '在文件管理器中打开').props.onClick();
    const encoded = parts.map(encodeURIComponent).join('/');
    assert.deepEqual(globalThis.__authorInputApi, [
      { name: 'assetsControllerReadAssets', args: [encoded] },
      { name: 'assetsControllerOpenDict', args: [encoded] },
    ]);
  }
});

// These are callback boundary tests, not proof of an actual Windows IME session.
for (const [variant, flags] of variants) {
  for (const placeholder of ['游戏名称', '游戏目录']) test(`create game / ${placeholder}: ${variant} keeps the form and draft`, async () => {
    const hooks = new Hooks(), created = [];
    const props = { gameList: [], currentSetGame: null, setCurrentGame: noop, createGame: data => created.push(data),
      library: { serial: 0, offer: 'closed', setOffer: noop } };
    const render = () => hooks.render(Sidebar, props);
    let tree = render();
    first(tree, type('Popover')).props.onOpenChange({}, { open: true });
    tree = render();
    input(tree, '游戏名称').props.onChange({ target: { value: '  中文游戏  ' } });
    tree = render();
    const keyEvent = event(flags);
    input(tree, placeholder).props.onKeyDown(keyEvent);
    assert.equal(created.length, 0);
    tree = render();
    assert.equal(first(tree, type('Popover')).props.open, true);
    assert.equal(input(tree, '游戏名称').props.value, '  中文游戏  ');
    assert.equal(keyEvent.defaultPrevented, false, 'candidate confirmation keeps its native default');
    await input(tree, placeholder).props.onKeyDown(event());
    assert.equal(created.length, 1);
    assert.equal(created[0].gameName, '中文游戏');
    assert.equal(first(render(), type('Popover')).props.open, false);
  });

  test(`manual branch label: ${variant} keeps the dialog and draft`, () => {
    const hooks = new Hooks(), selected = [];
    const render = () => hooks.render(ChooseTargetDialog, { target: '', sceneLabels: [], onSelect: value => selected.push(value) });
    const manualLabel = tree => {
      const fields = nodes(tree, type('Input'));
      assert.equal(fields.length, 1, 'the target picker has one manual label field');
      return fields[0].props;
    };
    render().props.onOpenChange({}, { open: true });
    const value = '  中文结局  ';
    manualLabel(render()).onChange({}, { value });
    // Exercise Enter with a nonempty draft in the handler's current render.
    const candidate = event(flags, value);
    const draft = manualLabel(render());
    assert.equal(draft.value, value);
    draft.onKeyDown(candidate);
    assert.equal(candidate.defaultPrevented, false);
    assert.deepEqual(selected, []);
    const tree = render();
    assert.equal(tree.props.open, true);
    assert.equal(manualLabel(tree).value, value);
    manualLabel(tree).onKeyDown(event({}, value));
    assert.deepEqual(selected, ['中文结局']);
    assert.equal(render().props.open, false);
  });

  test(`game configuration name: ${variant} does not commit or close editing`, async () => {
    const hooks = new Hooks(), saved = [];
    let draft = '原名称';
    const render = () => hooks.render(GameConfigEditor, { value: draft, compact: false,
      onEdit: value => { draft = value; },
      onSubmit: (value, retry) => { saved.push({value,retry}); return true; },
    });
    first(render(), node => node.type === 'span' && node.props.onClick).props.onClick();
    first(render(), type('Input')).props.onChange({}, { value: '中文名称' });
    first(render(), type('Input')).props.onKeyDown(event(flags));
    assert.deepEqual(saved, []);
    assert.equal(first(render(), type('Input')).props.value, '中文名称');
    first(render(), type('Input')).props.onKeyDown(event());
    await Promise.resolve();
    assert.deepEqual(saved, [{value:'中文名称',retry:true}]);
    assert.equal(nodes(render(), type('Input')).length, 0);
  });

  for (const [placeholder, method] of [['新文件名', 'assetsControllerCreateNewFile'], ['新文件夹名', 'assetsControllerCreateNewFolder']]) {
    test(`asset ${placeholder}: ${variant} does not request creation or clear the draft`, async () => {
      globalThis.__authorInputApi = [];
      const hooks = new Hooks();
      const fileConfig = new Map([['scene', { extNameTypes: ['scene'] }]]);
      const render = () => hooks.render(Assets, { rootPath: ['games', 'test', 'game'], basePath: ['scene'], fileConfig });
      const popover = tree => first(tree, node => node.type === 'Popover' && nodes(node, candidate => candidate.type === 'Input' && candidate.props.placeholder === placeholder).length > 0);
      let tree = render();
      popover(tree).props.onOpenChange();
      tree = render();
      input(tree, placeholder).props.onChange({}, { value: '中文章节' });
      tree = render();
      const candidate = event(flags);
      const surface = first(popover(tree), type('PopoverSurface')).props;
      surface.onKeyDown(candidate);
      assert.equal(candidate.defaultPrevented, false);
      surface.onKeyDown(event({ target: {} }));
      assert.deepEqual(globalThis.__authorInputApi, []);
      tree = render();
      assert.equal(popover(tree).props.open, true);
      assert.equal(input(tree, placeholder).props.value, '中文章节');
      const submit = event();
      first(popover(tree), type('PopoverSurface')).props.onKeyDown(submit);
      assert.equal(submit.defaultPrevented, true);
      await Promise.resolve();
      const name = placeholder === '新文件名' ? '中文章节.txt' : '中文章节';
      assert.deepEqual(globalThis.__authorInputApi, [{ name: method, args: [{ source: 'games/test/game/scene', name }] }]);
      assert.equal(popover(render()).props.open, false);
    });
  }

  test(`asset rename: ${variant} preserves the edit without invoking rename`, () => {
    const hooks = new Hooks(), renamed = [];
    const props = { rootPath: ['games', 'test', 'game'], file: { name: 'old.txt', path: 'scene/old.txt', extName: '.txt', isDir: false }, type: 'list', selected: true,
      handleOpenFile: noop, handleBackupFile: noop, handleDeleteFile: noop, checkHasFile: () => false,
      handleRenameFile: (...args) => renamed.push(args) };
    const render = () => hooks.render(FileElement, props);
    let tree = render();
    first(tree, type('Input')).props.onChange({}, { value: '新章节.txt' });
    const renameSurface = node => node.type === 'PopoverSurface' && nodes(node, type('Input')).length > 0;
    tree = render();
    const candidate = event(flags);
    first(tree, renameSurface).props.onKeyDown(candidate);
    assert.equal(candidate.defaultPrevented, false);
    first(tree, renameSurface).props.onKeyDown(event({ target: {} }));
    assert.deepEqual(renamed, []);
    tree = render();
    assert.equal(first(tree, type('Input')).props.value, '新章节.txt');
    first(tree, renameSurface).props.onKeyDown(event());
    assert.deepEqual(renamed, [['games/test/game/scene/old.txt', '新章节.txt']]);
  });
}
