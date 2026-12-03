import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { originalFiles, REPO, UPSTREAM_COMMIT } from '../stage-demo/generate.mjs';
import { assertPlainDirectory, sealGame, verifyGame } from '../game-manifest/manifest.mjs';

const exec = promisify(execFile);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const STORY_TITLE = '灯亮以前';
export const STORY_SLUG = 'before-the-light';
export const AUTHOR_EDITS = Object.freeze([
  Object.freeze({ path: 'game/scene/start.txt', nodeId: 'r28-opening-anchor', speaker: '林',
    before: '等灯亮了，我们就走。', after: '等这盏灯亮起来，我们再决定怎样告别。' }),
  Object.freeze({ path: 'game/scene/结局/寄出的明天.txt', nodeId: 'r28-send-last', speaker: '旁白',
    before: '【寄出的明天】她们踏上了去海边的车。', after: '【寄出的明天】车窗亮起时，那封信已经先她们一步抵达明天。' }),
  Object.freeze({ path: 'game/scene/结局/留下的灯.txt', nodeId: 'r28-stay-last', speaker: '旁白',
    before: '【留下的灯】她们并肩走出车站。', after: '【留下的灯】门在身后轻轻合上，留给后来者的那盏灯没有熄灭。' }),
]);
export const ROUTE_CASES = Object.freeze([1, 2].flatMap(first => [1, 2].map(second => Object.freeze({
  choices: Object.freeze([first, second]),
  firstChoiceCheckpoint: first === 1 ? '原来我等的不是车，是有人说一句可以。' : '记得一座车站，不必永远站在原地。',
  endingPath: `game/scene/结局/${second === 1 ? '寄出的明天' : '留下的灯'}.txt`,
  endingTitle: second === 1 ? '寄出的明天' : '留下的灯',
  dialogueCount: 13,
}))));

const scene = entries => '\uFEFF; MakeNovel original short story draft: Before the Light.\r\n' +
  entries.map(([id, line]) => `${line}; @makenovel-node r28-${id}`).join('\r\n') + '\r\n';
const svg = body => `<svg xmlns="http://www.w3.org/2000/svg" width="2560" height="1440" viewBox="0 0 2560 1440">${body}</svg>\n`;
function stationArt(mode) {
  const dawn = mode === 'dawn', warm = mode === 'warm';
  const sky = dawn ? '#e7c6af' : '#263e54', wall = warm ? '#334a47' : '#56636b';
  const light = warm ? '#fff0bb' : '#e8d6ad';
  return svg(`<rect width="2560" height="1440" fill="${wall}"/>
<rect x="80" y="120" width="2400" height="760" rx="20" fill="#233b47"/>
<rect x="110" y="150" width="2340" height="700" fill="${sky}"/>
<path d="M110 610 Q480 540 840 610 T1600 600 T2450 580 L2450 850 L110 850Z" fill="${dawn ? '#8eaaa8' : '#345967'}"/>
<path d="M110 696 Q650 650 1190 700 T2450 680" fill="none" stroke="#c2d5cf" stroke-opacity=".35" stroke-width="9"/>
<circle cx="${dawn ? 2100 : 1980}" cy="${dawn ? 400 : 315}" r="${dawn ? 95 : 62}" fill="${dawn ? '#ffedc6' : '#d4dccf'}"/>
<path d="M700 150 V850 M1280 150 V850 M1860 150 V850" stroke="#233b47" stroke-width="24"/>
<rect y="880" width="2560" height="560" fill="${warm ? '#78745d' : '#7f8585'}"/>
<path d="M0 1040 H2560 M0 1220 H2560 M320 880 L80 1440 M910 880 L810 1440 M1620 880 L1730 1440 M2230 880 L2480 1440" stroke="#c5c2ad" stroke-opacity=".35" stroke-width="5"/>
<rect x="510" y="710" width="1540" height="75" rx="12" fill="#b59768"/>
<path d="M570 785 V1010 M1980 785 V1010" stroke="#3a4b4d" stroke-width="30"/>
<path d="M1020 38 H1540 L1500 90 H1060Z" fill="#283d42"/>
<rect x="1080" y="85" width="400" height="25" rx="12" fill="${light}"/>
${warm ? '<path d="M1080 110 L760 880 H1800 L1480 110Z" fill="#ffe7a1" opacity=".08"/>' : ''}
<rect x="1040" y="200" width="480" height="140" rx="12" fill="#f1e8d0"/>
<text x="1280" y="260" text-anchor="middle" font-family="sans-serif" font-size="36" letter-spacing="6" fill="#304b4d">BEFORE THE LIGHT</text>
<text x="1280" y="306" text-anchor="middle" font-family="sans-serif" font-size="24" letter-spacing="8" fill="#657575">SEASIDE STATION</text>
<rect x="2060" y="655" width="135" height="190" rx="9" fill="#987754"/>
<rect x="2080" y="695" width="95" height="16" rx="4" fill="#324847"/>
<path d="M2090 750 H2165 M2090 770 H2140" stroke="#e1cf9e" stroke-width="5"/>`);
}

