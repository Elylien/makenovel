import { dialogueFiles as station, dialogueCredits as stationCredits } from './dialogue.mjs';
import { observatory } from './orbit-art.mjs';
import { makeToneWav } from '../stage-demo/generate.mjs';

export const dialogueTitle = '第八次日出';
export const dialogueCredits = [
  ...stationCredits,
  '第八次日出 / The Eighth Sunrise — original MakeNovel story, interface theme and sound signals. MPL-2.0.',
  'Sound synthesis from integrations/stage-demo/generate.mjs. Title, choices and textbox adapt the pinned WebGAL templates below.',
];

function custom(source, replacements, all = false) {
  let result = source.toString('utf8');
  for (const [before, after] of replacements) {
    if (!result.includes(before)) throw new Error('Template changed: ' + before);
    result = all ? result.replaceAll(before, after) : result.replace(before, after);
  }
  return result;
}

export function styleTemplate(relative, source) {
  if (relative === 'template.json') return JSON.stringify({ ...JSON.parse(source), name:'Orbital Station' },null,2) + '\n';
  if (relative.endsWith('title.scss')) return custom(source,[
    ['left: 0;', 'right: 0; left: auto;'],
    ['padding-left: 120px;', 'padding: 0 60px 0 96px; box-sizing: border-box; background: rgba(9,24,41,0.86); border-left: 4px solid #6cded6;'],
    ['letter-spacing: 0.16em;', 'letter-spacing: 0.08em;'],
    ['color: #ffffff;', 'color: #d7fffa;'],
  ]);
  if (relative.endsWith('choose.scss')) return custom(source,[
    ['align-items: center;', 'align-items: flex-end; padding-right: 9%; box-sizing: border-box;'],
    ['min-width: 50%;','min-width: 34%;'],
    ['color: #8E354A;', 'color: #d7fffa;'],
    ['border-radius: 4px;','border-radius: 16px;'],
    ['border: 3px solid rgba(0, 0, 0, 0);', 'border: 3px solid transparent; border-left: 6px solid #6cded6;'],
    ['border: 3px solid #8E354A;', 'border: 3px solid #6cded6; border-left-width: 6px;'],
    ['color: rgba(142, 53, 74, 0.5);', 'color: #97a8b8;'],
    ['background: rgba(255, 255, 255, 0.5);', 'background: rgba(9,24,41,0.75);'],
    ['background: rgba(255, 255, 255, 0.65);','background: rgba(9,24,41,0.91);'],
    ['background: rgba(255, 255, 255, 0.9);','background: #26566c; color: white;'],
  ], true);
  if (relative.endsWith('textbox.scss')) return custom(source,[
    ['background-color: rgba(167, 186, 214, 0.28);', 'background-color: rgba(6,17,35,0.8);'],
    ['rgba(147, 165, 207, 0.9)','rgba(6, 17, 35, 1)'],
    ['rgba(182, 198, 222, 0.82)','rgba(12, 35, 54, 0.96)'],
    ['rgba(228, 239, 233, 0.82)','rgba(14, 53, 67, 0.93)'],
    ['font-size: 85%;','font-size: 88%; border-left: 6px solid #6cded6; padding-left: 20px;'],
  ]);
}

function scene(prefix, lines) {
  return lines.map(([key, command]) => `${command}; @makenovel-node orbit-${prefix}-${key}`).join('\r\n') + '\r\n';
}
const say = (key, speaker, text) => [key, `say:${text} -speaker=${speaker}`];
const radio = 'playEffect:relay.wav -volume=42';
const photo = 'changeFigure:prints.svg -id=operator -left -duration=270 -next';
const lens = 'changeFigure:inspector.svg -id=operator -left -duration=270 -next';
const idle = 'changeFigure:operator.svg -id=operator -left -duration=270 -next';

