# 第二十八轮：输入稿保留、路线执行与完整短篇

日期：2026-11-05（Asia/Shanghai）。根仓与桌面版本 **0.0.28**。本轮实现工作台本机输入稿、固定导航与可读提案摘要，并加入使用生产运行时的有界路线执行；准备了完整原创短篇《灯亮以前》，用于检验改稿到独立玩家的作者流程。五个正式自动入口 **220/220**、两条补丁链和 runtime → editor → Studio 构建已通过。正式 Studio 实际完成输入稿保留、三处对白改稿、路线面板操作、F6 完整一线、重新封存与 GUI 导出；包内 CLI 对真实服务走完四个选择组合。独立玩家两条完整结局均实际通过并正常退出，包、作者来源和 **2918** 项既有资料终检通过。本轮有界作者流程完成，未验证范围保留在文末。

## 已实现的工作台行为

对白输入和待插入语句按工作区身份、作品、场景、节点、输入种类与保存修订分别记录到本机。切换上下文后可以恢复同一版本输入，包括空白稿；其他版本的输入只作为旧稿展示，由作者核对后明确采用或删除，不覆盖当前已保存源码。准备提案不写入作品，仍需审阅、校验和明确提交。

提交成功后按提案实际引用的输入稿及 token 清理；稍后输入的不同稿和其他节点记录保留。每次写前重新读取已有记录。损坏、无法识别、容量满或持久化失败时保留已有记录并显示警告，当前输入留在窗口，不淘汰旧稿。当前限制为 256 项、总序列化 524,288 个 UTF-16 字符、单稿 65,536 字符；这些边界不是无限备份或系统故障恢复保证，也没有跨安装目录迁移或多窗口并发承诺。自动测试覆盖存储与 DOM/IPC 宿主情形，真正关闭重开后的表现按下文原生证据单独登记。

作品/场景与标签导航固定在工作区顶部；提案增加面向作者的变更摘要，仍保留完整差异及高级数据。提交确认和迟到请求沿用上下文隔离，`run-story` 是只读操作，不清除已审阅并校验的提案。本轮不凭 CSS 或 VM 测试声明窗口尺寸、DPI 或完整紧凑交互矩阵通过。

## 生产控制流执行

API `runStory(client, plan)` 与 CLI `run-story --plan route-plan.json` 接入已保存作品。计划可指定入口、普通/全局变量初态、选择序列、步数上限、随机种子及演出策略。工作台“试走一条剧情路线”使用同一接口；待选择时返回可见选项，点击选项追加序号，再从相同初态完整重跑。

运行复用锁定 WebGAL 的 parser、执行器、条件/变量、真实选择组件回调及 call/change/return 控制函数，没有另写短篇解释器。每次使用隔离 worker 与不可变场景快照；前后重读目录、共享 workspaceId 和全部源码修订，变化即拒绝报告。复核不是多文件原子锁，保存版本以后的编辑仍需重跑。目录读取与文本请求共享外层取消信号。

报告区分 `completed`、`completed-with-omissions`、`choice-required`、`blocked`、`limit-reached`，包括经过的对白、选择、场景/物理行/节点位置、最终变量与省略明细。CLI 有效内容报告可退出 0，必须读取状态和原因。默认遇到演出指令停止；只有显式 `record-and-skip` 才略过受支持演出，完成仍带省略状态。未知/高级指令、不支持交互、外部或越界场景、无法根据明确初态解释的 `$stage` / `$userData` 状态读取均拒绝，不伪造成功。

每次执行默认 256 步、最多 1000 步，每次实际执行器访问均计数；整体 30 秒包括采集、执行和复核。worker 的 old generation 上限 128 MiB、栈 4 MiB，报告上限 4 MiB。已保存文本沿用 512 场景、16 MiB、100,000 行及最多 4 并行请求等边界。实际 `end` 只记录终点，不执行标题或持久化副作用；画面、音频、资源解码、演出时序、历史、流程图解锁、存档与进程恢复均不在这个接口里执行。

