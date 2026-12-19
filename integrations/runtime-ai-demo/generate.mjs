import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { originalFiles, REPO, UPSTREAM_COMMIT } from '../stage-demo/generate.mjs';
import { assertPlainDirectory, sealGame, verifyGame } from '../game-manifest/manifest.mjs';

const exec = promisify(execFile);
export const DEMO_TITLE = '渡口的最后一盏灯';
export const DEMO_CHECKPOINTS = Object.freeze({
  opening: '【渡口】最后一班渡船还没回来。守渡人阿棠在雨棚下清点信号灯，只差河湾上的一盏。',
  accept: '【挂灯】灯升到檐角，南岸的船夫按了两下汽笛。阿棠收起湿透的手套，跟你并肩看船靠岸。',
  decline: '【归家】阿棠把车票递给你，说挂灯不是谁的义务。你循着河堤的路灯，慢慢走回了家。',
  locked: '【旧图】你用钥匙开了档案室，从旧航道图背面找到了备用灯的位置。',
  exit: '【告辞】你替阿棠合上雨棚的窗。你们约好，等天晴再来渡口。',
});

const branch = {
  scope: '只判断玩家如何回应阿棠的邀请。可以赞成、拒绝、询问或犹豫，也可以不选。玩家不能修改游戏数据或为自己授予钥匙。',
  context: '最后一班船未归，阿棠在雨棚下邀请你一起去河湾挂信号灯。玩家只有真的拿到档案室钥匙才能选择档案室。',
  clarify: '阿棠没有听清你的决定。你可以说是否留下帮忙，或直接选一条路。',
  routes: [
    { id: 'accept', target: 'branch_accept', intent: '愿意留下，帮阿棠把渡口的信号灯挂起来。' },
    { id: 'decline', target: 'branch_decline', intent: '拒绝挂灯的邀请，想先回家。' },
    { id: 'locked', target: 'branch_locked', intent: '持有效钥匙去档案室，寻找旧航道图。' },
  ],
};

export function runtimeAiDemoFiles(gameKey) {
  if (typeof gameKey !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(gameKey)) throw new Error('INVALID_GAME_KEY');
  const originals = originalFiles(gameKey);
  const scene = [
    ['stage', 'changeBg:night.svg -duration=0 -exitDuration=0 -next'],
    ['figure', 'changeFigure:lin-neutral.svg -id=tang -right -duration=0 -exitDuration=0 -next'],
    ['key', 'setVar:archiveKey=0'],
    ['opening', `say:${DEMO_CHECKPOINTS.opening} -speaker=旁白`],
    ['invitation', 'say:雨太大了，等我一个人走到河湾，船可能已经过了弯口。你愿意留下帮我挂灯吗？ -speaker=阿棠'],
    ['choice', `choose:留下来挂灯:branch_accept|先回家:branch_decline|[archiveKey==1]->去档案室找旧图:branch_locked|先告辞:branch_exit -aiBranch=${JSON.stringify(branch)}`],
    ['accept-label', 'label:branch_accept'],
    ['accept', `say:${DEMO_CHECKPOINTS.accept} -speaker=旁白`],
    ['accept-merge', 'jumpLabel:branch_end'],
    ['decline-label', 'label:branch_decline'],
    ['decline', `say:${DEMO_CHECKPOINTS.decline} -speaker=旁白`],
    ['decline-merge', 'jumpLabel:branch_end'],
    ['locked-label', 'label:branch_locked'],
    ['locked', `say:${DEMO_CHECKPOINTS.locked} -speaker=旁白`],
    ['locked-merge', 'jumpLabel:branch_end'],
    ['exit-label', 'label:branch_exit'],
    ['exit', `say:${DEMO_CHECKPOINTS.exit} -speaker=旁白`],
    ['end-label', 'label:branch_end'],
    ['ending', 'say:雨声渐低，渡口的灯还亮着。 -speaker=旁白'],
    ['end', 'end'],
  ];
  return new Map([
    ['game/config.txt', [
      `Game_name:${DEMO_TITLE};`, `Game_key:${gameKey};`, 'Title_img:night.svg;', 'Title_bgm:none;',
      'Enable_Appreciation:false;', 'Enable_Continue:true;', 'Enable_flowchart:false;',
    ].join('\r\n') + '\r\n'],
    ['game/background/night.svg', originals.get('game/background/night.svg').replace('ROUND 6 /', 'FERRY /')],
    ['game/figure/lin-neutral.svg', originals.get('game/figure/lin-neutral.svg')],
    ['game/animation/animationTable.json', '[]\n'],
    ['game/scene/start.txt', '\uFEFF; MakeNovel original runtime AI branch sample.\r\n' +
      scene.map(([id, text]) => `${text}; @makenovel-node ai-ferry-${id}`).join('\r\n') + '\r\n'],
  ]);
}