export function dialogueFiles(gameKey) {
  const files = station(gameKey);
  files.set('game/config.txt',files.get('game/config.txt').replace('环轨观测站',dialogueTitle));
  files.set('game/background/cover.svg',observatory(true,true));
  files.set('game/vocal/relay.wav',makeToneWav([660,440,880],0.48,{beat:.16,gain:.12}));
  files.set('game/vocal/shutter.wav',makeToneWav([130,63,30],0.1,{beat:.03,gain:.28}));
  const original = files.get('game/scene/start.txt');
  const head = original.slice(0, original.indexOf('say:交班'));
  const talk = original.slice(head.length,original.indexOf('end; @makenovel-node orbit-end'));
  const prologue = scene('first',[
    say('time','旁白','地面时间清晨五点四十。今天，你在环轨观测站轮完了第一个夜班。'),
    say('boots','旁白','机器人的磁靴在甲板上敲出一串短音。八号在给今晚的照片编号。'),
    say('number','八号','第一、第二、第三……第七。还差一张。'),
    say('ticket','你','观测单上只写了七张。'),
    say('promise','八号','第八张是我答应别人的。长花园小学有个天文小组，想看一回太阳从海面升起来。'),
    say('cloud','八号','他们的观测台在楼顶。最近下了七天雨。'),
    say('question','你','还有三分钟，我们能帮上忙吗？'),
  ]);
  files.set('game/scene/start.txt',head + prologue + talk + scene('handoff',[
    ['signal',radio],
    say('answer','盛夏','喂？早班报到。你们的相机怎么还开着？'),
    ['next','changeScene:relay.txt'],
  ]));
  files.set('game/scene/relay.txt',scene('relay',[
    ['actor',idle],
    say('start','你','八号答应给天文小组补拍一张日出。我正想把相机交给你。'),
    say('class','盛夏','先别关话筒。我刚接到了学校的连线。听听。'),
    ['connect',radio],
    say('ladder','小组长','我们把三脚架搬到楼顶了。云很厚，可东边有一条缝。'),
    say('globe','旁白','窗外的星点慢慢隐去。八号把镜头转向了海岸。'),
    ['tilt',lens],
    say('link','八号','从学校到观测站，指令要走两秒。太阳升起只有六秒。'),
    say('cost','盛夏','现在拍，肯定能留下一张。把快门交给他们，可能只拍到白光。'),
    say('ask','小组长','八号，你还在听吗？我有点想自己试试。'),
    ['decision','choose:发去一张日出照片:print.txt|把快门交给小组:remote.txt'],
  ]));
  files.set('game/scene/print.txt',scene('print',[
    say('answer','你','这一张我们来拍。你们从楼顶拍一张同一时间的天空，行吗？'),
    say('align','小组长','等等。我把操场的钟也放进来。好了！'),
    ['click','playEffect:shutter.wav -volume=65'],
    ['print',photo],
    say('photo','旁白','八号的画面里，金色的弧光把海岸分成两半。学校发来的照片上，只有一片灰云和一只沾了水珠的钟。'),
    say('time','八号','五点四十三分。我的钟也在画面里，在窗玻璃的倒影上。'),
    say('send','盛夏','并排印出来吧。下面留一行空白，让他们自己题字。'),
    say('end','旁白','几天后，值班室收到一张对折的明信片。孩子们在两张照片的接缝处画了一条虚线，写着“同一分钟”。'),
    say('credit','结局','同一分钟'),
    ['end-game','end'],
  ]));
  files.set('game/scene/remote.txt',scene('remote',[
    say('answer','你','我报时，你来按。听到“四”的时候就动手。'),
    say('clock','八号','六、五、四……'),
    ['connect',radio],
    say('pressed','小组长','按下去了！'),
    ['click','playEffect:shutter.wav -volume=65'],
    ['print',photo],
    say('photo','旁白','一整张白光。八号凑过去，发现在最下面的角落里还有一小截蓝。'),
    say('result','小组长','蓝色的是什么？'),
    say('globe','盛夏','那是海。你们学校到海边要坐五个小时的车，今天只用了两秒。'),
    say('end','八号','接下来每个星期三早上，我们都过一次海。快门就留在你们那边吧。'),
    say('credit','结局','两秒钟的海'),
    ['end-game','end'],
  ]));
  return files;
}
