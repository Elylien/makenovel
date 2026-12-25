import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const { gallerySource, galleryItems, groupResources, filterResources, elapsed } =
  await import(pathToFileURL(process.env.GALLERY_TEST_BUNDLE).href);

const known = () => true;

test('gallery resolves literal filenames first and decodes a legacy reference at most once', () => {
  const raw = './game/background/folder/x #a%20.png';
  assert.deepEqual(gallerySource(raw, 'art', known),
    { src: './game/background/folder/x%20%23a%2520.png' });
  assert.deepEqual(gallerySource('game/background/x%23a%20b.png', 'art', path => path === 'game/background/x#a b.png'),
    { src: './game/background/x%23a%20b.png' });
  assert.deepEqual(gallerySource('game/background/x%2520b.png', 'art', path => path === 'game/background/x b.png'),
    { problem: 'missing' });
  assert.deepEqual(gallerySource('game/background/x%ZZ.png', 'art', () => undefined),
    { src: './game/background/x%25ZZ.png' });
  assert.deepEqual(gallerySource('game/bgm/track.OGG', 'music', () => false), { problem: 'missing' });
  assert.deepEqual(gallerySource('game/video/opening.webm', 'movies', known), { src: './game/video/opening.webm' });
});

test('imported unlocks cannot supply external or cross-folder URLs', () => {
  for (const ref of ['//other/game/bgm/t.wav', 'https://other/t.wav', 'data:audio/wav,abc', 'blob:x',
    'file:///C:/game/bgm/t.wav', '/game/bgm/test.wav', 'game/bgm/../vocal/a.wav',
    'game/bgm/./test.wav', 'game/bgm/t.wav?p=.wav', 'game/bgm/x\\y.wav',
    'game/bgm//test.wav', 'game/bgm/ab:\u0000.wav', 'game/bgm/one./x.wav',
    'game/vocal/voice.wav', 'game/background/x.wav', 'game/scene/story.txt']) {
    assert.deepEqual(gallerySource(ref, 'music', known), { problem: 'invalid' }, ref);
  }
  for (const path of ['%2e%2e/y', 'x%2Fy', '%2e./test', 'a%5cb', 'a%3ab']) {
    assert.deepEqual(gallerySource('game/bgm/' + path + '.wav', 'music', () => false), { problem: 'invalid' });
  }
  assert.deepEqual(gallerySource('game/bgm/file.js', 'music', known), { problem: 'unsupported' });
  assert.deepEqual(gallerySource('game/background/file.png', 'movies', known), { problem: 'unsupported' });
  assert.deepEqual(gallerySource('game/bgm/\ud800.wav', 'music', known), { problem: 'invalid' });
});

test('gallery groups only ordered pictures, keeps duplicate names and does not modify unlock records', () => {
  const row = (name, order, series = '组A', ext = '.png') =>
    ({name, order, series, url: 'game/background/' + name + order + ext});
  const data = { cg: [
    row('two', 2), row('alone', 0, 'default'), row('one', 1), row('extra', 2), row('alone', 3, 'default'),
    row('movie', 1, '组A', '.WEBM'), row('movie', 3, '组A', '.mp4'),
  ], bgm: [{name:'music', url:'game/bgm/music.webm', series:'default'}] };
  const before = structuredClone(data);
  const { art, movies, music } = galleryItems(data, known);
  assert.equal(music[0].src, './game/bgm/music.webm');
  const names = groups => groups.map(group => group.map(entry => entry.name));
  assert.deepEqual(names(groupResources(art, true)), [['one','two','extra'],['alone'],['alone']]);
  assert.deepEqual(names(groupResources(movies, false)), [['movie'], ['movie']]);
  assert.equal(filterResources(art, ' 组a ').length, 3);
  assert.equal(filterResources(art, 'Alone').length, 2);
  assert.deepEqual(names(groupResources(filterResources(art, ' exTRa '), true)), [['extra']]);
  assert.deepEqual(filterResources(art, '不存在'), []);
  assert.equal(new Set([...art, ...movies, ...music].map(entry => entry.id)).size, 8);
  assert.deepEqual(data, before);
});

test('malformed old entries yield an unavailable tile and media times are finite', () => {
  const { art } = galleryItems({ cg: ['old', {}, null], bgm: null }, known);
  assert.equal(art.length, 3);
  assert(art.every(row => row.problem === 'invalid' && !row.src));
  assert.deepEqual([NaN, Infinity, -9, 1.49, 62.79, 3601].map(elapsed),
    ['0:00', '0:00', '0:00', '0:01', '1:02', '60:01']);
});