/** A complete generated draft, with three explicitly separate later GUI edits. */
export function shortStoryFiles(gameKey) {
  if (typeof gameKey !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(gameKey)) throw new Error('INVALID_GAME_KEY');
  const originals = originalFiles(gameKey);
  const files = new Map([
    ['game/config.txt', [`Game_name:${STORY_TITLE};`, `Game_key:${gameKey};`, 'Title_img:station-twilight.svg;',
      'Title_bgm:none;', 'Enable_Appreciation:false;', 'Enable_Continue:true;', 'Enable_flowchart:false;'].join('\r\n') + '\r\n'],
    ['game/animation/animationTable.json', '[]\n'],
    ['game/background/station-twilight.svg', stationArt('twilight')],
    ['game/background/platform-dawn.svg', stationArt('dawn')],
    ['game/background/waiting-light.svg', stationArt('warm')],
  ]);
  for (const name of ['lin-neutral.svg', 'yu-neutral.svg']) files.set(`game/figure/${name}`, originals.get(`game/figure/${name}`));
  const stage = (prefix, background) => [
    [`${prefix}-background`, `changeBg:${background} -duration=0 -exitDuration=0 -next`],
    [`${prefix}-figure-lin`, 'changeFigure:lin-neutral.svg -id=lin -left -duration=0 -exitDuration=0 -next'],
    [`${prefix}-figure-yu`, 'changeFigure:yu-neutral.svg -id=yu -right -duration=0 -exitDuration=0 -next'],
  ];
  files.set('game/scene/start.txt', scene([
    ...stage('open', 'station-twilight.svg'),
    ['opening', 'say:这是海边小站最后一个营业的夜晚。林在失物抽屉里，找到一张没有寄出的明信片。 -speaker=旁白'],
    ['postcard', 'say:收信人是明天的我。可我把它放在这里，放了整整一年。 -speaker=林'],
    ['waiting', 'say:邮车还没来。信可以再晚一点。 -speaker=羽'],
    ['opening-anchor', `say:${AUTHOR_EDITS[0].before} -speaker=林`],
    ['first-choice', 'choose:读出明信片上的话:read_letter|先听林把话说完:listen_first'],
    ['read-label', 'label:read_letter'],
    ['read-words', 'say:你写的是，等我不再害怕离开，就去看看海。 -speaker=羽'],
    ['read-answer', 'say:原来我等的不是车，是有人说一句可以。 -speaker=林'],
    ['read-merge', 'jumpLabel:reply'],
    ['listen-label', 'label:listen_first'],
    ['listen-words', 'say:我总怕一走，这里就再没有人记得。 -speaker=林'],
    ['listen-answer', 'say:记得一座车站，不必永远站在原地。 -speaker=羽'],
    ['reply-label', 'label:reply'],
    ['arrival', 'say:站外传来邮车的铃声。林翻过明信片，在空白处慢慢写下回信。 -speaker=旁白'],
    ['reply-address', 'say:收信人还是明天的你，对吗？ -speaker=羽'],
    ['reply-text', 'say:我写的是，今天，有人陪我等到了灯亮。 -speaker=林'],
    ['ending-choice', 'choose:把回信寄向明天:结局/寄出的明天.txt|把回信留在候车室:结局/留下的灯.txt'],
  ]));
  files.set(AUTHOR_EDITS[1].path, scene([
    ...stage('send', 'platform-dawn.svg'),
    ['send-opening', 'say:邮袋合拢时，天边正露出一线亮色。林把空下来的信封留在口袋里。 -speaker=旁白'],
    ['send-lin', 'say:这一次，我没有把明天折回抽屉。 -speaker=林'],
    ['send-yu', 'say:那就把第一站，留给海边。 -speaker=羽'],
    ['send-last', `say:${AUTHOR_EDITS[1].before} -speaker=旁白`],
    ['send-end', 'end'],
  ]));
  files.set(AUTHOR_EDITS[2].path, scene([
    ...stage('stay', 'waiting-light.svg'),
    ['stay-opening', 'say:林把回信放进候车室的留言盒，在封口画了一盏灯。 -speaker=旁白'],
    ['stay-lin', 'say:留给下一个舍不得离开的人。 -speaker=林'],
    ['stay-yu', 'say:那我们一起走，灯替我们留下。 -speaker=羽'],
    ['stay-last', `say:${AUTHOR_EDITS[2].before} -speaker=旁白`],
    ['stay-end', 'end'],
  ]));
  return files;
}

