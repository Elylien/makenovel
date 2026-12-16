import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { posix } from 'node:path';
import { desktopGuides, renderGuide } from './package-guides.mjs';

const read = relative => readFile(new URL('../../' + relative, import.meta.url), 'utf8');

test('Studio ships self-contained author and player guides and working links from both bundled tools', async () => {
  const files = new Map();
  for (const name of desktopGuides) {
    for (const [target, content] of renderGuide(name, await read('docs/' + name))) {
      assert.ok(content.startsWith('# ') && !files.has(target), target);
      assert.doesNotMatch(content, /source-only|evidence\//);
      files.set(target, content);
    }
  }
  for (const id of ['author-tools', 'story-runner']) {
    files.set('resources/' + id + '/README.md', await read('integrations/' + id + '/README.md'));
  }
  assert.match(files.get('使用指南.md'), /ROUTE_CHECKPOINTS\.md/);
  assert.match(files.get('AI_AUTHORING.md'), /MakeNovel_Blank/);
  for (const [from, guide] of files) {
    assert.doesNotMatch(guide, /雾线以北|渡口的最后一盏灯|上游演示初稿|挂灯|北岸|林舟|阿棠|雨停以后|去信塔|守灯人|末班船|-speaker=林;/, from);
    for (const [, url] of guide.matchAll(/\]\(([^)]+)\)/g)) {
      if (/^https?:\/\//.test(url)) continue;
      const [target, anchor] = url.split('#');
      const dest = target ? posix.join(posix.dirname(from), target) : from;
      assert.ok(files.has(dest), from + ' links to missing ' + dest);
      if (anchor) {
        const anchors = [...files.get(dest).matchAll(/^#+ (.+)$/gm)]
          .map(match => match[1].toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replaceAll(' ', '-'));
        assert.ok(anchors.includes(anchor), from + ' links to missing section ' + url);
      }
    }
  }
});
