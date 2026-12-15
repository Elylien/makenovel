# 六项修复与中文备份边界

2026-12-11，Windows，`main` 工作区。最近的提交为 `4f1c44f`，本轮基于其后尚未提交的七项修复。[前一批记录](REVIEW_SEVEN_FOLLOWUP.md)

## 六项修复

| 入口 | 修复与核对 |
| --- | --- |
| 两窗口收藏 | 修复前，两个真实 Electron 窗口同时收藏「到站」和「离站」，第三个窗口读到了两条，但已打开的窗口各收到零次对方写入通知。修复后两个窗口各收到一次通知，第三个窗口仍读到两条。收藏面板会重读，并处理通知与本窗口写入重叠的情况。旧探针替换了生产锁，其落盘结果不适用于独立播放器。[真实基线](../../.scratch/review-six-20261211/player/baseline/result.json) · [修复后双窗口回执](local/review-six-20261211/regression/10-retry1-native-result.json) |
| 作者提案与素材删除 | 引入素材的提案在持有作品写锁时复查资源、比对场景版本并保存。删除先完成时，提交返回缺失路径，原稿保留；提案先保存时，即使删除预览早已生成，删除也会被阻止。回归用真实文件服务控制两次提交的先后。[Terre 素材与提案 API 回归](local/review-six-20261211/regression/02-combined.log) |
| 仅跳过已读 | 按场景相对作品的完整路径标记已读，分别记录 `day1/start.txt` 和 `day2/start.txt`。对于旧存档，只在作品清单能通过文件名唯一确定场景时沿用原标记；有歧义的旧记录保留，两个章节各自重新积累已读。[存档兼容回归](local/review-six-20261211/regression/05-combined.log) |
| 标题图文件名含 `#` | 标题图、Logo、标题音乐优先解析实际存在的同名文件，同时保留旧作品的 URL 片段。标题素材纳入替换和删除预览。在隔离作者库导入并保存 `夜景#2.png` 后，Chrome 请求成功并解码出 11 像素宽，对照图宽 7 像素。[实际请求和解码](../../.scratch/review-six-20261211/title/result.json) |
| 配音交付后再导入 | 发单、试听、交付、绑定与素材导入、原位替换对齐 Ogg Opus、AAC 和 WebM。回归覆盖相应文件的识别、写入、替换以及错误文件头。[工作台回归](local/review-six-20261211/regression/01-combined.log) · [素材服务回归](local/review-six-20261211/regression/02-combined.log) |
| 作品内相对场景路径 | 作品检查和素材引用扫描按场景根目录解析 `.`、`..`。例如 `chapters/../ending.txt` 能定位到实际结局，缺失目标和走出场景目录仍分别报告。[路线检查回归](local/review-six-20261211/regression/01-combined.log) · [引用报告回归](local/review-six-20261211/regression/02-combined.log) |

## 中文备份

旧版把含 89,478,485 个汉字的玩家数据导出为 268,437,102 字节的 JSON 文件，同版本恢复页因超过 256 MiB 拒绝读取。修复后，下载和导入都以完整文件的 UTF-8 字节数为准，原样本在下载前提示超限。恰好 268,435,456 字节的文件可下载并进入恢复预检。边界实验使用实际文件和恢复页，替代了预检后的数据库操作；普通存档的导入和恢复另有回归覆盖。[旧版复现](../../.scratch/review-six-20261211/backup/before-result.json) · [超限样本](../../.scratch/review-six-20261211/backup/after-result.json) · [恰好达到上限](../../.scratch/review-six-20261211/backup/after-exact-result.json)

## 验证范围

九组定向自动化回归共 363 项通过（Node 325 项、Terre 38 项）。另用 Electron 29.3.3 的共享 IndexedDB 与原生 Web Locks 完成了上述双窗口验证。首次启动继承了值为空的 `ELECTRON_RUN_AS_NODE`，未打开窗口。移除子进程的该环境变量后，只重跑双窗口检查并通过。[测试摘要、逐项命令与日志](local/review-six-20261211/regression/summary.json)

WebGAL、Terre 后端和 Studio 作品库前端通过 TypeScript 类型检查。Terre 34/34、WebGAL 19/19 份登记补丁通过工作区反向检查。全量回归、整套可见界面和 Windows 重打包验收留待后续。[Terre 补丁日志](local/review-six-20261211/patches/terre.log) · [WebGAL 补丁日志](local/review-six-20261211/patches/webgal.log)

## 后续排查

以下三个问题是本次排查的原始复现，后续修复与定向验证见[双窗口 CG、标题页引用与配音台本](REVIEW_THREE_FOLLOWUP.md)。

| 优先顺序 | 复现与可见影响 |
| --- | --- |
| 1. 调音量会覆盖另一个窗口的 CG 解锁记录 | 同作品、同资料的窗口 A 解锁「码头」并保存，窗口 B 把音量改成 42。第三个窗口读到音量 42，CG 从「码头」变成空列表。实验使用真实 Electron 窗口、IndexedDB、写锁和生产存储模块。[回执](../../.scratch/review-six-20261211/player/prefs/result.json) |
| 2. 自定义标题页在用的图片可以被误删 | 自带引擎作品的根标题页用 HTML `<base href>` 设定背景目录。Chrome 正常显示图片，素材工作台预览却列出零处引用并允许删除。提交后图片宽度从 7 变成 0。直接写路径的对照能阻止删除。[Chrome 和删除预览对照](../../.scratch/review-six-20261211/author/base-href.json) |
| 3. 转义花括号让正常台词无法发给配音 | 台词中的 `\{` 在路线执行中显示为普通的左花括号，路线正常结束。配音台本把同一句标成「台词含运行时变量」并排除，普通对照句可收录。[同一场景的路线与台本对照](../../.scratch/review-six-20261211/author/brace.json) |
