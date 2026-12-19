'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { fixture, sha } = require('./tests/release-fixture.cjs');
const { origin, readWebFile } = require('./web-preview.cjs');

test('isolated web preview serves only verified output, including byte ranges and escaped names', async t => {
  const f = await fixture(t);
  const name = 'game/video/片段 #1%.mp4';
  await f.put('index.html', 'html');
  await f.put(name, '0123456789');
  const result = { directory: f.context.root, fileHashes: { 'index.html': sha('html'), [name]: sha('0123456789') } };
  const media = '/' + name.split('/').map(encodeURIComponent).join('/');
  const request = (url, init) => readWebFile(result, new Request(new URL(url, origin), init));
  const doc = await request('/?start');
  assert.equal(await doc.text(), 'html');
  assert.match(doc.headers.get('content-type'), /html/);
  const csp = doc.headers.get('content-security-policy');
  assert.match(csp, /script-src https:\/\/web-preview\.invalid\/assets\//);
  assert.doesNotMatch(csp, /unsafe-eval|script-src[^;]*unsafe-inline/);
  const head = await request(media, { method: 'HEAD' });
  assert.equal(head.headers.get('content-length'), '10');
  assert.equal(head.headers.get('content-security-policy'), "default-src 'none'; sandbox");
  assert.equal(await head.text(), '');
  const partial = await request(media, { headers: { Range: 'bytes=2-5' } });
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get('content-range'), 'bytes 2-5/10');
  assert.equal(await partial.text(), '2345');
  assert.equal(await (await request(media, { headers: { Range: 'bytes=-2' } })).text(), '89');
  for (const range of ['bytes=200-', 'bytes=8-4', 'bytes=0-3,6-9']) {
    assert.equal((await request(media, { headers: { Range: range } })).status, 416);
  }
  for (const url of ['https://other.invalid/index.html', '/game%2fvideo/test', '/game/config.txt', '/%2e%2e%5cfile', '/%ZZ', '/makenovel-asset-credits.json']) {
    assert.equal((await request(url)).status, 404);
  }
  assert.equal((await request(media, { method: 'POST' })).status, 405);
  await f.put(name, 'changed');
  assert.equal((await request(media)).status, 404);
  await fs.rename(f.file('game/video'), f.file('game/moved'));
  await fs.symlink(f.file('game/moved'), f.file('game/video'), 'junction');
  await fs.writeFile(f.file('game/moved/' + path.basename(name)), '0123456789');
  assert.equal((await request(media)).status, 404);
});
