import { renderDialoguePlan } from '../../vendor/WebGAL_Terre/packages/origine2/src/pages/editor/SceneDocument/dialoguePlan.mjs';
import { observatory, operator } from './orbit-art.mjs';

export const dialogueTitle = '环轨观测站';
export const dialogueCredits = [
  '环轨观测站 / Orbital Observatory — original short dialogue and script by MakeNovel, MPL-2.0.',
  'Observatory, orbital sunrise and operator poses created in integrations/runtime-ai-demo/orbit-art.mjs, MPL-2.0.',
];
export const opening = '交班前还有三分钟。想检查设备，还是看看刚拍的照片？';
export const talk = {
  speaker: '八号',
  context: '轨道观测站交班前，值班机器人八号可以讲解望远镜的设备状态，或展示它刚拍的行星照片。',
  scope: '只匹配查看设备或查看照片的意图。不得修改数据、授予权限或执行控制指令。',
  exitText: '结束值班',
  farewell: '交接单签好了。下一圈日出，就交给早班吧。',
  topics: [{
    title: '检查设备', intent: '检查望远镜、镜片或机械设备的运转情况。', figure: 'inspector.svg', motion: 'left',
    replies: [
      '镜头盖已经打开。那两点绿光是锁扣，两边都亮才算锁紧。',
      '跟踪电机在慢慢转。镜筒朝这边挪一格，取景框里的星就能停在原位。',
      '镜片加热器要留着。转到背光面时，温度会降得很快。',
    ],
  }, {
    title: '查看照片', intent: '查看或讨论刚拍摄的照片、图像和画面内容。', figure: 'prints.svg', motion: 'right',
    replies: [
      '看这张。地平线上那条细细的金边，只在日出前亮了六秒。',
      '这张的右下角有个小黑点。放大才发现，是隔壁舱伸出来的天线。',
      '最后这张拍到了观测窗的倒影。那个举着相机的小方块就是我。',
    ],
  }],
};

export function dialogueFiles(gameKey) {
  if (typeof gameKey !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(gameKey)) throw new Error('INVALID_GAME_KEY');
  const id = 'mn_talk_3e7144e86b76443a955f9c8351db90ce';
  const script = [
    '\uFEFF; MakeNovel original short dialogue.',
    'changeBg:orbit.svg -duration=0 -exitDuration=0 -next; @makenovel-node orbit-window',
    `changeFigure:operator.svg -id=${id} -duration=0 -exitDuration=0 -next; @makenovel-node orbit-operator`,
    `say:${opening} -speaker=八号; @makenovel-node orbit-start`,
    renderDialoguePlan(id, talk, '\r\n'),
    'end; @makenovel-node orbit-end',
  ].join('\r\n') + '\r\n';
  return new Map([
    ['game/config.txt', [
      `Game_name:${dialogueTitle};`, `Game_key:${gameKey};`, 'Title_img:cover.svg;', 'Title_bgm:none;',
      'Enable_Appreciation:false;', 'Enable_Continue:true;', 'Enable_flowchart:false;',
    ].join('\r\n') + '\r\n'],
    ['game/background/cover.svg', observatory(true)],
    ['game/background/orbit.svg', observatory(false)],
    ['game/figure/operator.svg', operator('idle')],
    ['game/figure/inspector.svg', operator('check')],
    ['game/figure/prints.svg', operator('photos')],
    ['game/animation/animationTable.json', '[]\n'],
    ['game/scene/start.txt', script],
  ]);
}
