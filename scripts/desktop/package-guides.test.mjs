import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import handbook from '../../desktop/help-window.cjs';
import { desktopGuides, renderGuide, verifyCurrentGuides } from './package-guides.mjs';

const read = relative => readFile(new URL('../../' + relative, import.meta.url), 'utf8');

test('delivery checks both offline editions, template help and Player separately from repository notes', async t => {
  const root = await mkdtemp(join(tmpdir(), 'MakeNovel 指南 [34] '));
  t.after(() => rm(root, { recursive: true, force: true }));
  const studio = join(root, 'Studio'), player = join(root, 'Player');
  async function put(base, file, data) {
    await mkdir(dirname(join(base, file)), { recursive: true });
    await writeFile(join(base, file), data);
  }
  for (const name of desktopGuides) {
    const text = '# ' + name + '\n[工具](../integrations/tool)\n';
    await put(root, 'docs/' + name, text + '<!-- source-only -->\nrepo notes');
    for (const [target, data] of renderGuide(name, text)) await put(studio, target, data);
  }
  for (const id of ['author-tools', 'story-runner']) {
    await put(root, 'integrations/' + id + '/README.md', id);
    await put(studio, 'resources/' + id + '/README.md', id);
  }
  const template = 'resources/services/terre/assets/templates/WebGAL_Electron_Template/resources/app/';
  const shared = ['help-window.cjs', ...handbook.HELP_FILES.map(name => 'help/' + name)];
  for (const name of shared) {
    await put(root, 'desktop/' + name, name);
    await put(studio, 'resources/app/' + name, name);
    await put(studio, template + name, name);
    await put(player, 'resources/desktop/' + name, name);
  }
  assert.equal(await verifyCurrentGuides('desktop', studio, root), 2 * desktopGuides.length + 2 + 2 * shared.length);
  await put(studio, 'AI_AUTHORING.md', 'old');
  await unlink(join(studio, 'docs/RUNTIME_AI_BRANCH.md'));
  await put(studio, template + 'help/content.js', 'old');
  await assert.rejects(verifyCurrentGuides('desktop', studio, root), /AI_AUTHORING\.md, docs\/RUNTIME_AI_BRANCH\.md, .*Template.*help\/content\.js/);
  assert.equal(await verifyCurrentGuides('player', player, root), shared.length);
  await put(root, 'desktop/help/index.html', 'updated');
  await assert.rejects(verifyCurrentGuides('player', player, root), /resources\/desktop\/help\/index\.html/);
  await assert.rejects(verifyCurrentGuides('other', player, root), /Expected desktop or player/);
});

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
