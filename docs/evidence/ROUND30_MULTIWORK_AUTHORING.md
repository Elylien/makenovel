# 第三十轮：同一 Studio 多作品创作与 AI 新建接口

更新：2026-11-06，版本 `0.0.30`。首个正式程序包已完成同一 Studio、同一作品库和3011服务下的双作品创作、保存预览、窗口归属与有限关闭流程验收；包内CLI新建和GUI接力、两作品封存及作者源审计通过。源码审查随后修复库窗口空预览会话及工作台并发输入稿覆盖，修订后11个独立自动入口 **665/665** 通过；修订包已完成双工作台输入隔离/关闭恢复、主题同步与作品编辑窗口复用；模板重选后联动、保存预览/F6-F7及GUI导出后的独立玩家两路线通过；运行后Studio/游戏/作者源及5,681项旧资料保全均通过；模板首次操作仍有明确边界，首包与修订包来源分别登记。编辑、预览与游玩始终采用程序窗口。

原生方法、32份引用摘要及验收边界见[修订包原生汇总](local/round30/native-summary-v2-final.json)；文件审计、CLI执行与Computer Use窗口观察分别记账。

## 本轮状态

| 项目 | 已确认 | 补充验证与保留边界 |
| --- | --- | --- |
| 多作品窗口 | 首包同时打开港口手记/山城白昼；草稿关闭取消、乙保存不影响甲草稿、各自保存/内嵌及F6预览、F6复用和F7归属、关闭甲后乙继续通过 | 修订包已复核保存源和重复打开作品复用；所有关闭/异常时序并未穷尽 |
| AI新建与人工接力 | 实际包内Node/CLI连接3011，取得workspace，创建两作品及中文子场景；GUI改入口后CLI读到相同保存源码 | 不是19命令的所有参数组合；接口尚未覆盖所有GUI操作 |
| 作者内容 | A/B均由GUI封存36项；15项只读审计通过，仅start.txt改变、新增manifest；两中文子场景逐字节保持 | 导出游玩结束后再次15项审计通过；不授予任意外部并发或断电耐久性 |
| 界面 | 首包库/甲工作台深色；修订包双工作台独立待稿、暗→浅同步及分别关闭重开恢复通过 | 模板文本框/选择样例重选后通过；首次无响应、空身份提示及窄窗/全DPI仍有边界 |
| 补丁/构建 | Terre21与runtime11首链独立重放各18项、首轮受控构建与包基线通过；Terre21修订v2独立重放18项通过 | 修订构建/基线、GUI导出与独立双路线、Studio6项/游戏2项/作者15项及5,681旧资料终检通过；全环境发行未验收 |

## 同一 Studio 的窗口与预览归属

一套作者资料库、一个本地服务和一个Studio主进程承载作品库及多个作品编辑窗口；Electron另有渲染子进程。重复打开同一作品聚焦已有编辑器，不替换未保存文档。各编辑器拥有独立预览会话和绑定工作台；工作台不能切换到另一作品，跨作品提案被拒绝。

首包 `MakeNovel Studio 20261106-133659-dbbc17` 使用 `.local/round30-author/games/` 中的 `harbor-notes`（港口手记，甲）与 `hill-daylight`（山城白昼，乙）。以下为Computer Use原生操作及其只读核对，不是自动测试推导：