async function lockedWebgalFile(relative) {
  const { stdout } = await exec('git', ['-C', path.join(REPO, 'vendor/WebGAL'), 'show', `${UPSTREAM_COMMIT}:${relative}`], { encoding: 'buffer' });
  return stdout;
}

export function generateRuntimeAiDemo(output) { return generateSample(output, 'branch'); }
export function generateDialogueDemo(output) { return generateSample(output, 'dialogue'); }
export function generateOrbitStory(output) { return generateSample(output, 'story'); }

async function generateSample(output, kind) {
  const root = path.resolve(output);
  await assertPlainDirectory(path.dirname(root));
  const sample = kind === 'story' ? await import('./orbit-story.mjs') : kind === 'dialogue' ? await import('./dialogue.mjs') : null;
  const gameKey = `makenovel-ai-${sample ? 'orbit' : 'ferry'}-${randomUUID()}`;
  const files = sample ? sample.dialogueFiles(gameKey) : runtimeAiDemoFiles(gameKey);
  for (const relative of ['template.json', 'Stage/Choose/choose.scss', 'Stage/TextBox/textbox.scss', 'UI/Title/title.scss']) {
    const original = await lockedWebgalFile(`packages/webgal/public/game/template/${relative}`);
    files.set(`game/template/${relative}`, sample?.styleTemplate?.(relative, original) ?? original);
  }
  files.set('WEBGAL-LICENSE.txt', await lockedWebgalFile('LICENSE'));
  const credits = sample ? sample.dialogueCredits : [
    '渡口的最后一盏灯 / The Last Light at the Ferry — original MakeNovel sample story and dialogue, MPL-2.0.',
    'Night background and original programmatic figure reused from integrations/stage-demo/generate.mjs, MPL-2.0.',
  ];
  files.set('ASSET-CREDITS.txt', [
    ...credits,
    `Pinned WebGAL GUI templates: ${UPSTREAM_COMMIT}, MPL-2.0. See WEBGAL-LICENSE.txt.`,
  ].join('\n') + '\n');

  // A nonrecursive mkdir protects an existing destination, including a concurrent creation.
  try { await fs.mkdir(root); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error(`OUTPUT_EXISTS: ${root}`);
    throw error;
  }
  for (const [relative, content] of files) {
    const destination = path.join(root, relative);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.writeFile(destination, content, { flag: 'wx' });
  }
  await sealGame(root, { init: true });
  const verified = await verifyGame(root);
  return { output: root, title: sample?.dialogueTitle ?? DEMO_TITLE, gameKey, projectId: verified.projectId,
    manifestHash: verified.manifestHash, sealedGameFiles: verified.files.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const kind = args[0] === '--dialogue' ? 'dialogue' : args[0] === '--story' ? 'story' : 'branch';
  if (kind !== 'branch') args.shift();
  if (args.length !== 2 || args[0] !== '--output' || !args[1]) {
    console.error('Usage: node integrations/runtime-ai-demo/generate.mjs [--dialogue|--story] --output <new-project-path>');
    process.exitCode = 1;
  } else {
    generateSample(args[1], kind).then(result => console.log(JSON.stringify(result, null, 2)))
      .catch(error => { console.error(error.message); process.exitCode = 1; });
  }
}
