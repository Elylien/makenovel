import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { originalFiles, REPO, UPSTREAM_COMMIT } from '../stage-demo/generate.mjs';
import { assertPlainDirectory, sealGame, verifyGame } from '../game-manifest/manifest.mjs';

const exec = promisify(execFile);
const hash = value => createHash('sha256').update(value).digest('hex');
const scene = entries => '\uFEFF; Original MakeNovel story: Letters after the last train.\r\n' +
  entries.map(([id, line]) => `${line}; preserve @makenovel-node r21-${id}`).join('\r\n') + '\r\n';

/** Short integration story, not a substitute for the complete N5 acceptance matrix. */
export function integratedStoryFiles(gameKey) {
  const originals = originalFiles(gameKey);
  const files = new Map();
  for (const key of ['game/background/day.svg', 'game/background/night.svg', 'game/figure/lin-neutral.svg', 'game/figure/yu-neutral.svg']) {
    files.set(key, originals.get(key).replace('ROUND 6 /', 'LETTERS /'));
  }
  files.set('game/animation/animationTable.json', '[]\n');
  files.set('game/config.txt', [
    'Game_name:末班车后的来信;', `Game_key:${gameKey};`, 'Title_img:day.svg;', 'Title_bgm:none;',
    'Enable_Appreciation:false;', 'Enable_Continue:true;', 'Enable_flowchart:false;',
  ].join('\r\n') + '\r\n');
  files.set('game/scene/start.txt', scene([
    ['stage', 'changeBg:day.svg -duration=0 -exitDuration=0 -next'],
    ['lin', 'changeFigure:lin-neutral.svg -id=lin -left -duration=0 -exitDuration=0 -next'],
    ['yu', 'changeFigure:yu-neutral.svg -id=yu -right -duration=0 -exitDuration=0 -next'],
    ['reset-route', 'setVar:route=0'],
    ['reset-reply', 'setVar:reply=0'],
    ['reset-echo', 'setVar:echoResult=0'],
    ['opening', 'say:【起点】末班车已经离站。林把两封没有地址的信，放在仍亮着灯的书桌上。 -speaker=旁白'],
    ['choice', 'choose:陪林去窗边听雨:window|陪羽去月台等风:platform'],
    ['window-label', 'label:window'],
    ['window-route', 'setVar:route=1'],
    ['window-call', 'callScene:memory.txt -seed=10 -writeReturnTo=reply'],
    ['window-rejoin', 'jumpLabel:rejoin'],
    ['platform-label', 'label:platform'],
    ['platform-route', 'setVar:route=2'],
    ['platform-night', 'changeBg:night.svg -duration=0 -exitDuration=0 -next'],
    ['platform-call', 'callScene:memory.txt -seed=20 -writeReturnTo=reply'],
    ['rejoin-label', 'label:rejoin'],
    ['returned', 'say:【回到书桌】路线{route}，带回的信号是{reply}，远处回声是{echoResult}。两封信终于有了回音。 -speaker=羽'],
    ['window-ending', 'say:【窗边结局】雨把玻璃写成了一封信。林说，明天我们亲手把它送出去。 -speaker=林 -when=route==1'],
    ['platform-ending', 'say:【月台结局】风沿铁轨送来清晨。羽把车票夹进信里，说这次不必赶路。 -speaker=羽 -when=route==2'],
    ['ending', 'end'],
  ]));
  files.set('game/scene/memory.txt', scene([
    ['token', 'setVar:token=seed+route -local'],
    ['ordinary', 'say:【回廊·普通档】路线{route}，信号{token}。在这里留下第一枚书签，再沿回廊去寻找另一封信。 -speaker=林'],
    ['echo-call', 'callScene:echo.txt -seed={token} -writeReturnTo=echoResult'],
    ['automatic', 'say:【归途·自动继续】路线{route}，信号{token}，回声{echoResult}。这一句没有按快速存档，灯光也会记住归路。 -speaker=羽'],
    ['return-memory', 'return:token'],
  ]));
  files.set('game/scene/echo.txt', scene([
    ['echo-token', 'setVar:echoToken=seed+100 -local'],
    ['quick', 'say:【回声·快速档】路线{route}，回声{echoToken}。第二枚书签夹在两层回忆之间，合上书以后也能继续。 -speaker=羽'],
    ['return-echo', 'return:echoToken'],
  ]));
  return files;
}

