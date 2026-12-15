# 七项修复与后续排查

2026-12-11，Windows，基线为 `main` 的 `4f1c44f`。本轮改动在源码工作区。上次验证过的 Windows 包对应[九项修复](WORKTREE_REVIEW_FIXES.md)。

## 七项修复

| 入口 | 新行为 | 修复前的复现 |
| --- | --- | --- |
| 素材删除 | 对自带引擎作品扫描根标题页、声明的样式表及其导入和响应式图片候选。预览会列出使用位置，提交时重新检查。 | [标题页删图](../../.scratch/review-4f1c44f-20261211/asset-results.json) |
| 立绘方案 | 替换或删除立绘时列出使用这张图的校准方案名。有引用时可审阅替换，禁止删除。 | [校准方案](../../.scratch/review-4f1c44f-20261211/asset-results.json) |
| 玩家存档 | 游戏使用合法变量名 `prototype` 后，备份能通过同版本导入并恢复原值。覆盖存储中的变量表及返回目标。 | [备份与恢复对照](../../.scratch/review-player-state-4f1c44f/result.jsonl) |
| 原路径配音交付 | 发单、核对和交付在返回或发布前复查场景版本、场景目录与作者库。发现采集期间的改稿就要求重新核对，并清理本次暂存输出。 | [过期台词](../../.scratch/voice-review-1451b0ab/result.json) |
| 配音版生成 | 含多个 `-vocal` 的对白会标出歧义并排除在可绑定项之外，其他已核准台词可继续生成。 | [默认选择导致整批失败](../../.scratch/voice-review-1451b0ab/result.json) |
| 路线回归 | 保存并核对尚未返回的各层场景、局部变量及返回值目标。旧用例继续按原先记录比较，作者可在重跑后采用新预期。 | [父场景票价变化](../../.scratch/review-4f1c44f-20261211/root-probe-result.json) |
| 剧本搜索 | 工作台的上一页、下一页都沿用上次查找的版本。命中总数碰巧相同也能检测到版本变化。CLI 可传 `--search-revision`。 | [52 条命中漏显示第 51 条](../../.scratch/review-4f1c44f-20261211/root-probe-result.json) |

## 新复现的问题

| 入口 | 复现与用户影响 |
| --- | --- |
| 双窗口收藏 | 旧探针用共享临时文件和替代锁，在两次成功后只读到“离站”。后续核对发现它跳过了生产宿主的互斥。真实 Electron 中两条收藏均落盘，但已打开的另一窗口没有刷新。[原探针](../../.scratch/review-seven-followup-20261211/player/result.json) · [真实双窗口复核及修复](REVIEW_SIX_FOLLOWUP.md) |
| 提案与素材删除 | 向待提交的提案插入 `changeBg:room.svg;`。在资源检查通过、写场景之前，另一操作通过正常 API 预览并删除了这张尚未被剧本引用的图。两边都成功；重新检查作品，背景图状态为 `missing`。探针使用临时作品、生产提案和 Terre 文件服务，回收站替换为隔离目录。[实测结果](../../.scratch/review-seven-followup-20261211/author/result.json) |
| 玩家仅跳过已读 | 玩家读过 `day1/start.txt` 后，首次进入 `day2/start.txt` 的同一行被记为已读，实际快进回调推进了一句。改用不同的文件名首次进入，已读为假。探针执行了切换场景、已读判断和快进回调。[玩家实测](../../.scratch/review-seven-followup-20261211/player/result.json) |
| 标题图文件名 | 作者 API 接受导入 `夜景#2.png`、设为标题并保存。Chrome 读取播放器生成的地址时，只请求了 `夜景`，收到 404；将 `#` 编为 `%23` 后，同一文件返回 200，显示宽度为 11 像素。[标题图对照](../../.scratch/review-seven-followup-20261211/title/result.json) |
| 配音格式 | Chrome 能解码 0.2 秒的 Ogg Opus，配音交接核准并导出了同一文件。把它交给素材工作台的导入服务，返回 422，同一作者库导入对照 WAV 成功。[录音与导入记录](../../.scratch/review-seven-followup-20261211/audio/result.json) |
| 作品检查 | `changeScene:chapters/../ending.txt;` 的目标位于同一作品的场景目录内。静态检查报 `INVALID_SCENE_TARGET`，实际路线执行到达该文件并显示“完成”。[检查与试走对照](../../.scratch/review-seven-followup-20261211/author/result.json) |

当时尚待实测的中文备份大小问题已在后续用真实文件复现并修复。[256 MiB 边界实测](REVIEW_SIX_FOLLOWUP.md#中文备份)

## 验证范围

八组定向测试共 284 项通过。工作台和路线用例库 58 项，作者接口和路线执行 81 项，CLI 搜索 1 项，配音 32 项，存档导入与兼容 80 项，Terre 素材 API 32 项。Terre 首次直接启动 Jest，加载 ESM 依赖时中止，执行了 0 项；随后用项目的兼容入口运行同一文件，32 项全部通过。[逐项结果与文件摘要](local/review-seven-20261211/regression/summary.json)

Terre 的 33 份、WebGAL 的 18 份补丁都与工作树相符且通过反向检查。[Terre 检查](local/review-seven-20261211/patches/terre.log) · [WebGAL 检查](local/review-seven-20261211/patches/webgal.log)

未跑全量测试、重建 Windows 安装包或进行整套原生 Studio 验收。