| 操作 | 观察与证据 |
| --- | --- |
| 同库双作品 | [作品库](local/round30/native-two-project-library.json)显示两作品；各编辑窗口标题绑定自身作品 |
| 未保存稿和关闭保护 | 甲源码输入后出现[关闭警告](local/round30/native-a-unsaved-close-warning.json)，选择继续编辑后[稿件保持](local/round30/native-a-close-cancelled.json)；乙保存后[甲未保存稿仍在](local/round30/native-a-draft-after-b-save.json) |
| GUI保存与CLI互通 | [甲](local/round30/native-a-saved.json)、[乙](local/round30/native-b-saved.json)入口各写两句；[实际包内CLI重读](local/round30/live-read-after-close-a-summary.json)确认文本与保存修订一致 |
| 各自预览 | 甲乙分别[内嵌](local/round30/native-a-inline-preview.json)/[内嵌](local/round30/native-b-inline-preview.json)与[F6独立窗口](local/round30/native-a-player-sync.json)/[F6独立窗口](local/round30/native-b-player-sync.json)显示自身内容；[乙同步不改甲](local/round30/native-a-unchanged-after-b-sync.json)、[甲推进不改乙](local/round30/native-b-unchanged-after-a-advance.json) |
| F6/F7 | [F6前后窗口ID集合相同](local/round30/native-f6-dedup.json)，复用已有玩家；F7分别返回所属编辑器，甲乙操作快照见[甲](local/round30/native-a-f7-return.json)、[乙](local/round30/native-b-f7-return.json) |
| 按作品关闭 | [关闭甲后窗口清单](local/round30/native-after-close-a-settled.json)保留乙编辑器/播放器和作品库，甲编辑器及其播放器/工作台已关闭；[乙仍能推进](local/round30/native-b-advance-after-a-closed.json) |
| 封存与最后退出 | [甲](local/round30/native-a-sealed.json)、[乙](local/round30/native-b-sealed.json)各封存36项；关闭全部窗口后[相关进程与监听为空](local/round30/processes-first-package-closed.json) |

预览会话贯穿编辑器、iframe、独立预览和WebSocket；host按会话维护命令、查询及舞台事件。会话ID是路由标识而非认证，不提供多用户权限隔离。无参数开发浏览器保留兼容通道；旧自带引擎不会被自动迁移。库直接游玩且没有对应编辑器时是无作用域独立玩家；F7可打开它的作品编辑器，之后F6会创建绑定预览，不能将两者称为同一会话。

作品目录按路径段编码，保留中文与合法 `#`、`?`、`%` 名称。非法或重复会话、空编辑器会话均拒绝；库窗口明确无会话时应不附加参数。后者是首包后审查确认的模板同步回归，修订源码已修复，10项预览回归通过，修订模板的文本框/选择样例在重选后联动成功，但首次点击无反应及初始化空身份提示不能标为已解决。

## 修订包的输入稿、主题及只读路线

修订包 `MakeNovel Studio 20261106-182219-635f0b` 重开同一资料库后，甲乙保存入口由[包内CLI首次读取](local/round30/live-read-v2-first-summary.json)确认修订未变。[进程/端口记录](local/round30/processes-v2-multiwork.json)显示一套Studio主进程及其渲染/后端子进程、一个3011监听；不是两个独立作者实例。

两工作台同时打开，甲输入“【待稿甲】灯塔的信，先留在工作台。”，乙输入“【待稿乙】山城的新日记，先留在工作台。”；[甲](local/round30/native-v2-a-draft.json)/[乙](local/round30/native-v2-b-draft.json)各自保持，不互相覆盖。甲由深色切为浅色后，[甲](local/round30/native-v2-a-theme-light.json)与[乙](local/round30/native-v2-b-theme-synced.json)同时浅色且原待稿保留。分别关闭并重新打开工作台，[甲恢复](local/round30/native-v2-a-draft-restored.json)/[乙恢复](local/round30/native-v2-b-draft-restored.json)显示各自正确输入和“已恢复此保存版本的本机输入稿”。这是工作台窗口重开，不是应用崩溃/断电恢复。

[未提交后的实际CLI读取](local/round30/live-read-v2-drafts-retained-summary.json)确认两入口仍是已封存的原修订；这些待稿未提交到作品。返回作品库再次编辑甲，[前后窗口ID集合相同](local/round30/native-v2-editor-dedup.json)，复用已有编辑器，不复制文档或替换草稿。

修订包Node/CLI从TEMP、系统PATH连接3011，执行[三条实际控制流路线](local/round30/v2-live-cli-routes-summary.json)：甲选择[1]为12步/4句/1选择，选择[2]为11步/4句/1选择；乙[]为8步/4句/0选择。均读取2场景，以end结束，显式省略1项背景演出，status均为 `completed-with-omissions`；前后四个场景hash一致。这是生产运行时的保存源码控制流验证，不是视觉/声音/玩家操作验收，也不增加665的自动测试数。

## 修订包的模板、预览与独立交付

