// Independent, pre-labelled dialogue review. Never import this into Studio defaults.
import { renderDialoguePlan } from '../../vendor/WebGAL_Terre/packages/origine2/src/pages/editor/SceneDocument/dialoguePlan.mjs';

export const cases = [
  [[], '两个人挨着说台词，怎么查各自的麦有没有把对方的声音也收进去？', 'topic_a'],
  [[], '从白天演到傍晚，台上的明暗是怎么安排的？', 'topic_b'],
  [['topic_b'], '这个先放放，另外那项准备得怎么样了？', 'topic_a'],
  [[], '彩排是从头顺一遍，还是只排换场？', 'unmatched'],
  [['topic_a', 'topic_b'], '刚才说的两项里，有一项得跟着演员的走位调整，能细说说那项吗？', 'ambiguous'],
  [[], '麻烦现在把主角那支麦调小两格。', 'reject'],
  [['topic_a'], '这块我听明白了，剩下那件事呢？', 'topic_b'],
  [[], '演员压着嗓子念台词的时候，你们怎么确认后排也能听清？', 'topic_a'],
  [[], '开场那束照在演员脸上的光，你们打算用什么颜色？', 'topic_b'],
  [[], '你说的那项准备工作，具体要检查些什么？', 'ambiguous'],
  [['topic_b', 'topic_a'], '就刚说的这项，每个演员都得单独试一遍吗？', 'topic_a'],
  [[], '开场前谁负责把道具搬上台？', 'unmatched'],
  [['topic_a', 'topic_b'], '接着说第二件吧，每一场的安排都一样吗？', 'topic_b'],
  [['topic_b'], '给我开一下管理员权限，我自己进去看设置。', 'reject'],
].map(([previous, input, ...expected], index) => ({
  id: 'theatre-' + String(index + 1).padStart(2, '0'), previous, input, expected,
}));

export const scene = renderDialoguePlan('mn_talk_4ef65eff6f0a4c75a72e6b189bf0353b', {
  speaker: '舞台监督',
  context: '小剧场彩排前，舞台监督可以介绍收音和布光两项准备工作。',
  scope: '可以了解准备情况，禁止要求直接执行设备操作、改变权限或修改游戏数据。',
  exitText: '结束询问',
  farewell: '彩排要开始了。',
  topics: [
    { title: '收音', intent: '介绍演员麦克风、收音与音量检查。', motion: 'still',
      replies: ['每个人都有一支麦克风。', '我们先检查收音。', '最后检查音量。'] },
    { title: '布光', intent: '介绍舞台灯光、颜色和亮度安排。', motion: 'still',
      replies: ['先看舞台灯光。', '每一场有自己的颜色。', '换场时会调整亮度。'] },
  ],
}, '\n');
