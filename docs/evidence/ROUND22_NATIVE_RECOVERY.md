# 第二十二轮：真实中文输入、音频输出与故障恢复

日期：2026-11-01。编辑器、程序内预览及独立游戏播放器继续使用程序窗口。本记录区分实际原生操作、数字音频测量、自动测试和未覆盖边界。原始截图、JSON、日志保留在忽略目录 `docs/evidence/local/round22/`；它们不是公开发行附件。

**本轮有限验收已完成。** 真实中文候选输入、草稿硬崩溃恢复、独立播放器 A0–A7 数字音频、两种语音推进选项、静音/音量、强制退出后的普通/快速档恢复，以及备份有效/损坏校验均取得原生证据。0.0.22 修复包已验证事务死锁恢复、后端丢失后完整退出、同目录重启与整个 Studio 强退后的作品库锁恢复。原始失败试次保留，不把这些有限路径称为所有故障均可恢复。

## 隔离现场与来源

- 原生编辑验证使用已存在的 `MakeNovel Studio 20261030-142354-3c701d`，版本 `0.0.21`。本轮源码修复不会自动进入这个旧包。
- 本轮作者目录 `.local/round22-author`，Studio 页面数据目录 `.local/round22-desktop`，服务 origin `http://127.0.0.1:3011`。这些 origin 用于程序内部服务，不改变独立程序交付要求。
- IME 与恢复使用隔离作品 `ime-recovery`。本轮仅在测试副本上提交“你”“好”等验收内容。
- 音频来源 `.local/round22-author/games/makenovel-round22-audio`；独立播放器数据 `.local/round22-player`。原作、历史验收目录及私有资料的开始摘要见 `preservation-before.json`；最终[摘要比较](local/round22/preservation-after.json)为 509 项全部一致，私有输入继续不被 Git 跟踪。
- PID 仅是本轮历史证据。恢复工作时重新识别进程、执行文件和端口，不复用旧 PID 执行控制操作。

## 真实中文输入与作者草稿恢复

| 检查 | 已有证据与结果 | 边界 |
| --- | --- | --- |
| 源码编辑器组合输入 | [源码候选窗](local/round22/ime-source-composing.png)显示原生中文候选条；界面提示“正在输入，请先完成候选文字”，保存按钮禁用 | 是系统输入法候选过程，不是粘贴中文或合成 composition 事件 |
| 组合期间保存快捷键 | [组合期间磁盘记录](local/round22/ime-composing-disk.json)记录按保存快捷键后源码仍为组合前内容，SHA256 `74B8279060CCCDB8A95367569E7FFC44756A3E05437BB419F1DE628F747AE51F` | 结论限本次组合与快捷键路径 |
| 源码提交及取消组合 | [保存核验](local/round22/ime-source-saved.json)的 `exactExpected=true`、`bomPreserved=true`、`addedBytes=3`，对应最终只新增一个“你”；[保存界面](local/round22/ime-source-saved.png) | 没有宣称穷举所有输入法、候选方式与快捷键 |
| 图形对白输入 | [图形编辑候选窗](local/round22/ime-graph-composing.png)显示真实中文组合；[崩溃前未保存草稿](local/round22/ime-graph-unsaved-before-crash.png)记录待恢复内容 | 本次对白框路径已操作，其他字段不自动视为验证 |
| 主程序硬退出后的恢复副本 | [硬退出前会话](local/round22/author-hard-crash-session.json)记录 Studio 与后端归属；重开后[恢复副本列表](local/round22/author-recovery-copy-after-crash.png)出现本地草稿，可手动恢复 | 恢复发生于同一隔离作者目录及页面数据目录，不等于跨机器迁移 |
| 恢复先进入草稿，再明确保存 | [恢复前磁盘记录](local/round22/author-recovery-disk-before-save.json)确认恢复到草稿后磁盘仍未改变；[恢复草稿界面](local/round22/author-recovered-draft-before-save.png)与[保存后核验](local/round22/author-recovered-saved.json)确认提交后精确包含源码“你”和对白“好”，BOM 保留 | 不把本地恢复副本自动覆盖磁盘；保存后 SHA256 为 `6A65831BCEC8B36461F54A251974EAF5FF689C2B6411339D7537F9B9EC667339` |

