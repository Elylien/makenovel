import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { originalFiles, makeToneWav, REPO, UPSTREAM_COMMIT } from '../stage-demo/generate.mjs';
import { assertPlainDirectory, sealGame, verifyGame } from '../game-manifest/manifest.mjs';

const exec = promisify(execFile);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const tones = [
  { path: 'game/bgm/bgm-220.wav', frequency: 220, seconds: 4, gain: 0.12 },
  { path: 'game/vocal/effect-660.wav', frequency: 660, seconds: 4, gain: 0.12 },
  { path: 'game/vocal/voice-440.wav', frequency: 440, seconds: 30, gain: 0.12 },
];

export function audioAcceptanceFiles(gameKey) {
  const base = originalFiles(gameKey);
  const files = new Map();
  for (const name of ['game/background/day.svg', 'game/figure/lin-neutral.svg']) {
    files.set(name, base.get(name).replace('ROUND 6 /', 'AUDIO /'));
  }
  files.set('game/config.txt', [
    'Game_name:MakeNovel 音频验收台;', `Game_key:${gameKey};`, 'Title_img:day.svg;', 'Title_bgm:none;',
    'Enable_Appreciation:false;', 'Enable_Continue:true;', 'Enable_flowchart:false;',
  ].join('\r\n') + '\r\n');
  files.set('game/animation/animationTable.json', '[]\n');
  for (const tone of tones) files.set(tone.path, makeToneWav([tone.frequency], tone.seconds, { gain: tone.gain, beat: tone.seconds }));
  const lines = [
    ['bg', 'changeBg:day.svg -duration=0 -exitDuration=0 -next'],
    ['figure', 'changeFigure:lin-neutral.svg -id=lin -left -duration=0 -exitDuration=0 -next'],
    ['silent', 'say:【A0 静音基线】当前无背景音乐。后续使用低音量合成测试音，不是真人语音。点击进入背景音乐。 -speaker=验收员'],
    ['bgm', 'bgm:bgm-220.wav -volume=40 -enter=0'],
    ['bgm-check', 'say:【A1 背景音乐】220 赫兹低音循环。可在这里保存普通档一；后续静音时读回，应恢复背景音乐。 -speaker=验收员'],
    ['effect', 'playEffect:effect-660.wav -id=diagnostic -volume=40'],
    ['effect-check', 'say:【A2 循环音效】背景低音加上 660 赫兹高音。下一句明确停止该音效，再单独测试语音通道。 -speaker=验收员'],
    ['effect-stop', 'playEffect:none -id=diagnostic'],
    ['bgm-stop-voice', 'bgm:none -enter=0'],
    ['voice', 'say:【A3 语音通道】仅有 440 赫兹测试音，最长三十秒。验证提前打断请先在选项的音频页选择“停止语音”，再重播并于三十秒内推进。“继续语音”会让下一句保留播放。 -speaker=验收员 -vocal=voice-440.wav -volume=40'],
    ['voice-stopped', 'say:【A4 语音推进设置】背景与循环音效已停止。此前选择“停止语音”并提前推进时，语音应停止；选择“继续语音”时，语音可继续到自然结束。推进后再次播放背景音乐。 -speaker=验收员'],
    ['bgm-high', 'bgm:bgm-220.wav -volume=40 -enter=0'],
    ['volume-high', 'say:【A5 音量四十】与下一句比较背景音乐的输出幅度。 -speaker=验收员'],
    ['bgm-low', 'bgm:bgm-220.wav -volume=10 -enter=0'],
    ['volume-low', 'say:【A6 音量十】脚本音量已从四十降为十。可在此快速保存，重启后继续核对低音量背景音乐。 -speaker=验收员'],
    ['bgm-stop', 'bgm:none -enter=0'],
    ['all-stopped', 'say:【A7 全部停止】应恢复静音。可以读取普通档一核对音乐恢复，或继续返回标题。 -speaker=验收员'],
    ['end', 'end'],
  ];
  files.set('game/scene/start.txt', '\uFEFF; Original diagnostic audio fixture; tones are not speech.\r\n' +
    lines.map(([id, line]) => `${line}; preserve @makenovel-node r22-audio-${id}`).join('\r\n') + '\r\n');
  return files;
}

export async function generateAudioAcceptance(output) {
  const root = path.resolve(output);
  await assertPlainDirectory(path.dirname(root));
  try { await fs.lstat(root); throw new Error(`OUTPUT_EXISTS: Refusing to replace existing path: ${root}`); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const gameKey = `makenovel-audio-acceptance-${randomUUID()}`;
  const files = audioAcceptanceFiles(gameKey);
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
  await fs.writeFile(path.join(root, 'ASSET-CREDITS.txt'), `Original PCM16 diagnostic tones and checkpoint prose generated for MakeNovel; original SVG placeholder artwork reused from integrations/stage-demo. No recordings, TTS, remote media or copyrighted music. Project MPL-2.0. Pinned upstream templates: ${UPSTREAM_COMMIT}, MPL-2.0; see WEBGAL-LICENSE.txt. Diagnostic voice-channel tone is not speech or listening-quality acceptance.\n`, { flag: 'wx' });
  await sealGame(root, { init: true });
  const verified = await verifyGame(root);
  const receipt = { schemaVersion: 1, generator: 'integrations/audio-acceptance-demo/generate.mjs', upstreamCommit: UPSTREAM_COMMIT,
    gameKey, projectId: verified.projectId, manifestHash: verified.manifestHash, files: verified.files.length,
    tones: tones.map(tone => ({ ...tone, sha256: hash(files.get(tone.path)) })), sceneSha256: hash(files.get('game/scene/start.txt')),
    limitation: 'Sealed source only. Actual desktop playback, session output, control/restore behavior and human listening are separate evidence.' };
  await fs.writeFile(path.join(root, 'audio-acceptance-receipt.json'), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
  return { output: root, ...receipt };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== '--output') { console.error('Usage: node integrations/audio-acceptance-demo/generate.mjs --output <new-project-path>'); process.exitCode = 1; }
  else generateAudioAcceptance(args[1]).then(result => console.log(JSON.stringify(result, null, 2)))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
