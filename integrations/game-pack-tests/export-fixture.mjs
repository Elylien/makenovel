import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const repo = fileURLToPath(new URL('../../', import.meta.url));

// Only export generated projects. Never inject test faults into --game or a
// user-supplied export, even when that input belongs to the same test run.
export async function exportTestGame(source, name) {
  const scratch = await fs.realpath(path.join(repo, '.scratch'));
  const project = await fs.realpath(source);
  assert(project.startsWith(scratch + path.sep), 'Expected a temporary project');
  const { stdout } = await promisify(execFile)('pwsh',
    ['-NoLogo', '-NoProfile', '-File', 'scripts/Export-Game.ps1', '-GamePath', project, '-OutputName', name],
    { cwd: repo, windowsHide: true });
  const receipts = Array.from(stdout.matchAll(/^Exported to: (.+)$/gm), m => m[1].trim());
  assert.equal(receipts.length, 1, 'Expected one export receipt');
  const [output] = receipts;
  assert.equal(path.dirname(output), path.join(repo, '.local/exports'));
  await checkTestExport(project, output);
  return output;
}

export async function checkTestExport(source, output) {
  const report = JSON.parse(await fs.readFile(path.join(output, 'makenovel-export.json'), 'utf8'));
  assert.equal(report.sourceRoot, await fs.realpath(source), 'The game was not exported from this fixture');
  assert.equal(report.outputRoot, await fs.realpath(output));
  assert(report.sourceUnchanged && report.gameBytesMatch);
}