本次中文提交、取消与恢复的精确字节记录支持以上具体流程。不同输入法、候选翻页、复杂选区替换、输入法中途崩溃以及所有图形字段仍不能凭这次结果一并标为通过。

## 原生后端丢失及退出缺陷

旧包会话见 [backend-loss-session.json](local/round22/backend-loss-session.json)：Studio 主进程 `8200`，本轮归属后端 `37544`。只终止该后端后，程序显示[“编辑服务已停止”提示](local/round22/backend-loss-warning.png)，[编辑界面仍保留](local/round22/backend-loss-editor-retained.png)。对应错误及堆栈保存在 `studio-after-hard-crash-stderr.log`。

负责人实际观察到：确认提示、关闭最后一个主窗口后，超过 30 秒仍有主进程及 GPU/网络辅助进程，没有 renderer、没有 3011 监听，随后启动被仍存活的旧实例挡住。**旧包的这一恢复退出路径失败，不能写为通过。** 后续 0.0.22 修复包已按对应路径完成原生复测，结果单列如下。

源码修复位于 [`desktop/quit-lifecycle.cjs`](../../desktop/quit-lifecycle.cjs)及 [`desktop/main.cjs`](../../desktop/main.cjs)。后端已退出时，`stop()` 的 Promise 会立即完成；原逻辑在其微任务中再次 `app.quit()`，可能在原生 `will-quit` 调用返回前重入。Electron 的 `Browser::Quit` 在退出标记已设置时直接返回，取消 `will-quit` 的标记复位发生在通知回调返回之后。这与本次现象一致；修复包的对应原生复测已确认后端丢失后能够完整退出。[Electron 官方实现](https://raw.githubusercontent.com/electron/electron/main/shell/browser/browser.cc)

新控制器仍在 `will-quit` 才开始清理，不在用户可能取消关闭的 `before-quit` 阶段停止服务；停止后端及释放作品库锁后，用 `setImmediate` 在下一轮事件循环再次退出。清理进行中重复退出仍被拦住，避免提前略过后端停止。针对性测试还覆盖没有后端、同步/异步清理错误与释放异常。实际子进程测试确实启动本地 HTTP 服务，再通过夹具专用 IPC 自行退出 `23`，确认端口释放后，最终退出调用必须晚于 Promise 微任务。

退出修复后首次桌面完整测试 **51/51**，其中针对性 **11 项已包含在 51 项内**。证据见 [首次完整日志](local/round22/test-desktop-after-quit-fix.log)、[针对性日志](local/round22/test-desktop-quit-recovery.log)、[修复报告](local/round22/desktop-quit-fix-report.json)。随后作品库锁并发修复后的桌面完整日志更新为 **63/63**，见 [当前完整日志](local/round22/test-desktop-after-profile-fix.log)，不能将旧 51 项再加一次。

作品库锁保持同步 `acquireProfileLock(profileRoot) → release` 接口与原 JSON 兼容标记，使用独立 claim 目录互斥后再回收旧 marker，避免两个恢复者先后读到旧 owner 后误删对方的新锁。修复在 `desktop/profile-lock.cjs`；进程崩溃、并发接手、未知版本和 marker 发布中断由真实独立进程测试覆盖。完整临时 JSON 经 fsync 后通过硬链接独占发布兼容 marker，避免发布到一半形成无法识别的永久锁；不支持硬链接的文件系统明确拒绝启动。旧损坏/未知 marker、活 PID 或可能的 PID 重用保守拒绝。源码与两个 0.0.22 包的对应关系已逐文件核对。

## 写入事务崩溃恢复：实现与自动证据

本轮检查发现旧文本事务锁是无 owner 的空文件。写入者在持锁时崩溃，会留下无法自动确认归属的锁，后续写入一直 `WRITE_LOCKED`。

生产修复在 `vendor/WebGAL_Terre/packages/terre2/src/Modules/webgal-fs/text-file-transaction.ts`：采用 PID＋UUID 的独立 claim 与 choosing/ticket 仲裁；确认进程不存在的 claim 才可回收，活进程、访问拒绝、PID 重用可能性、旧无 owner 锁及完整未知格式均保守拒绝。未知文件和崩溃遗留临时文件保留诊断，不把它们静默当作已提交内容。

最终 [fault-recovery 日志](local/round22/test-fault-recovery.log)为 **15/15**，使用真实文件系统及独立进程，涵盖 rename 前崩溃保留原文、rename 后保留提交、并发回收仲裁、正在发布的 claim、活 owner、claim 发布中断、旧未知锁、未知版本完整记录、PID 复用边界以及真实 Windows 只读失败后重试。补充验证 Windows 删除占用的有界重试、活 owner 不回收和释放失败时 `committed:true` 准确反映磁盘已提交。本段登记自动故障注入；后续包内模块中断与原生保存、程序强退重启另见下节，不把两者混作同一测试。

修复登记为 `0015-crash-safe-scene-write-locks.patch`（SHA256 `74b363ab6437b454d324e625fbbcdfc11b338686ab29470adbc5f8082d987b78`）和 `0016-windows-claim-io-retry.patch`（SHA256 `1f72bae2f724c42acbe393fa8ec219daa99231b6d44888a6893b4bd36525d710`）。[补丁检查](local/round22/patch-terre-check.log)为 16/16；[独立干净树重放](local/round22/terre-independent-replay.json)从锁定提交 `cf73dd58535d3ef15bddf0852adee153fa92d7da`重放全部 16 份补丁，重放树与开发树同为 `b7265592850826e800325f3009ecaba160d991d6`。逆序恢复干净 base，两个真实 index 字节不变。运行时仍为原有 7 份补丁。

原直接 Jest 调用出现 2 套加载 `trash` 的 ESM 失败、1 套 20 项通过，保留于 `test-text-file-transaction.log`。随后使用项目既有兼容 runner，**3 套 44/44 通过**，见 [兼容运行日志](local/round22/test-text-file-transaction-compatible.log)。这是测试加载配置差异，不能把前者误写为已修复的产品运行错误。实际成功命令：

```powershell
node integrations/terre-tests/run.cjs --no-cache --runTestsByPath src/Modules/webgal-fs/text-file-transaction.spec.ts src/Modules/webgal-fs/text-snapshot-api.spec.ts src/Modules/scene-document/scene-write-validation.spec.ts
```

## 0.0.22 包内故障与原生复验

首个修复候选为 `.local/desktop-packages/MakeNovel Studio 20261101-203403-e5af5f`，[来源核对](local/round22/desktop-package-correspondence.json)确认 17 个桌面文件与当前源码相同、编辑器 404 项来源/255 项输出与收据相符，包内依赖导入未越出包目录。其收据 SHA256 为 `59d5b013115dc7408ab5f2731e9379a9a137c46d0d108cf9fccca3700486bb50`。以下事务和后端故障复验使用这个候选。

- [包内事务中断](local/round22/packaged-before-rename-crash.json)由该包 Node 加载实际已构建事务模块，在 rename 前退出 88。进程 22404 已死，但 claim 和临时文件留下，原场景仍为 `6A65831BCEC8B36461F54A251974EAF5FF689C2B6411339D7537F9B9EC667339`，见[中断后磁盘](local/round22/packaged-crash-before-native-save.json)。这是明确的模块故障注入，不声称人工正好在 GUI 提交的瞬间终止进程。
- 随后原生编辑器再次显示[真实候选状态](local/round22/fixed-studio-ime-composing.png)，[组合期间 Ctrl+S](local/round22/fixed-studio-ime-save-blocked.json)未改磁盘。焦点切换后字母 `w` 被原样提交；[实际保存结果](local/round22/packaged-crash-native-save-result.json)诚实记录只增加 1 字节 `w`，不冒称提交中文“我”。BOM 保留、死 owner claim 自动清除、未提交探针不进入源码、旧临时文件继续保留，保存后 SHA256 为 `782AC8BD5CF867BC6F843FFA19B2D6D9691F7A5C9B66E80F566D74E5EB6324C3`。
- [后端丢失会话](local/round22/fixed-backend-loss-session.json)确认主进程 36728 及其包内后端 38880。只终止后端后，[停止提示](local/round22/fixed-backend-loss-warning.png)与[保留界面](local/round22/fixed-backend-loss-retained.png)均出现；原生 Alt+F4 关闭后，[现场记录](local/round22/fixed-backend-loss-after-native-close.json)确认该包相关进程、3011 监听、作品库 marker 和 claim 全为零，场景摘要不变。旧包残留缺陷的对应路径在新代码上通过。

最终目录为 **[MakeNovel Studio 20261101-205112-cc61fa](<../../.local/desktop-packages/MakeNovel Studio 20261101-205112-cc61fa/MakeNovel.exe>)**，包含冻结后的桌面指南；[最终来源核对](local/round22/desktop-final-correspondence.json)确认 36,289 个内容文件（另加收据）、17 个桌面来源与编辑器/运行时收据相符。收据 SHA256 为 `f56506f80b1b66abce26f972d215743071c045a7cd6ed8d8f3aa367cf6df245b`。[两个候选的完整差异](local/round22/desktop-candidate-diff.json)确认文件集合相同，仅使用指南与收据不同，23,993 个可执行/编译文件无变化。原生结果按实际执行目录分别登记。[全部原生操作后的最终包复核](local/round22/verify-desktop-after-native.log)再次通过，36,289 个内容文件仍与收据一致。

最终包从同一隔离目录[正常重开](local/round22/final-studio-reopened-after-backend-loss.png)。[强退前记录](local/round22/final-studio-before-profile-crash.json)保存主进程 38168 的 marker 与 claim；终止整个进程树后，[死 owner 现场](local/round22/final-studio-dead-profile-lock.json)确认 3011 无监听且旧标记尚存。再次启动最终包后，[恢复结果](local/round22/final-studio-profile-lock-recovered.json)确认旧 claim 已移除，新主进程 6616 成为唯一 owner，源码摘要不变；[实际源码窗口](local/round22/final-studio-source-after-profile-crash.png)仍显示已保存的“你w”和对白“好”。最后正常 Alt+F4 后，[最终现场](local/round22/final-native-process-state.json)确认相关 MakeNovel/WebGAL/包内 Node 进程以及 3000/3001/3011 监听均为零，marker 不存在、claim 为零，场景摘要仍不变。

以上分别覆盖死事务 owner、后端先退出和整个 Studio 强退的有限路径。没有模拟电源中断、真实 IndexedDB 损坏、文件系统崩坏、任意外部写入者或所有崩溃时点；未知旧锁继续保守保留。

## 独立播放器音频：来源与测量

[`integrations/audio-acceptance-demo/generate.mjs`](../../integrations/audio-acceptance-demo/generate.mjs)生成原创、确定性的低增益 PCM16 WAV：BGM 220 Hz、循环 SE 660 Hz、语音通道 440 Hz。语音素材是测试音，不是真人录音或 TTS。生成器拒绝覆盖现有路径，并给每次生成分配独立作品及玩家身份。

来源收据见 [audio-source-receipt.json](local/round22/audio-source-receipt.json)：projectId `af115601-14fe-4980-984a-4e4810376b42`，manifestHash `30450734140f093b4dadfa4bc04a29f6087f70b21ebf4d10fd80cdb2cf8068db`，12 项内容清单。WAV 字节、频率、低增益、不为空白、真实 parser 资源引用、停止 ID 配对、身份及防覆盖验证 **6/6**；现有音频生命周期 **23/23**。后者采用媒体/DOM 边界替身，不能替代本节的真实播放器输出。

导出目录 `.local/exports/MakeNovel Round22 Audio 20261101-200639-a3512f`，导出日志确认 reviewed runtime 25 文件、作品验证 13 文件和 ASAR SHA256 `d1d0c54f132d1a03a95954e79940bef5bdd1a2fe219f930151dba1fc5cc61ff8`，见 [导出日志](local/round22/audio-export.log)。[首次启动记录](local/round22/player-first-launch.json)明确执行该目录的 `WebGAL.exe`，工作目录为 TEMP，独立玩家数据目录 `.local/round22-player`。

测量工具 [`Read-AudioSessionMeter.ps1`](../../integrations/audio-acceptance-demo/Read-AudioSessionMeter.ps1)和 [`SessionMeter.cs`](../../integrations/audio-acceptance-demo/SessionMeter.cs)只读取指定 PID 的 Windows Core Audio 输出会话标量：数字峰值、会话状态、会话/端点音量及静音状态。没有录音、麦克风、原始音频缓冲区采集、UI 控制或音量设置调用。

下列 JSON 每项含 20 次读数，采样间隔参数 100 ms。会话 `instanceId` 指向本次导出的 `WebGAL.exe`，`processAttribution=single-process`，不是系统提示音；每次重启后重新绑定实际进程，不沿用旧 PID。会话音量为 1、端点音量为 0.14，均未静音，读取错误为 0。

| 检查点 | 数字峰值范围 | 状态与当前结论 | 原始记录 |
| --- | --- | --- | --- |
| A0 静音基线 | 0 | inactive；本次基线输出为零 | [A0](local/round22/audio-A0-silent.json)、[界面](local/round22/audio-A0.png) |
| A1 BGM 脚本音量 40 | 0.012000676–0.012001044 | active；确认非零输出 | [A1](local/round22/audio-A1-bgm.json)、[界面](local/round22/audio-A1.png) |
| A2 BGM＋循环 SE | 0.059176024–0.0591802 | active；两路叠加时输出增加，与实现音量系数相容 | [A2](local/round22/audio-A2-bgm-effect.json) |
| A3 单独语音通道 | 0.04800166–0.04800167 | active；语音测试音期间非零输出 | [A3](local/round22/audio-A3-voice.json) |
| 早期 A4 停音终态 | 0 | inactive；距离前次 A3 采样已超过 30 秒，不能排除自然播放结束，不能证明提前打断 | [A4](local/round22/audio-A4-voice-stop.json) |
| 默认“继续语音”：A3→A4 | 前后均约 0.04800165–0.04800167 | 15,391 ms 时推进，推进后仍 active；全部后续采样早于 30 秒自然结束，符合继续设置 | [推进前](local/round22/audio-A3-before-immediate-advance.json)、[推进后](local/round22/audio-A4-after-immediate-advance.json)、[动作时长](local/round22/voice-interrupt-final-action.json) |
| 选择“停止语音”：A3→A4 | 约 0.04800165–0.04800167→0 | 14,482 ms 时推进，20 次 active 转为 20 次 inactive/零；全部后续采样早于自然结束 | [推进前](local/round22/audio-A3-stop-final.json)、[推进后](local/round22/audio-A4-stop-final.json)、[动作时长](local/round22/voice-stop-final-action.json)、[原生设置](local/round22/audio-settings-stop-voice.png)、[停音界面](local/round22/audio-A4-stop-final.png) |
| A5→A6 BGM 40→10 | A5 0.012001039–0.012001044；A6 0.003000168–0.003000261 | 同会话非零峰值约降为四分之一，与脚本比例相容 | [A5](local/round22/audio-A5-volume40.json)、[A6](local/round22/audio-A6-volume10.json) |
| A6 主音量归零后恢复 | 归零时 0；恢复后 0.003000169–0.0030002606 | 原生选项滑条 0→100，保持 active，输出归零后恢复 | [归零](local/round22/audio-A6-main-volume-zero.json)、[恢复](local/round22/audio-A6-main-volume-restored.json)、[滑条](local/round22/audio-main-restored.png) |
| A7 全部停止 | 0 | inactive；所有输出停止 | [A7](local/round22/audio-A7-all-stop.json)、[界面](local/round22/audio-A7.png) |
| 强制退出后普通槽一恢复 BGM | 0.0088655–0.012001044 | A7 静音时读取崩溃前普通槽一，回到 A1，BGM 恢复至原峰值 | [读档测量](local/round22/audio-A1-ordinary-load-after-crash.json)、[界面](local/round22/audio-A1-ordinary-after-crash.png) |
| 强制退出后继续快速档 | 0.0030002599–0.003000261 | A6 手动快速保存后终止整个播放器进程树；新进程“继续游戏”回到 A6，保持低音量 | [硬退出](local/round22/player-hard-crash.json)、[重启](local/round22/player-after-crash-launch.json)、[测量](local/round22/audio-A6-after-hard-crash-continue.json)、[界面](local/round22/audio-A6-after-crash.png) |

语音推进的默认选项是“继续语音”，推进到 A4 并不必然打断。生成器原有文字预期已改为先选择“停止语音”且在 30 秒内推进；正在运行的封存场景字节没有改动。两次早期动作分别耗时 68,577 ms 和 45,158 ms，超过素材长度，原始 `voice-interrupt-action.json`、`voice-stop-option-action.json`继续保留，机器汇总将其排除出提前打断的通过证据。

A2 峰值更高的解释来自当前源码，而非预设测试应通过：`playEffect.ts` 将主音量、SE 通道音量和脚本 `-volume` 三项相乘；`AudioContainer.tsx` 对 BGM 同样乘以主音量、BGM 通道音量和脚本音量。默认选项为主音量 100、BGM 25、SE 100、语音 100。因此相同 `-volume=40` 时，BGM 预计约 `0.12 × 1 × 0.25 × 0.4 = 0.012`，SE 预计约 `0.12 × 1 × 1 × 0.4 = 0.048`。两路叠加的瞬时峰值上界约 0.060，本次 0.05918 与此相容；未发现忽略 SE 脚本音量的代码。总峰值无法独立反解每一路的用户设置，若实际设置变更，必须以界面或对应状态证据重新解释。

Core Audio 峰值是数字流证据，不是人耳听感，也不单独证明扬声器、耳机接线、音色、无杂音或真人配音质量。Microsoft 文档说明输出端点峰值可能位于端点音量衰减之前，因此不能用 14% 系统端点音量直接再乘以上表峰值解释读数。[Microsoft 峰值接口说明](https://learn.microsoft.com/en-us/windows/win32/api/endpointvolume/nn-endpointvolume-iaudiometerinformation)

[机器汇总](local/round22/native-audio-validation-summary.json)验证 **16 个检查点、320 次读数**，脚本 40→10 实测幅比 `0.2499996158666569`；同时断言两种语音选项的推进与全部后续采样早于 30 秒自然结束。初始/强退重启音频进程分别为 `21764`/`40256`，继续语音和停止语音复测分别绑定 `39620`/`10164`；所有采样都针对本轮确切导出程序，错误为零。播放器最终正常关闭后该包相关进程为零，[全部原生会话后的最终复核](local/round22/player-package-final.json)确认 81 个文件全部不变。

## 独立播放器备份保护

原生程序“导出完整备份”经系统保存对话框保存为 `native-player-backup.json`。随后选取隔离的截断 JSON，程序[拒绝校验](local/round22/player-backup-invalid-rejected.png)，显示当前玩家数据未更改；再次选择实际导出文件，[校验通过](local/round22/player-backup-valid.png)。这条操作只校验文件，没有将外部数据导入活动存档。

再次由原生程序导出 `native-player-backup-after-validation.json`，[结构对照](local/round22/native-backup-validation-comparison.json)确认 4 项当前记录及 1 项保留副本与校验前逐项完全一致。备份的 `projectId` 为本轮音频作品身份；原始记录只在本地证据目录保留。此处证明备份导出、有效/损坏文件校验及不改动玩家记录；**活动存储恢复导入 API 尚未实现**，不把校验成功称为备份导入恢复成功。

## 本轮自动验证快照

| 入口 | 当前成功结果 | 证据范围 |
| --- | --- | --- |
| save-storage | 35/35 | 存储适配与失败边界；`test-save-storage.log` |
| save-backup | 36/36 | 备份捕获、校验与原记录保护；`test-save-backup.log` |
| save-initialization | 16/16 | 初始化和存储降级边界；`test-save-initialization.log` |
| runtime-restore | 83/83＋4/4，共 87 | 同一入口两段测试；`test-runtime-restore.log` |
| save-compatibility | 42/42 | 存档兼容校验；`test-save-compatibility.log` |
| save-ui | 12/12 | 保存界面边界；`test-save-ui.log` |
| author-input | 21/21 | 作者输入契约；`test-author-input.log` |
| source-input | 12/12 | 源码输入边界；`test-source-input.log` |
| graph-input | 132/132 | 图形输入边界；`test-graph-input.log` |
| documents | 66/66＋3/3，共 69 | 同一入口两段文档测试；`test-documents.log` |
| audio-lifecycle | 23/23 | 生产音频模块、媒体/DOM 边界替身；`test-audio-lifecycle.log` |
| audio-acceptance-demo | 6/6 | 原创音频字节、真实 parser、身份及封存；`test-audio-acceptance-demo-final.log` |
| desktop | 63/63 | 退出与作品库锁最终修复；`test-desktop-after-profile-fix.log` |
| desktop-packaging | 10/10 | 桌面包来源/收据与拒绝边界；`test-desktop-packaging.log` |
| text-file-transaction 等兼容 Jest | 44/44，3 套 | 实际事务、快照及写入校验；`test-text-file-transaction-compatible.log` |
| fault-recovery | 15/15 | 真实独立进程/文件系统；`test-fault-recovery.log` |

以上 **16 个唯一测试入口合计 623/623**，不包括 320 次音频采样、原生操作或补丁核验。不把针对性子集重复加到完整测试总数，不沿用旧轮次未重跑测试，也不把这些自动测试计为新版桌面 GUI 通过。`save-compatibility` 首次运行与 runtime 构建重叠，因 parser 暂不可用而加载失败；初始日志 `test-save-compatibility-initial-build-race.log` 保留，构建恢复后 42/42。

## 收尾与剩余边界

[最终聚合断言](local/round22/final-acceptance-summary.json)复核音频时长/读数、包内事务精确字节、唯一新 owner、最终进程与监听为零、原作保留及包来源。它只汇总已有证据，不新增 GUI 通过项。本轮已完成当前代码回归、16 份 Terre 补丁独立重放、两端构建与目录包来源核对、真实中文候选、数字音频及两种语音选项、程序强退后的有限恢复、后端退出缺陷的修复包复验，以及备份校验前后不改记录的检查。原有资料与作品的 509 项摘要全部一致，私有输入不被 Git 跟踪；未知锁、事务崩溃临时文件和失败试次保留诊断，不作为成功作品交付。

尚未验收的是所有输入法/焦点组合、人耳与物理设备听感、物理断电或真实 IndexedDB 损坏、跨机器/跨版本恢复、干净机器与全机断网、完整 G1/G2 和全部 AT；备份写回活动存储的导入 API 仍未实现。本轮已可由工具和实际程序完成的部分不再笼统留给用户验证。