async function prepareParent(directory) {
  let existing = directory;
  while (true) {
    try { await fs.lstat(existing); break; }
    catch (error) { if (error.code !== 'ENOENT') throw error; existing = path.dirname(existing); }
  }
  await assertPlainDirectory(existing);
  await fs.mkdir(directory, { recursive: true });
  await assertPlainDirectory(directory);
}

export async function generateShortStory(output) {
  const root = path.resolve(output);
  try { await fs.lstat(root); throw new Error(`OUTPUT_EXISTS: Refusing to replace existing path: ${root}`); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const gameKey = `makenovel-short-story-${randomUUID()}`;
  const files = shortStoryFiles(gameKey);
  // Read locked template bytes before creating the destination, never copy an old authored work.
  for (const relative of ['template.json', 'Stage/Choose/choose.scss', 'Stage/TextBox/textbox.scss', 'UI/Title/title.scss']) {
    const { stdout } = await exec('git', ['-C', path.join(REPO, 'vendor/WebGAL'), 'show', `${UPSTREAM_COMMIT}:packages/webgal/public/game/template/${relative}`], { encoding: 'buffer', maxBuffer: 4 * 1024 * 1024 });
    files.set(`game/template/${relative}`, stdout);
  }
  const { stdout: license } = await exec('git', ['-C', path.join(REPO, 'vendor/WebGAL'), 'show', `${UPSTREAM_COMMIT}:LICENSE`], { encoding: 'buffer' });
  await prepareParent(path.dirname(root));
  await fs.mkdir(root);
  for (const [relative, bytes] of files) {
    const filename = path.join(root, relative);
    await fs.mkdir(path.dirname(filename), { recursive: true });
    await fs.writeFile(filename, bytes, { flag: 'wx' });
  }
  await fs.writeFile(path.join(root, 'WEBGAL-LICENSE.txt'), license, { flag: 'wx' });
  await fs.writeFile(path.join(root, 'ASSET-CREDITS.txt'), [
    '灯亮以前 / Before the Light — original MakeNovel short-story draft.',
    'Story, dialogue, and three SVG station backgrounds: programmatically authored in integrations/short-story-demo/generate.mjs; project MPL-2.0.',
    'Lin and Yu SVG figures: exact generated bytes reused from integrations/stage-demo/generate.mjs; original programmatic project placeholders, MPL-2.0. Not hand-drawn or newly created in the GUI.',
    `GUI templates: pinned WebGAL ${UPSTREAM_COMMIT}, MPL-2.0; see WEBGAL-LICENSE.txt. Engine assets retain their own licenses.`,
    'No external images, remote SVG resources, music, voice recording, or synthesized speech is included. Sound is intentionally absent.',
    'This generator prepares a complete initial draft. Subsequent GUI revision, F6 preview, sealing, GUI export and independent-player acceptance require separate evidence.',
  ].join('\n') + '\n', { flag: 'wx' });
  await sealGame(root, { init: true });
  const verified = await verifyGame(root);
  const receipt = {
    schemaVersion: 1, generator: 'integrations/short-story-demo/generate.mjs', generatedAt: new Date().toISOString(),
    title: STORY_TITLE, slug: STORY_SLUG, output: root, gameKey, projectId: verified.projectId, manifestHash: verified.manifestHash,
    upstreamCommit: UPSTREAM_COMMIT, sealedGameFiles: verified.files.length,
    sceneCount: 3, choiceCount: 2, endingCount: 2, uniqueDialogues: 19,
    preparedFiles: [...files].map(([filename, bytes]) => ({ path: filename, bytes: Buffer.byteLength(bytes), sha256: hash(bytes),
      origin: filename.startsWith('game/figure/') ? 'stage-demo original programmatic figure; exact generated bytes'
        : filename.startsWith('game/template/') ? `pinned WebGAL ${UPSTREAM_COMMIT}` : 'new short-story original generated draft' })),
    authorEdits: AUTHOR_EDITS, routeCases: ROUTE_CASES,
    sourceGenerators: await Promise.all([fileURLToPath(import.meta.url), path.join(REPO, 'integrations/stage-demo/generate.mjs')].map(async file => ({ path: path.relative(REPO, file).replaceAll('\\', '/'), sha256: hash(await fs.readFile(file)) }))),
    boundaries: ['Prepared source is generated, not GUI-created from scratch.', 'Only later observed GUI revisions count as native authorship.',
      'Initial seal describes draft bytes only; GUI edits require explicit resealing.', 'No old author work or player profile used.',
      'Generation and seal are not route execution, visual, sound, IME or package acceptance.'],
  };
  await fs.writeFile(path.join(root, 'short-story-receipt.json'), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
  return receipt;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== '--output' || !args[1]) { console.error('Usage: node integrations/short-story-demo/generate.mjs --output <new-project-path>'); process.exitCode = 1; }
  else generateShortStory(args[1]).then(result => console.log(JSON.stringify(result, null, 2)))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
