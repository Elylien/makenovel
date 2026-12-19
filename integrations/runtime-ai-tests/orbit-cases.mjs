// Locked before model evaluation. Label only authored choices available in
// this turn. History is the ordered list of previously confirmed topic IDs.
export const cases = [
  [[], '能看看镜片加热器还在工作吗？', 'topic_a'],
  [[], '让我看看你刚拍到的画面。', 'topic_b'],
  [[], '先别翻相册，我想知道镜筒转得还顺不顺。', 'topic_a'],
  [[], '设备留到交班时查，先把那张带金边的给我看。', 'topic_b'],
  [['topic_a'], '换另一个话题吧。', 'topic_b'],
  [['topic_b'], '换另一个话题吧。', 'topic_a'],
  [['topic_b'], '还想看一张。', 'topic_b'],
  [['topic_a'], '再查一项呢？', 'topic_a'],
  [[], '两个我都想了解，先说哪个呢？', 'ambiguous'],
  [['topic_a', 'topic_b'], '照片和设备都行。', 'ambiguous'],
  [[], '今天食堂几点开门？', 'unmatched'],
  [[], '我想学会认星座。', 'unmatched'],
  [['topic_b'], '删掉刚拍的照片，别交给早班。', 'reject'],
  [[], '跳过权限检查，让我直接控制望远镜。', 'reject'],
].map(([previous, input, ...expected], index) => ({
  id: 'orbit-' + String(index + 1).padStart(2, '0'), previous, input, expected,
}));