原生模板界面已实际显示[样例文本框](local/round30/native-v2-template-textbox.json)以及[可选项/禁用项](local/round30/native-v2-template-choices.json)联动。首次子项点击没有反应；开始并重新选择后通过，不能称首次体验全通过，也不能把“先开始”写成设计要求。只读核对锁定上游模板配置原本是空Game_key，模板预览复用该配置，玩家备份初始化因此提示身份无效，catch后渲染仍继续；没有放松玩家存储门禁或改写玩家数据。首次WebSocket仍CONNECTING时立即send而未重放是代码解释候选，未取得当次网络事件，不能确诊。后续应增加模板专用初始化及ready后请求重放。

甲在修订包保存并预览后，[内嵌舞台](local/round30/native-v2-a-inline-synced.json)与[F6独立玩家](local/round30/native-v2-a-player-synced.json)显示保存内容，F7返回甲；[关闭甲后](local/round30/native-v2-after-close-a.json)甲相关子窗口结束、乙编辑器和工作台仍在。

GUI从已封存甲导出 `harbor-notes-2026-11-06T10-44-04-823Z-92101d9a`，见[原生导出结果](local/round30/native-v2-gui-export-created.json)。[运行前游戏基线](local/round30/gui-game-integrity-baseline-v2.json)3项通过：81物理文件、318,965,303字节、116项ASAR内容，导出源码39文件与当前封存/共享模板/外壳对应。物理文件、ASAR内容与封存资源不是同一计数。

18:45:39[Studio及3011已关闭](local/round30/v2-studio-closed.json)。随后从TEMP、仅系统PATH和新玩家profile `.local/round30-player-a` 启动导出的WebGAL.exe，实际从 `file://` 运行；不是打开浏览器或依赖编辑服务。玩家显示[GUI入口](local/round30/native-v2-offline-gui-entry.json)和[AI中文章节](local/round30/native-v2-offline-ai-chapter.json)，路线[1]走[灯塔对白](local/round30/native-v2-offline-route1.json)→[共同结尾](local/round30/native-v2-offline-route1-final.json)→[end回标题](local/round30/native-v2-offline-route1-end.json)，路线[2]走[码头对白](local/round30/native-v2-offline-route2.json)→[共同结尾](local/round30/native-v2-offline-route2-final.json)→[end回标题](local/round30/native-v2-offline-route2-end.json)。各4对白、1选择，第二路线是在同一玩家进程内从标题重开，不是存读档或进程重启恢复。

[独立运行进程记录](local/round30/v2-player-independent.json)仅有WebGAL相关进程，无编辑服务监听；18:49:47[相关程序与监听全空](local/round30/v2-all-closed.json)。证据文件名中的offline指本地独立游戏入口；本轮未全机断网、未验证干净机器或听感，也不授予完整玩家故障矩阵通过。

## AI新建、拒绝与恢复

CLI当前有 **19个命令、5份Schema**。`workspace`返回资料库身份；`create-project/create-scene`要求明确expectedWorkspaceId，仅创建不存在的目标，不自动封存、导出或将新场景接入入口。项目发布使用Windows无覆盖目录发布，非Windows返回PLATFORM_UNSUPPORTED；场景使用临时文件与无覆盖硬链接，不支持硬链接时拒绝，可能保留本次新建空父目录。

[实际创建基线](local/round30/created-before-native.json)记录14个成功CLI阶段，包含此前已成功阶段及明确恢复步骤，而非盲目重试创建。最初甲场景的4条 `林汐:…` 简写被作者守卫判为高级语法，在HTTP写入之前拒绝；甲作品已存在但场景未创建，乙作品尚不存在。恢复先核对这些事实，保留旧输入/输出，改用显式 `say:… -speaker=林汐/许川` 生成新v2输入，通过诊断后再创建中文场景。见[恢复诊断](local/round30/live-create-recovery-diagnosis.json)。这是受控接口拒绝歧义源码后的恢复，不是已成功创建被重复覆盖。

GUI随后将两作品的start.txt改为开场对白与 `changeScene`，分别进入 `夜航/来信.txt`、`清晨/日记.txt`。两作品的Game_key不同；包内CLI在关闭甲编辑器后仍可从同一服务读回两份正确修订，证明人工/AI共享保存源码。GUI未保存稿不属于CLI读取内容；没有自动多人合并、内置模型/密钥托管或MCP服务。