独立审查用可复现探针发现并闭环了三个问题：注释遗漏生产处理器后被误当对白；经变量插值间接读取 `$userData` 时可能误用宿主默认值；`./child.txt` 被错误认定场景缺失。最终分别使用真实 comment handler、实际生产变量解引用守卫、精确快照范围内的路径规范化解决，守卫同时覆盖插值后才出现的状态路径。规范化允许在 `game/scene` 范围内的 `./` 和 `../`，外链、编码路径与逃逸仍拒绝。审查探针及定向重跑不追加到正式计数。

桌面包复制固定运行模块与预编译 `runtime.mjs`，记录真实生产输入及编译 helper 的来源摘要；包内调用不要求 vendor 工作区、编译器或写缓存。[最终包来源审计](local/round28/studio-preexport-audit.json)与[实际包内 CLI 调用](local/round28/live-packaged-cli-routes.json)分别核对来源及执行路径，控制流证据与窗口演出保持区分。完整输入/输出契约见[路线执行说明](../../integrations/story-runner/README.md)和[AI 作者接口](../AI_AUTHORING.md)。

## 《灯亮以前》的准备与作者目标

故事发生在海边小站最后一个营业夜：林找到写给“明天的我”、却放了一年的明信片，羽陪她读信或倾听，再决定寄出回信或留给下一个不舍离开的人。开场、发展和两个结局均为本轮新写初稿；不是旧轮次测试对白的拼接。

作品由[短篇生成器](../../integrations/short-story-demo/README.md)准备在全新 `.local/round28-author/games/before-the-light`，与 Round27 作者目录分开。[准备收据](local/round28/fixtures-before-native.json)记录 18 个文件、14 个封存作品文件、36 个稳定语句身份、3 个场景、2 处选择、2 个结局和 19 条不同对白。初稿 projectId 为 `1bf67d8d-70c7-453d-8388-afb96401523d`，初稿 manifest 为 `e6174f5be3e11373186c9f1b8424a5c75dde80ccb849210edf33a74ae9ed2f52`；这不是后续 GUI 改稿后的封存摘要。

三个站景为生成器新写的原创程序化 SVG；两张人物图逐字节复用 `stage-demo` 的原创程序化占位素材。四份界面模板来自锁定 WebGAL commit `d0318e6c4cdb8b04bb5d891f40368cff3c6efc85`，保留 MPL-2.0 和逐项来源。不能称为全部手绘或 GUI 从零创作；作品没有音乐、音效或语音，不登记声音听感。

| 保存场景 | 内容与检查点 |
| --- | --- |
| `start.txt` | 公共开场 → 读信/倾听两种中段 → 汇合写回信 → 选择寄出或留下 |
| `结局/寄出的明天.txt` | 寄出回信，带着约定出发，明确 `end` |
| `结局/留下的灯.txt` | 回信留给后来者，并肩离站，明确 `end` |

生产 runner 已逐一执行 `[1,1]`、`[1,2]`、`[2,1]`、`[2,2]` 四个组合：每次 13 条实际对白、2 次选择、正确中段核对句与中文结局路径，最后观察到 `end`。每次明确记录 6 项背景/立绘演出省略，结果为 `completed-with-omissions`。这四项已包含在短篇 11 项测试中，不能重复相加，也不能当作四次原生窗口游玩。

正式 GUI 已修改三处：公共开场 `r28-opening-anchor`、寄出结局末句 `r28-send-last`、留下结局末句 `r28-stay-last`，实际审阅和提交见下文。这三句属于本轮真实 GUI 改稿；初稿的其余内容仍是生成器准备。随后从开头 F6 走完一线、重新封存、GUI 导出并关闭 Studio，再用独立 `WebGAL.exe` 完整走通两种结局。

## 自动验证

[正式自动汇总](local/round28/automated-summary.json)由[输入清单](local/round28/automated-summary-input.json)和 `.scratch/round28-evidence.py` 生成，校验完整 TAP 尾段、唯一入口、预期计数、日志字节及 SHA256。五个入口合计 **220 通过，0 失败、取消、跳过或 todo**：