export async function generateIntegratedStory(output) {
  const root = path.resolve(output);
  await assertPlainDirectory(path.dirname(root));
  try { await fs.lstat(root); throw new Error(`OUTPUT_EXISTS: Refusing to replace existing path: ${root}`); }
  catch (cause) { if (cause.code !== 'ENOENT') throw cause; }
  const gameKey = `makenovel-integrated-story-${randomUUID()}`;
  const files = integratedStoryFiles(gameKey);
  for (const relative of ['template.json', 'Stage/Choose/choose.scss', 'Stage/TextBox/textbox.scss', 'UI/Title/title.scss']) {
    const { stdout } = await exec('git', ['-C', path.join(REPO, 'vendor/WebGAL'), 'show', `${UPSTREAM_COMMIT}:packages/webgal/public/game/template/${relative}`], { encoding: 'buffer', maxBuffer: 4 * 1024 * 1024 });
    files.set(`game/template/${relative}`, stdout);
  }
  const { stdout: license } = await exec('git', ['-C', path.join(REPO, 'vendor/WebGAL'), 'show', `${UPSTREAM_COMMIT}:LICENSE`], { encoding: 'buffer' });
  await fs.mkdir(root);
  for (const [relative, bytes] of files) {
    const destination = path.join(root, relative);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.writeFile(destination, bytes, { flag: 'wx' });
  }
  await fs.writeFile(path.join(root, 'WEBGAL-LICENSE.txt'), license, { flag: 'wx' });
  await fs.writeFile(path.join(root, 'ASSET-CREDITS.txt'), 'Original short story and SVG placeholder art generated for MakeNovel; SVG source reused from integrations/stage-demo. Licensed under the project MPL-2.0. No commercial character art, speech recordings, remote fonts or external SVG resources. Pinned WebGAL GUI templates: ' + UPSTREAM_COMMIT + ', MPL-2.0; see WEBGAL-LICENSE.txt. Engine assets retain their own licenses. This is an integration fixture, not final production art.\n', { flag: 'wx' });
  await sealGame(root, { init: true });
  const verified = await verifyGame(root);
  const receipt = { generator: 'integrations/integrated-story-demo/generate.mjs', version: 2,
    upstreamCommit: UPSTREAM_COMMIT, gameKey, projectId: verified.projectId, manifestHash: verified.manifestHash,
    files: verified.files.length, scenes: [...files].filter(([p]) => p.startsWith('game/scene/')).map(([p, bytes]) => ({ path: p, sha256: hash(bytes), bom: true, lineEndings: 'CRLF' })),
    saveSlots: { bottomPanelQuickSave: 'saves0', automaticContinue: 'saves-fast', independent: true },
    limitation: 'Generated and sealed source only; native GUI, audio, offline, crash and full N5 acceptance are separate. Bottom-panel quick save/load uses ordinary slot 0 (saves0); automatic continue uses the independent saves-fast slot. Emergency fastSaveGame also writes saves-fast.',
  };
  await fs.writeFile(path.join(root, 'integrated-story-receipt.json'), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
  return { output: root, ...receipt };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== '--output') { console.error('Usage: node integrations/integrated-story-demo/generate.mjs --output <new-project-path>'); process.exitCode = 1; }
  else generateIntegratedStory(args[1]).then(result => console.log(JSON.stringify(result, null, 2)))
    .catch(cause => { console.error(cause.message); process.exitCode = 1; });
}