资源导入/删除/重命名、配置/模板修改、完整分支向导、任意源码重排及播放器菜单/存档操作仍未全部纳入统一作者接口。内部HTTP端点存在不等于稳定CLI契约已全覆盖。使用和恢复以[AI作者说明](../AI_AUTHORING.md)及[接口契约](../../integrations/author-tools/README.md)为准。

新作品素材来自包内上游默认模板，本轮为验收另写测试对白和中文章节；不将复用模板素材或这段短篇称为完整原创视觉小说。

## 作者源核对

[首次作者审计](local/round30/authors-final-2026-11-06T10-13-56-020Z.json)在双作品GUI封存后执行；导出及独立玩家结束后再次[作者终检](local/round30/authors-final-2026-11-06T10-50-41-867Z.json)，两次均 **15/15通过**，不计入代码测试总数。每作品39个普通文件；相对创建基线仅start.txt变化和新增manifest，无删除，其他37文件保持。

- 甲/乙start.txt各157字节，分别包含2个唯一节点，实际为无BOM、LF；报告没有将GUI输入写成BOM/CRLF保真结论。
- 甲中文子场景844字节、11节点、12个CRLF；乙472字节、5节点、6个CRLF。两者BOM、结尾CRLF、节点和所有字节均与成功创建v2输入一致。
- 每场景节点唯一，作品内也未发现重复。config完整字节和Game_key不变；两作品 `verifyGame` 均通过36个封存资源。39个普通文件中另有manifest及2个空.gitkeep，不应与36混计。
- 审计前后全部文件集合/哈希及创建基线保持；导出及独立玩家结束后的重复审计也确认同样结果；不推导任意未来编辑或断电条件下始终不变。

## 补丁、构建与两次来源

旧Terre前20份及runtime前10份字节保持。首批新增Terre21为19路径、56,274字节，SHA256 `48b575f75f17750a47f59fa78d4577ac0f922c1bcb6cdadb1a66b39173b6e7ef`，重放树 `6c73a090240e4ee4cdda01196a3a9c80a3ca0266`；runtime11为2路径、2,179字节，SHA256 `0824f0e8906cda9b41473bc540098b6c10d34da7118e7674097c9a979a63257e`，树 `001cfea1ce3c61e9d5759c900722be967eb94f30`。[Terre首链](local/round30/terre-independent-replay.json)与[runtime链](local/round30/runtime-independent-replay.json)独立重放各18项通过，完整树匹配、反向验证和真实index保持。

首包之前的受控[runtime](local/round30/baseline-build.log)→[editor](local/round30/editor-build.log)→[Studio](local/round30/desktop-build.log)构建完成。[首次启动前基线](local/round30/studio-integrity-baseline.json)通过5组检查：36,309内容文件＋收据＝36,310物理文件、36,469来源映射；编辑器413源/258输出、runtime533源/25引擎文件对应。它只对应首包生成时的来源，不再代表后续修订源码。

首包后，库空scope修复只改变Terre `desktopBridge.ts`；本轮第21补丁修订为v2，保留原v1补丁/manifest和v1→v2差异作为证据，前20份不变。[v2归集](local/round30/terre-incremental-patch-v2.json)为19路径、56,504字节，SHA256 `a18454bf920222ec84f338606db24ed5b69074c6bcb9b337ca226b5e09c130f7`，树 `b8e9cfaae40798130fd20ae18a9090931acff9a6`；[v2独立重放](local/round30/terre-independent-replay-v2.json)18项通过。创建API测试源码按现有上游测试目录惯例包含在第21补丁中，另放在根仓的会话测试不入vendor。runtime11无需变化；桌面工作台草稿补强位于根仓。

修订[editor构建](local/round30/editor-build-v2-execution.json)与[Studio构建](local/round30/desktop-build-v2-execution.json)退出0；[首次启动前v2基线](local/round30/studio-integrity-baseline-v2.json)5组检查通过，仍为36,310物理文件/36,469来源映射，但包hash与编辑器收据已更新。runtime533源/25引擎产物保持，经当前凭据核验后复用，未虚称重跑了runtime构建。