| 唯一入口 | 通过 | 原始日志 |
| --- | --- | --- |
| `test:desktop` | 108 | [桌面与工作台完整套件](local/round28/desktop.log) |
| `test:author-tools` | 76 | [作者核心、CLI、检查与执行 API](local/round28/author-tools.log) |
| `test:story-runner` | 15 | [真实生产控制流及预编译包布局](local/round28/story-runner.log) |
| `test:short-story` | 11（7 + 4） | [生成器/源码与四路线组合](local/round28/short-story.log) |
| `test:desktop-packaging` | 10 | [桌面制包辅助逻辑](local/round28/desktop-packaging.log) |

作者协议测试使用确定性 HTTP 夹具与真实 CLI 子进程；工作台测试使用生产 UI 脚本和 DOM/IPC/storage 测试宿主。agent 日志、35/13/38 等定向集合、重复运行、语法检查、构建、审计和截图均不另计。自动通过不等于真实 Terre 服务、Windows 窗口、输入法、音频或恢复验证通过。

## 已完成的受控构建与包来源核对

[Terre 链检查](local/round28/patch-check.log) 19/19、[runtime 链检查](local/round28/patch-runtime-check.log) 10/10 通过，本轮没有新增 vendor 补丁。[runtime 构建](local/round28/baseline-build.log)登记 25 项引擎文件，engine SHA256 `198dd456168de0a7572eb732fc8f919450d5b235d36da40c2604eaa152cf5fea`。[editor 构建](local/round28/editor-build.log)登记 408 项源码、255 项输出，25 项 runtime 同步并保留模板 `game`；大 chunk 提示未使构建失败。

[Studio 构建](local/round28/desktop-build.log)再次核对两条补丁链、runtime 与 editor 收据，返回 `verified:true`。正式目录 `.local/desktop-packages/MakeNovel Studio 20261105-164614-027c77`，版本 0.0.28、Electron 45.1.0 / Node v22.17.0，收据登记 **36,301** 个内容文件，不包含收据本身。[包与来源只读审计](local/round28/studio-preexport-audit.json)确认完整目录 **36,302** 个物理文件及 **36,461** 项记录来源，路线 runtime 的 161 个来源输入与预编译组件对应，构建时 smoke 为 `completed/end`。Studio 收据本身 SHA256 为 `38067700be88928e1e72c5179ec0b823a4de21b43e5a13e3794395eb77375cfb`，与审计 JSON 自身的摘要不是同一项。

该审计采样于 UTC `09:10:20.427–09:10:33.625`，当时 Studio GUI 已在进行；不能写作所有 GUI 之前的基线，也没有额外执行 worker 或窗口。后续 GUI 导出包的静态基线及玩家操作后的审计分开登记在文末。

## 正式 Studio 已观察的作者操作

[首次启动收据](local/round28/studio-first-launch.json)记录 UTC `08:52:29.8857737`、PID 28484，最终 `MakeNovel.exe` 以 TEMP 工作目录、仅系统 PATH、独立 round28 作者/桌面数据和端口 3011 启动。[原生游戏列表](local/round28/studio-short-story-home.jpg)实际显示《灯亮以前》。下列观察来自主代理的 Computer Use 操作与实际截图，窗口均为最终包；[原始事件](local/round28/native-events-in-progress.json)已在玩家正常退出后停止追加，其实际时间、窗口和截图摘要归入[正式原生验收](local/round28/native-acceptance.json)。

