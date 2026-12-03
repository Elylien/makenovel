'use strict';

/** Project the checked saved-source report. Connections describe references, including conditional ones. */
function buildStoryRouteMap(report) {
  const entryPath = report.entryPath ?? 'game/scene/start.txt';
  const comparePath = (left, right) => left < right ? -1 : left > right ? 1 : 0;
  const scenes = report.scenes.map(scene => ({
    path: scene.path, revision: scene.revision, entry: scene.path === entryPath, linkedFromEntry: false,
    incoming: [], outgoing: [],
  })).sort((a, b) => comparePath(a.path, b.path));
  const byPath = new Map(scenes.map(scene => [scene.path, scene]));

  // Earlier reports expose the exact label declarations in scenes[].labels.
  const labelLines = new Map();
  for (const scene of report.scenes) {
    const lines = new Map();
    for (const { name, line } of scene.labels ?? []) lines.set(name, lines.has(name) ? null : line);
    labelLines.set(scene.path, lines);
  }

  // Stable sorting keeps the author's option order for choices on the same line.
  const routes = [...report.routes].sort((a, b) => comparePath(a.sourcePath, b.sourcePath) || a.line - b.line);
  const edges = [];
  let unresolvedCount = 0;
  for (const route of routes) {
    const edge = {
      sourcePath: route.sourcePath, line: route.line, kind: route.kind, label: route.label ?? '',
      condition: route.condition ?? '', resolution: route.resolution, targetPath: null, targetLine: null,
      targetLabel: route.targetLabel ?? '', rawTarget: route.rawTarget ?? route.targetLabel ?? route.targetPath?.replace(/^game\/scene\//, '') ?? '',
    };
    if (route.resolution === 'resolved') {
      if (route.targetLabel) {
        const line = route.targetLine ?? labelLines.get(route.sourcePath).get(route.targetLabel);
        if (line > 0) {
          edge.targetPath = route.sourcePath;
          edge.targetLine = line;
        } else edge.resolution = line === null ? 'ambiguous' : 'unknown';
      } else if (byPath.has(route.targetPath)) {
        edge.targetPath = route.targetPath;
        edge.targetLine = 1;
      } else edge.resolution = 'missing';
    }
    byPath.get(edge.sourcePath).outgoing.push(edge);
    if (edge.targetPath) byPath.get(edge.targetPath).incoming.push(edge);
    else unresolvedCount++;
    edges.push(edge);
  }

  const entry = byPath.get(entryPath);
  if (entry) {
    const pending = [entry];
    entry.linkedFromEntry = true;
    while (pending.length) {
      const current = pending.pop();
      for (const edge of current.outgoing) {
        const target = byPath.get(edge.targetPath);
        if (target && !target.linkedFromEntry) {
          target.linkedFromEntry = true;
          pending.push(target);
        }
      }
    }
  }
  return { scenes, edges, unresolvedCount };
}

if (typeof module !== 'undefined' && module.exports) module.exports = { buildStoryRouteMap };
