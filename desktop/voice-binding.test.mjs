import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { loadNative } from '../integrations/author-tools/load-native.mjs';
import { sceneRows } from './voice-script.mjs';
import { bindSceneVoices } from './voice-binding.mjs';

const native = process.env.MAKENOVEL_VOICE_TEST_NATIVE
  ? await import(pathToFileURL(process.env.MAKENOVEL_VOICE_TEST_NATIVE).href) : await loadNative();
const scene = 'game/scene/午夜.txt';
function bindings(source, ids) {
  const rows = sceneRows(native, { text: source }, scene);
  return ids.map(id => {
    const row = rows.find(item => item.nodeId === id);
    assert.ok(row?.stable, id);
    return { ...row, vocalPath: 'takes/' + id + '.wav' };
  });
}

test('adds or replaces only voice tokens for named, inherited and explicit dialogue', () => {
  const source = [
    '\uFEFF; 午夜录音单',
    '路遥:夜深了\\;灯还亮着 -future=保留  ; 备注 -vocal=注释 @makenovel-node first',
    '再坐一会儿 -旧录音/二.wav -when=active; @makenovel-node second',
    'say:听。 -clear -vocal=旧/第三句.ogg -next; @makenovel-node third',
    'opaqueFuture:原始内容 -test; keep this',
    '',
  ].join('\r\n');
  const actual = bindSceneVoices(native, source, scene, bindings(source, ['third', 'first', 'second']));
  assert.equal(actual, source.replace('保留  ;', '保留 -vocal=takes/first.wav  ;')
    .replace(' -旧录音/二.wav', ' -vocal=takes/second.wav').replace(' -vocal=旧/第三句.ogg', ' -vocal=takes/third.wav'));
});

test('binds by identity after a line moves with its standalone marker', () => {
  const source = '; @makenovel-node bird\n林:听见鸟叫了吗？\n';
  const rows = bindings(source, ['bird']);
  const moved = '; 另一句台词的前注\n' + source;
  assert.equal(bindSceneVoices(native, moved, scene, rows), moved.replace('吗？', '吗？ -vocal=takes/bird.wav'));
});
test('a returned Opus, AAC or WebM take binds to its generated edition path', () => {
  for (const ext of ['opus', 'aac', 'webm']) {
    const source = '海:出发 -vocal=旧.' + ext + '; @makenovel-node departure';
    const [row] = bindings(source, ['departure']);
    const vocalPath = 'takes/departure.' + ext;
    assert.equal(bindSceneVoices(native, source, scene, [{ ...row, vocalPath }]), source.replace('旧.' + ext, vocalPath));
  }
});

test('retains native folded continuations and their physical indentation', () => {
  const source = [
    '潮:风吹过来',
    '   -vocal=旧.wav',
    '   -volume=0.4; 原始注释 @makenovel-node wind',
    '潮:他们都说',
    '   |要下雨了。; @makenovel-node rain',
  ].join('\r\n');
  assert.equal(bindSceneVoices(native, source, scene, bindings(source, ['wind', 'rain'])),
    source.replace('旧.wav', 'takes/wind.wav').replace('要下雨了。;', '要下雨了。 -vocal=takes/rain.wav;'));
});

test('refuses a take when a changed speaker is inherited or the node belongs to another scene', () => {
  const source = '秋:快看。; @makenovel-node open\n在那儿。; @makenovel-node here';
  const rows = bindings(source, ['here']);
  for (const stale of [source.replace('秋:', '冬:'), source.replace('那儿', '这里'), source.replace('node here', 'node gone')]) {
    assert.throws(() => bindSceneVoices(native, stale, scene, rows), /午夜.*here.*重新核对/);
  }
  assert.throws(() => bindSceneVoices(native, source, 'game/scene/他处.txt', rows), /重新核对/);
});

test('reports ambiguous duplicate vocal arguments and leaves unselected dialogue untouched', () => {
  const source = '清:旧录音 -a.wav -vocal=b.wav; @makenovel-node old\n清:新录音; @makenovel-node chosen';
  const previous = bindings(source.replace(' -vocal=b.wav', ''), ['old']);
  assert.throws(() => bindSceneVoices(native, source, scene, previous), /第 1 行.*old.*多个配音/);
  const good = bindings(source, ['chosen']);
  assert.equal(bindSceneVoices(native, source, scene, good), source.replace('新录音;', '新录音 -vocal=takes/chosen.wav;'));
  assert.throws(() => bindSceneVoices(native, source, scene, [...good, ...good]), /重复/);
  assert.throws(() => bindSceneVoices(native, source, scene, [{ ...good[0], vocalPath: '../bad.wav' }]), /相对路径/);
});