| 操作 | 已观察结果 | 证据 |
| --- | --- | --- |
| 两场景输入及返回 | 开场和寄出结局分别输入新文案；切走后回到开场恢复原输入，尚未写盘 | [开场输入](local/round28/draft-opening-typed.jpg)、[结局输入](local/round28/draft-send-typed.jpg)、[切回恢复](local/round28/draft-opening-restored-scene.jpg) |
| 正常关闭重开工作台 | 从同一 Studio 重新打开工作台，恢复开场第 8 行输入；源码摘要仍是旧句 | [重开后恢复](local/round28/draft-opening-restored-window.jpg) |
| 固定上下文 | 编辑区滚动后，当前场景、三个页签与返回检查入口仍位于顶部 | [实际滚动后截图](local/round28/sticky-context-edit.jpg) |
| 三处提案与明确提交 | 各自显示第 8 行对白摘要和完整差异，校验后经原生确认提交，保留说话人与身份 | [开场摘要](local/round28/proposal-opening-summary.jpg)、[寄出摘要](local/round28/proposal-send-summary.jpg)、[留下摘要](local/round28/proposal-stay-summary.jpg)、[第三次提交](local/round28/stay-committed.jpg) |
| 另一场景稿保留 | 重开工作台并提交开场修改后，寄出结局的输入仍能恢复，没有被开场提交消费 | [未关联输入仍在](local/round28/draft-send-survives-other-commit.jpg) |
| 真实静态检查 | 保存版本显示 3 场景、19 对白、5 引用、0 错误、0 警告，明确不执行演出 | [检查结果](local/round28/story-static-check.jpg) |

[提交前只读核对](local/round28/author-before-commit.json)于 UTC `09:13:05.751` 确认输入稿和提案准备后 18 个作者文件仍与初稿一致。[三句提交后审计](local/round28/author-source-before-seal.json)于 `09:18:20.105` 确认只有三个场景的对应对白正文变化：`start.txt` 2061→2085 字节，寄出结局 855→885 字节；全部 **36 个身份**保留，逆向替换这三句可精确还原初稿字节，其他 15 个文件不变。此时清单正确报告 `UNSEALED_CHANGES`，重新封存尚未发生。

工作台恢复指的是正常关闭并重开该子窗口，不能扩展为整个 Studio 重启、强退或系统断电恢复。上述中文文本输入也不代替真实 IME 组合事件核验。固定导航截图仅证明这次实际窗口，不授予紧凑尺寸或 DPI 矩阵通过。

## 路线面板与真实包内 CLI

工作台路线面板在默认设置下实际于第 2 步背景指令[停止](local/round28/route-default-stop.jpg)，0 对白、0 选择、0 省略。明确勾选略过呈现后，先显示[第一次真实选择](local/round28/route-first-choice.jpg)及含新开场的 4 句对白；选择读信后到[第二次选择](local/round28/route-second-choice.jpg)，再选择寄出，报告[新版结局对白](local/round28/route-send-dialogues.jpg)。最终 `[1,1]` 显示 **27 步、13 对白、2 次选择、6 项省略并到达 end**，[状态说明](local/round28/route-completed-summary.jpg)明确这不是完整演出验证。

另于 UTC `09:24:38.510–09:24:40.007` 使用最终包内 `resources/node/node.exe` 与 `resources/author-tools/cli.mjs`，以 TEMP 工作目录、仅系统 PATH 连接真实 3011 服务，对 GUI 改稿后的作品执行四个组合。它没有编译工作区代码，也没有通过文件写入替代作者修改。[实际 CLI 收据](local/round28/live-packaged-cli-routes.json)记录每次计划、原始 stdout 报告、stderr、时间和摘要：

| 选择序列 | 真实报告 | 结果 |
| --- | --- | --- |
| `[1,1]` | [读信 → 寄出](local/round28/live-cli-route-11.json) | `completed-with-omissions` / `end` |
| `[1,2]` | [读信 → 留下](local/round28/live-cli-route-12.json) | `completed-with-omissions` / `end` |
| `[2,1]` | [倾听 → 寄出](local/round28/live-cli-route-21.json) | `completed-with-omissions` / `end` |
| `[2,2]` | [倾听 → 留下](local/round28/live-cli-route-22.json) | `completed-with-omissions` / `end` |

