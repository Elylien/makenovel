'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildStoryRouteMap } = require('./story-route-map.js');

const start = 'game/scene/start.txt', harbor = 'game/scene/港口.txt', island = 'game/scene/island.txt';
const scene = (path, labels = []) => ({ path, revision: path + '-revision', labels });

test('map preserves same-line choices, conditions and exact label and scene destinations from earlier reports', () => {
  const report = {
    entryPath: start,
    scenes: [scene(harbor), scene(start, [{ name: 'wait', line: 9 }]), scene(island)],
    routes: [
      { sourcePath: harbor, line: 12, kind: 'changeScene', targetPath: start, resolution: 'resolved' },
      { sourcePath: start, line: 8, kind: 'jumpLabel', targetLabel: 'wait', resolution: 'resolved' },
      { sourcePath: start, line: 2, kind: 'choose', label: '等船', targetLabel: 'wait', condition: '(late>0)', resolution: 'resolved' },
      { sourcePath: start, line: 2, kind: 'choose', label: '出港', targetPath: harbor, condition: '-when=false', resolution: 'resolved' },
      { sourcePath: island, line: 3, kind: 'callScene', targetPath: island, resolution: 'resolved' },
    ],
  };
  const previous = structuredClone(report);
  const map = buildStoryRouteMap(report);
  assert.deepEqual(report, previous);
  assert.equal(map.unresolvedCount, 0);
  assert.deepEqual(map.scenes.map(node => [node.path, node.entry, node.linkedFromEntry]), [
    [island, false, false], [start, true, true], [harbor, false, true],
  ]);
  assert.deepEqual(map.edges.map(edge => [edge.sourcePath, edge.line]), [[island, 3], [start, 2], [start, 2], [start, 8], [harbor, 12]]);
  const node = map.scenes[1];
  assert.equal(node.revision, start + '-revision');
  assert.deepEqual(node.outgoing[0], {
    sourcePath: start, line: 2, kind: 'choose', label: '等船', condition: '(late>0)', resolution: 'resolved',
    targetPath: start, targetLine: 9, targetLabel: 'wait', rawTarget: 'wait',
  });
  assert.equal(node.outgoing[1].label, '出港');
  assert.equal(node.outgoing[1].targetLine, 1);
  assert.equal(node.outgoing[1].rawTarget, '港口.txt');
  assert.deepEqual(map.scenes[2].incoming, [node.outgoing[1]]);
  assert.deepEqual(node.incoming.map(edge => edge.line), [2, 8, 12]);
});

test('unresolved references keep their authored expressions and never invent a navigable destination', () => {
  const routes = [
    { resolution: 'dynamic', rawTarget: '{chapter}.txt' },
    { resolution: 'unknown', rawTarget: 'https://example.invalid/scene.txt' },
    { resolution: 'missing', targetPath: harbor, rawTarget: './港口.txt' },
    { resolution: 'ambiguous', targetLabel: 'dup' },
    { resolution: 'invalid' }, // Older reports have no expression for this case.
  ].map((route, index) => ({ sourcePath: start, line: index + 1, kind: 'choose', ...route }));
  const map = buildStoryRouteMap({ scenes: [scene(start), scene(harbor)], routes });
  assert.equal(map.unresolvedCount, 5);
  assert.deepEqual(map.edges.map(edge => edge.rawTarget), ['{chapter}.txt', 'https://example.invalid/scene.txt', './港口.txt', 'dup', '']);
  assert.ok(map.edges.every(edge => edge.targetPath === null && edge.targetLine === null));
  assert.deepEqual(map.scenes.find(node => node.path === harbor).incoming, []);
  assert.equal(map.scenes.find(node => node.path === harbor).linkedFromEntry, false);
});

test('custom and absent entries, empty works and circular references are handled without guessing an entry', () => {
  const report = { scenes: [scene(start), scene(harbor)], routes: [
    { sourcePath: harbor, line: 1, kind: 'callScene', targetPath: start, resolution: 'resolved' },
  ] };
  const custom = buildStoryRouteMap({ ...report, entryPath: harbor });
  assert.deepEqual(custom.scenes.map(node => [node.entry, node.linkedFromEntry]), [[false, true], [true, true]]);
  const missing = buildStoryRouteMap({ ...report, entryPath: island });
  assert.ok(missing.scenes.every(node => !node.entry && !node.linkedFromEntry));
  assert.deepEqual(buildStoryRouteMap({ entryPath: start, scenes: [], routes: [] }), { scenes: [], edges: [], unresolvedCount: 0 });
});

test('a repeated or unavailable label in an older report has no fabricated target line', () => {
  const report = {
    scenes: [scene(start, [{ name: 'same', line: 3 }, { name: 'same', line: 7 }])],
    routes: ['same', 'absent'].map((targetLabel, index) => ({
      sourcePath: start, line: index + 1, kind: 'jumpLabel', targetLabel, resolution: 'resolved',
    })),
  };
  const map = buildStoryRouteMap(report);
  assert.deepEqual(map.edges.map(edge => [edge.resolution, edge.targetLine]), [['ambiguous', null], ['unknown', null]]);
  assert.equal(map.unresolvedCount, 2);
});