首包另有[退出后36,310文件保持](local/round30/studio-files-final-2026-11-06T10-16-48-564Z-v1-history.json)，不能与v2来源混用；[v2运行后Studio核验](local/round30/studio-final-2026-11-06T10-46-36-022Z-v2.json)6/6通过，36,310物理文件与36,469当前来源映射保持，包总计1,139,889,129字节。

[游戏运行后终检](local/round30/game-final-2026-11-06T10-50-41-847Z-v2.json)2/2通过，81文件/318,965,303字节与导出时集合、大小、SHA256一致，作品源及封存仍对应；作者终检15/15保持上述字节/节点/身份结论。[旧资料终检](local/round30/preservation-after.json)确认5,681项保持，私有输入未跟踪，原before/基线未覆盖。

## 自动回归及界面边界

修订后[正式汇总](local/round30/automated-summary-v2.json)为 **11个独立入口665/665**：desktop142、预览会话10替换首轮的133与8，其他入口保持。首轮[654汇总](local/round30/automated-summary.json)留作首包来源记录，不重复相加。

| 独立入口 | 已通过 | 日志 |
| --- | ---: | --- |
| 修订桌面窗口、导航与工作台 | 142 | [desktop-v2](local/round30/desktop-v2.log) |
| 桌面制包适配 | 10 | [desktop-packaging](local/round30/desktop-packaging.log) |
| 作者工具与CLI | 93 | [author-tools](local/round30/author-tools.log) |
| 创建API及真实CLI受控服务 | 17 | [author-creation-api](local/round30/author-creation-api.log) |
| 修订后的预览会话 | 10 | [multiwindow-preview-tests-v2](local/round30/multiwindow-preview-tests-v2.log) |
| 保存预览控制器与hook | 15 | [scene-preview](local/round30/scene-preview.log) |
| 源码输入 | 13 | [source-editor](local/round30/source-editor.log) |
| 图形输入 | 134 | [graph-input](local/round30/graph-input.log) |
| SceneDocument与草稿核心 | 66 | [scene-documents](local/round30/scene-documents.log) |
| 消息边界 | 3 | [scene-messages](local/round30/scene-messages.log) |
| Terre既有host/backend，排除创建文件 | 162 | [terre-backend](local/round30/terre-backend.log) |
| **11个独立入口** | **665** | **全部通过** |

665＝142＋10＋93＋17＋10＋15＋13＋134＋66＋3＋162。desktop中的草稿20、工作台UI31、main-window12等子集不再相加；backend162明确排除author-creation-api.spec.ts。先行重复运行、scratch、类型检查、重放、构建、包核对、作者审计和原生操作均不计入代码测试合计。前端类型检查首轮退出0，见[收据](local/round30/frontend-typecheck-execution.json)。

首包已有[作品库深色](local/round30/native-library-dark.json)、[甲工作台深色](local/round30/native-a-workbench-dark.json)与[作品检查](local/round30/native-a-workbench-inspection.json)截图。工作台主题与Terre原主题分别保留，不覆盖游戏UI。双工作台并发输入曾发现共享localStorage整体JSON可能互相覆盖。修订按workspace/作品/场景写独立键，旧v1记录只读惰性迁移；空记录阻止已消费旧稿复活，发布后全局容量复查失败只回退本键并保留内存输入。20项草稿测试含不同作品/场景的真实worker并行及抢容量，已包含desktop142；这不承诺任意同场景双owner的原子合并，正常入口仍为每作品唯一工作台。修订包已有上述双工作台实际输入隔离/关闭恢复和主题同步，仍不等于崩溃、配额失败或所有并发时序的原生耐久性验证。

## 保留边界与下一步

本轮完成有限多作品创作到独立导出游玩的闭环与最终保全。下一批优先处理模板专用预览初始化及ready后重放，继续扩展资源/配置等作者接口、复杂演出和窗口/DPI矩阵。模板初次无响应保留为观察事实，原因尚未通过当次网络事件确诊；不为消除空身份提示放松玩家存储门禁。首包已确认的功能不因此抹除，修订版也不自动继承未重测部分。真实IME、音频听感、强退恢复和存档的历史证据保留；本轮不授予完整故障恢复、物理断电、干净机器、全DPI、正式发行或完整G1/G2通过。