每个报告都有 13 条对白、2 次选择、6 项背景/立绘省略，观察到对应中段、新公共开场和正确新结尾；3 个源码 SHA256 前后完全保持，包内 Node、CLI、runtime 与 loader 的摘要亦保持。这是已构建包针对真实保存服务的控制流证据，不添加到 220 项自动测试，也不替代下面分别完成的 F6 或独立玩家。

## F6 完整预览、封存与 GUI 导出

Studio 按 F6 打开独立原生预览。源码已经提交但尚未重封存时，[提示](local/round28/preview-unsealed-notice.jpg)明确说明暂不能存读档、需要作者重封存，预览可以继续；这不是故障恢复验收。主代理实际使用[显示设置](local/round28/preview-display-options.jpg)将文字速度设为 100，便于逐句检查，没有据此登记声音效果。

F6 实际显示[新版开场、角色和站景](local/round28/preview-edited-opening.jpg)，从第一次选择选读信，到[第二次两结局选择](local/round28/preview-second-choice.jpg)选寄出，完整 `[1,1]` 路径呈现[新版寄出末句与晨色背景](local/round28/preview-send-ending.jpg)，最后 `end` [返回标题](local/round28/preview-return-title.jpg)。这次有真实图像演出，区别于上文带 6 项省略的控制流报告。

随后通过 Studio 原生菜单[明确封存 14 项作品文件](local/round28/story-sealed.jpg)，旧清单备份保留。[封存后作者审计](local/round28/author-source-after-native.json)于 UTC `09:32:36.365` 通过：18 个作者文件中仅三处对白和 manifest 变化，36 个身份保留；projectId 不变，新 manifest 为 `2f3c99db2ad36a13883765650f25166f714ff88b635665d35c400af5309c08e8`。

Studio GUI 导出后[自动打开新目录](local/round28/gui-export-opened.jpg)：`.local/round28-author/Exported_Games/before-the-light-2026-11-05T09-33-22-657Z-b12c03a6`，其中包含 `WebGAL.exe` 与 `makenovel-export.json`。[导出收据](local/round28/gui-export-receipt.json)从该文件逐字节复制并已核对一致，`status=success`、92 项 ASAR 文件、archive SHA256 `a7ce7ab287aede5d58e18ccde5e1cc11274104cd83f5ab66e95e33818670ab01`，manifest 与上述新封存一致。这是 GUI 导出，不是通过 CLI 代做。

[静态包基线](local/round28/package-integrity-baseline.json)于 UTC `09:34:34.683–09:35:29.449` 完成 11 项检查，failures 为空；Studio 36,302 个物理文件和 GUI 游戏 81 个物理文件有完整大小/SHA256 映射。该采样在作者改稿、F6 和导出之后、独立玩家启动之前，不能称为所有 GUI 前的基线。旧 schema 中 `cli` 键只是 GUI 导出包的历史字段名。

Studio 正常关闭，[现场](local/round28/processes-after-studio-close.json)于 UTC `09:36:01.0557649` 记录相关进程和监听为空。随后从 TEMP、仅系统 PATH 以独立 `.local/round28-player-story` profile 启动 GUI 导出的 `WebGAL.exe`；[启动收据](local/round28/player-story-first-launch.json)记录 UTC `09:36:30.8457308`、PID 12324。实际[玩家窗口](local/round28/player-independent-start.jpg)出现，[系统页](local/round28/player-version-verified.jpg)显示作品版本已校对。完整游玩结果来自后续操作，单凭启动或版本校对不作通关结论。

## 独立玩家的两个完整结局

主代理从标题实际逐句推进两条完整路线，每条 13 句对白、2 次真实选择；初稿准备、三处 GUI 改稿、F6 与 GUI 导出之后，独立程序呈现的是最终封存版本。

