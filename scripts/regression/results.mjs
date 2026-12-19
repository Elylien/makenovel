import { existsSync } from 'node:fs';
import { stripVTControlCharacters } from 'node:util';
import path from 'node:path';
import os from 'node:os';
import { readJson, root } from './suites.mjs';

export function redact(text) {
  let value = stripVTControlCharacters(text);
  for (const [dir, label] of [[path.resolve(root), '<repo>'], [os.tmpdir(), '<temp>'], [os.homedir(), '<home>']]) {
    for (const name of [dir, dir.replaceAll('\\', '/'), dir.replaceAll('\\', '\\\\')]) {
      value = value.replaceAll(name, label);
    }
  }
  return value.replace(/((?:authorization|api[-_]?key|access[-_]?token|password)["']?\s*[:=]\s*["']?)(?:Bearer\s+)?[^\s"',}]+/gi, '$1[redacted]')
    .replace(/\bsk-[a-z0-9_-]{8,}/gi, '[redacted]');
}

export const emptyCounts = () => ({ total: 0, passed: 0, failed: 0, skipped: 0 });
export function addCounts(total, counts) {
  for (const key of Object.keys(total)) total[key] += counts[key];
  return total;
}

// Node emits multiple TAP documents for runtime-restore and test:documents.
// Read complete trailers rather than counting "ok" output from nested tests.
function tapCounts(text, expected) {
  const results = [...text.matchAll(/^# tests (\d+)\n# suites \d+\n# pass (\d+)\n# fail (\d+)\n# cancelled (\d+)\n# skipped (\d+)\n# todo (\d+)$/gm)];
  if (results.length !== expected) throw new Error(`需要 ${expected} 份完整 TAP 摘要，收到 ${results.length} 份`);
  const counts = emptyCounts();
  for (const result of results) {
    const [total, passed, failed, cancelled, skipped, todo] = result.slice(1).map(Number);
    if (!total || total !== passed + failed + cancelled + skipped + todo) throw new Error('未发现测试或 TAP 计数不一致');
    addCounts(counts, { total, passed, failed: failed + cancelled, skipped: skipped + todo });
  }
  return counts;
}

function frameworkCounts(text, jest) {
  const summary = jest ? text.match(/^\s*Tests:\s+(.+?)\s+(\d+) total\s*$/m)
    : text.match(/^\s*Tests\s+(.+?)\s+\((\d+)\)\s*$/m);
  if (!summary) throw new Error('没有找到测试结果摘要');
  const amount = word => Number(summary[1].match(new RegExp(`(\\d+) ${word}`))?.[1] ?? 0);
  const counts = { total: Number(summary[2]), passed: amount('passed'), failed: amount('failed'), skipped: amount('skipped') + amount('todo') };
  if (!counts.total || counts.total !== counts.passed + counts.failed + counts.skipped) throw new Error('未发现测试或测试计数不一致');
  return counts;
}

// A later scenario can abort before the runner prints all folders. Keep
// earlier results and the failing report available even on a non-zero exit.
function windowResults(suite, text) {
  const parent = path.join(root, '.scratch', suite.evidenceDir ?? 'game-pack-windows');
  const runs = new Set(text.split('\n').map(line => line.trim()).filter(line =>
    line.startsWith(parent + path.sep) && path.resolve(line).startsWith(parent + path.sep) &&
    /^run-[a-z0-9]+$/i.test(path.basename(line))).map(line => path.resolve(line)));
  const evidenceFiles = [...runs].map(run => path.join(run, 'result.json'))
    .filter(file => existsSync(file)).map(file => path.relative(root, file));
  const remaining = new Set(suite.scenarios);
  const required = remaining.size || 1;
  let checks = 0;
  try {
    for (const file of evidenceFiles) {
      const report = readJson(path.join(root, file));
      if (report.passed !== true || !Array.isArray(report.steps) || !report.steps.length ||
          !Array.isArray(report.errors) || report.errors.length !== 0) {
        throw new Error(`${suite.id} 窗口报告未通过 ${file}`);
      }
      if (suite.hosts && (!Array.isArray(report.hosts) || !suite.hosts.every(host => report.hosts.includes(host)) ||
          !Array.isArray(report.requests) || report.requests.length !== 0)) {
        throw new Error(`${suite.id} 缺少双播放器离线验证`);
      }
      remaining.delete(report.scenario);
      checks += report.steps.length;
    }
    if (runs.size !== required || evidenceFiles.length !== required) {
      throw new Error(`${suite.id} 需要 ${required} 份独立窗口报告，发现 ${runs.size} 个目录及 ${evidenceFiles.length} 份报告`);
    }
    if (remaining.size) throw new Error(`${suite.id} 缺少场景 ${[...remaining].join('、')}`);
  } catch (error) {
    error.evidenceFiles = evidenceFiles;
    throw error;
  }
  return { checks, evidence: evidenceFiles[0], ...(required > 1 ? { evidenceFiles } : {}) };
}

// Build, packaging and replay checks have separate proof. Never add their
// file counts, output lines or GUI steps to the number of test cases.
export function analyze(suite, output, evidenceDir) {
  const text = stripVTControlCharacters(output).replaceAll('\r\n', '\n').trim();
  if (suite.type === 'tap') return { cases: tapCounts(text, ['test:documents', 'test:runtime-restore'].includes(suite.id) ? 2 : 1) };
  if (suite.type === 'jest' || suite.type === 'vitest') return { cases: frameworkCounts(text, suite.type === 'jest') };
  if (suite.type === 'native-storage') {
    const report = JSON.parse(text);
    if (report.status === 'passed' && report.passed > 0 && report.cases?.length === report.passed) {
      return { cases: { ...emptyCounts(), passed: report.passed, total: report.passed },
        evidence: path.relative(root, path.join(report.runRoot, 'report.json')) };
    }
  } else if (suite.type === 'patches' || suite.type === 'replay') {
    const name = suite.type === 'patches' ? 'patch-replay-result.json' : suite.id + '.json';
    const report = readJson(path.join(evidenceDir, name));
    if (report.status === 'passed' && report.tests > 0 && report.tests === report.results?.length) {
      return { checks: report.tests, evidence: name, tree: report.replayedTree };
    }
  } else if (suite.type === 'runtime-build') {
    if (/^Verified runtime build: [1-9]\d* engine files/m.test(text)) return {};
  } else if (suite.type === 'verified') {
    if (JSON.parse(text).verified === true) return {};
  } else if (suite.type === 'pack') {
    const report = JSON.parse(text);
    if (report.fileCount > 0 && /^[a-f0-9]{64}$/i.test(report.sha256)) return { packSha256: report.sha256 };
  } else if (suite.type === 'installer') {
    if (/^All [1-9]\d* payload hashes verified/m.test(text) && /^SHA256: [a-f0-9]{64}$/im.test(text)) return {};
  } else if (suite.type === 'windows') {
    return windowResults(suite, text);
  } else if (suite.type === 'standalone') {
    const run = text.match(/^Process smoke report: (.+)$/m)?.[1];
    if (run) {
      const file = path.join(run, 'process-smoke.json');
      const report = readJson(file);
      if (report.profileCreated === true && report.runs?.length === 2 && report.runs.every(entry => entry.rendererLoadedGame === true)) {
        return { checks: 2, evidence: path.relative(root, file) };
      }
    }
  }
  throw new Error(`${suite.id} 没有可核对的成功证据`);
}

export function summarize(rows, manualCount = 0) {
  const suites = { passed: 0, failed: 0, skipped: 0, blocked: 0, 'not-run': 0 };
  const cases = emptyCounts();
  for (const row of rows) {
    suites[row.status]++;
    if (row.cases) addCounts(cases, row.cases);
  }
  const incomplete = suites.skipped + suites['not-run'] + suites.blocked;
  const status = suites.failed ? 'failed' : incomplete || !rows.length ? 'incomplete'
    : manualCount ? 'manual-pending' : 'passed';
  return { status, suites, cases, manualPending: manualCount, exitCode: suites.failed ? 1 : status === 'incomplete' ? 2 : 0 };
}