| 路线 | 实际游玩观察 | 截图 |
| --- | --- | --- |
| `[1,1]` 读信 → 寄出 | 显示新公共开场；选择读信后进入“原来我等的不是车，是有人说一句可以。”中段；选择寄出后显示新末句“车窗亮起时，那封信已经先她们一步抵达明天。”，背景实际切为晨光；末句后回车执行 `end` 回标题 | [新开场](local/round28/player-edited-opening.jpg)、[第一选择](local/round28/player-first-choice.jpg)、[读信中段](local/round28/player-read-branch.jpg)、[寄出选择](local/round28/player-send-choice.jpg)、[新寄出结局](local/round28/player-send-ending.jpg)、[返回标题](local/round28/player-send-return-title.jpg) |
| `[2,2]` 倾听 → 留下 | 从同一玩家标题重新开始，选择倾听后显示“记得一座车站，不必永远站在原地。”；第二次选择留信后显示新末句“门在身后轻轻合上，留给后来者的那盏灯没有熄灭。”，背景实际呈现留灯候车室；末句后正常 `end` 回标题 | [倾听中段](local/round28/player-listen-branch.jpg)、[留下选择](local/round28/player-stay-choice.jpg)、[新留下结局](local/round28/player-stay-ending.jpg)、[返回标题](local/round28/player-stay-return-title.jpg) |

这是两次从标题开始的故事游玩，没有把第二次重新开篇写成进程重启或存档恢复。四组合控制流全部执行过，但另外两个交叉组合没有据此登记为独立原生窗口游玩。截图是完整操作过程的里程碑，不是每句对白的连续视频。

玩家最后 Alt+F4 正常退出；[最终进程记录](local/round28/processes-after-final-close.json)于 UTC `2026-11-05T09:52:13.9608192Z` 确认相关进程与监听均为空。编辑和游玩都使用独立程序窗口，最终验收没有以浏览器页面替代。

## 证据归档与最后审计

[正式原生验收](local/round28/native-acceptance.json)根据[输入清单](local/round28/native-acceptance-input.json)整理 **14 组观察、39 张截图**：正式 Studio 21、F6 预览 6、独立玩家 12。全部记录真实时间、窗口/程序路径、图像尺寸、字节及 SHA256。首张截图为 UTC `08:53:51.265`，末张为 `09:51:59.112`，正常退出由 `09:52:13.9608192` 的独立现场核对。原始事件已停止追加，导出事件收据名更正为实际 `makenovel-export.json`；截图原文件未改。14 组观察和 39 张截图不加入自动测试 220 的计数。

[操作后全包比较](local/round28/package-integrity-after-native.json)于 UTC `09:52:48.235249–09:54:14.222222` 通过 2/2：Studio **36,302** 个物理文件、1,139,770,339 字节；GUI 游戏 **81** 个物理文件、312,984,604 字节。两包的完整文件集合、大小和 SHA256 均与实际基线相同，没有新增、缺失或改变。该报告与带时间戳的原始结果逐字节一致，没有把报告副本重复计为另一项测试。

[作者与记录来源终检](local/round28/source-author-final-2026-11-05T09-52-48-245Z.json)于 UTC `09:52:48.245–09:53:13.526` 通过 2/2：18 个作者文件与封存保持，Studio 的 **36,461** 项完整来源映射仍与收据一致。两类审计不读取玩家 profile，不从文件完整性推断存档恢复。

旧数据[保全基线](local/round28/preservation-before.json)在本轮新动作前保存 **2918** 项，SHA256 为 `777664b1eef38dc9e5c2f611c9b88111609d40d36e2d8eb482a5835e85fed9b5`。[最终保全核对](local/round28/preservation-after.json)于 UTC `09:54:57.608984` 通过全部 2918 项，`privateInputsUntracked=true`。用户资料、旧作品和原证据保持，状态/交接的既有外部尾注字节保持。

本轮有限目标不扩展为真实中文 IME 组合、声音试听、强退或完整故障恢复、干净机器/离线发行、全部屏幕/DPI 布局通过。用户延后的 AI 接口完整性、全部功能无 Computer Use、多作品同时编辑等问题继续保存在[下一轮能力核验清单](../CAPABILITY_AUDIT_NEXT.md)，本轮不提前判定。
