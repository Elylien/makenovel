# 第二十七轮：作品路线检查与作者工作台

日期：2026-11-05（Asia/Shanghai）。根仓与桌面版本为 **0.0.27**。本轮增加已保存作品的递归场景目录与只读路线检查，并接入独立 Studio 作者工作台。五个正式自动入口 **262/262**、Terre19/runtime10 链检查及 runtime → editor → desktop 受控构建已完成。新版 Studio 实际完成检查、定位、搜索、提案审阅/校验/确认提交、重读、封存与 GUI 导出。独立玩家显示新对白，并在正常重启后分别恢复 Continue、手动快档和普通档，实际走通一层调用返回；程序正常退出，包、作者来源和既有资料终检通过。本轮有界功能闭环完成，未覆盖范围仍明确保留。

## 作者工作台实现

工作台改为作品选择、可搜索场景目录及“作品检查 / 场景编辑 / 提案审阅”三个区域。检查页显示场景、对白、错误和提醒摘要，列出场景卡与问题；选择问题后读取对应场景并定位源码行。源码与高级 JSON 默认折叠，节点选择优先显示说话人与对白摘要。

作者可以基于保存版本准备对白或允许语句的提案，再查看差异、校验当前版本并明确提交；外部提案导入后采用它的作品与场景目标。准备、检查和导航不直接写盘。同一作品内换场景保留检查报告；新读取版本与报告版本不同时将报告作废，提醒重新检查。

页面与主进程用上下文版本和 discard 协作使迟到结果失效，请求按队列依次送出；切换上下文会解除旧提案的校验资格。提交确认期间锁定导航，避免确认内容与目标切换。这些行为已有生产 UI 脚本的 VM 回归覆盖；原生界面实际验证范围另见下文。

## 只读作品检查

`listScenes(client, { gameName })` 递归列出作品 `game/scene` 中普通的小写 `.txt` 场景，返回完整作品路径、相对路径和文件名。支持中文与子目录；隐藏条目及无关扩展名不会被列作场景。目录列表属于元数据，不读取文本，也不证明场景执行或资源解码成功。

`inspectStory(client, { gameName, entryPath? })` 读取所有列出的已保存场景，复用锁定 Terre 的生产 parser、源码范围与场景分析器。报告包括：

- 每场景的精确版本摘要、物理行数、语句、对白、选择和标签数量及标签所在行。
- `choose`、`jumpLabel`、`callScene`、`changeScene` 的本场景标签或跨场景文件引用。
- 缺少默认或指定入口、缺失静态目标、空或不支持的目标、重复标签和歧义标签等明显问题。
- 条件未计算、动态标签或目标、外部场景、未知/高级指令等无法静态确定的警告。

入口默认 `game/scene/start.txt`，只是待核对的入口标识，不会缩小为推测的可达场景集合。所有行号是一基物理行；`resolution=resolved` 仅表示静态引用存在。报告固定带 `executed:false` 和 `coverage:static-saved-source-references`，不执行脚本，不判定条件真假，不证明可达性，也不包括未保存的编辑器草稿。

CLI 新增 `scenes --game NAME` 与 `inspect --game NAME --entry game/scene/start.txt`。内容问题仍输出结构化报告并正常退出，调用方必须读取 `summary.errorCount`；网络、响应、版本变化或边界失败走结构化 stderr 和退出码 1。两项命令均无源码写入、提案、封存或播放器操作。完整 JSON 字段、限制与示例见[作者工具说明](../../integrations/author-tools/README.md)。

## 一致性与资源限制

每次源码快照校验有效 UTF-8、精确 SHA256 revision 及共享 workspaceId。检查完成前重新读取目录并再次核对所有快照；发现工作区、目录或源码变化时拒绝整份报告，不返回混合版本。服务没有原子的多文件读锁，因此返回值明确写作 `rechecked-snapshots-and-catalog-not-atomic`；不能防止复核后继续编辑。

限制为 256 个目录、16 层、512 个场景、10,000 项目录元数据、最多 4 个并行请求；单快照沿用 2 MiB 上限，整个作品文本不超过 16 MiB 或 100,000 行，引用和诊断各不超过 10,000 项，JSON 报告不超过 4 MiB。整次操作有 30 秒截止时间与共享取消信号，原有逐请求超时继续生效。

路径拒绝穿越、编码文件名、非法 Windows 名称与大小写冲突；仅凭 HTTP 元数据不能证明磁盘下没有符号链接。场景引用依照 runtime 从 `game/scene` 根目录解释，不按调用者所在子目录解释，也不把源码中的 `game/scene/` 前缀擅自当作别名。

## 生产语义兼容边界

检查使用生产 parser 已解析的内容，再按锁定运行时的分隔符提取引用。条件只展示原文。选择中存在多个 `->` 时，按运行时实际采用第一段主内容，忽略的后缀另报 warning；不能识别为括号或方括号条件的前缀也明确提醒。

既有 parser 会在某些高级转义或含冒号的选择中改变后续内容。例如 `choose:外链:https://example.invalid/a.txt|保底:done;` 原生解析后第一目标实际是 `https`，检查按标签引用处理，不擅自恢复成 URL。直接 `callScene`/`changeScene` 的外部 URL 则报告 unknown 且不发外部请求。本轮没有修改 parser，未授予这些旧语法整个执行链通过。

未知或高级源码即使原分析器没有警告，也会补上“不确定是否改变路线”的 warning。零错误仍可能伴随这些警告；静态报告不能替代程序内预览、声音试听、中文输入法、存档恢复或完整剧情游玩。

## 自动验证

[自动汇总](local/round27/automated-summary.json)保存正式入口及原始日志的大小、SHA256、逐段 TAP 计数，重跑不重复相加。五个唯一入口合计 **262 通过、0 失败、0 跳过**：

| 唯一入口 | 通过 | 日志 |
| --- | --- | --- |
| `test:author-tools` | 69 | [核心、CLI 与作品检查完整套件](local/round27/author-tools-agent.log) |
| `test:runtime-restore` | 94（90 + 4） | [恢复与预览存储](local/round27/runtime-restore.log) |
| `test:integrated-story` | 6 | [既有集成剧情](local/round27/integrated-story.log) |
| `test:desktop-packaging` | 10 | [制包依赖、边界与收据辅助逻辑](local/round27/desktop-packaging.log) |
| `test:desktop` | 83（既有 71 + UI 12） | [最终桌面完整套件](local/round27/desktop.log) |

69 项由既有作者核心 40、真实 CLI 子进程/HTTP 协议 10、作品检查 19 构成，0 失败、0 跳过。新增检查使用真实生产 parser 和分析器，传输层使用确定性夹具；覆盖中文递归路径、条件及跨场景引用、动态/未知语句、重复标签、生产选择分隔语义、畸形响应、源码/工作区/目录竞争、数量/行数边界、4 并发和 30 秒共享取消。CLI 使用真实子进程与临时本地 HTTP 服务，核对成功 JSON、诊断报告、失败 stderr/退出码及未写入行为。

这些入口不等于真实 Terre 服务、Windows 窗口或打包验收。恢复套件使用生产恢复/预览代码与宿主替身，不扩展成物理断电或本轮原生故障恢复结论。桌面新增 12 项执行生产工作台 UI 脚本，DOM 与 IPC 为测试宿主；旧 71 与新 12 已包含在最终 83 中。`node --check` 与作者工具范围的 `git diff --check` 均已通过，不作为额外测试数；`desktop-early.log`、单独 UI 套件和后续重跑均不额外相加。

## 真实保存版本检查与开发首窗

主代理通过实际 `http://127.0.0.1:3011` Terre 服务完成两个已保存作品的只读检查，报告字节及摘要另列在自动汇总的非计数证据中。不是临时 HTTP 协议夹具，也不执行剧情：

| 作品报告 | 实际结果 | 可定位内容 |
| --- | --- | --- |
| [路线检查实验](local/round27/live-terre-lab-inspect.json) | 2 场景、4 静态引用、2 错误、0 警告 | `start.txt` 第 5 行缺少 `missing_label`；`章节/车站.txt` 第 3 行调用不存在的 `章节/未完成.txt` |
| [条件作品副本](local/round27/live-terre-conditional-inspect.json) | 4 场景、11 静态引用、0 错误、2 警告 | 两个条件选择保留 `[trust>=5]` / `(trust>=5)`，各提醒条件未计算；中文结局及调用场景文件引用均存在 |

这里的 11 是脚本引用数量，不能写成 11 条已走通的玩家内容路线。两份报告的 `executed` 均为 false，工作区身份一致；静态“无错误”仍保留条件警告。

开发脚本的窗口启动方式修正为 Normal 后，主代理正常关闭旧实例并确认 3011 无监听，再启动 PID 26716。UTC `2026-11-05T05:33:02.672Z` 的[开发首窗截图](local/round27/development-launcher-first-window.jpg)显示 MakeNovel Studio 游戏列表，[原始事件](local/round27/native-events-in-progress.json)记录窗口及开发 `electron.exe` 路径。此项只证明开发入口首次启动显示窗口，不能替代后续 0.0.27 包或独立玩家验收。

同一开发入口中，快捷键实际打开新版工作台，UTC `05:46:47.605Z` 的[检查画面](local/round27/development-workbench-inspection.jpg)显示条件作品 4 场景、7 对白、0 错误、2 提醒及 11 处引用。随后检查含故意错误的实验作品，点击缺失中文场景的问题；UTC `05:48:43.653Z` 的[定位画面](local/round27/development-workbench-line-jump.jpg)显示 `章节/车站.txt` 第 3 行 `callScene` 高亮。操作只读取保存版本，未修改作品；仍是开发窗口证据，不记作最终包验收。

## 已完成的构建来源检查

[Terre 链检查](local/round27/patch-check.log)通过 19/19，[runtime 链检查](local/round27/patch-runtime-check.log)通过 10/10。本轮未新增 vendor 补丁，继续沿用第二十六轮登记的两条链。

[runtime 受控构建](local/round27/baseline-build.log)产生 25 项引擎文件，engine SHA256 为 `198dd456168de0a7572eb732fc8f919450d5b235d36da40c2604eaa152cf5fea`。[editor 受控构建](local/round27/editor-build.log)记录 408 项源码、255 项输出，已同步 25 项 runtime 文件并保留模板 `game`。构建日志中的大 chunk 提示未使构建失败。

[桌面构建](local/round27/desktop-build.log)再次核对两条补丁链、25 项 engine 及 editor 收据，最终返回 `verified:true`。产物为 `.local/desktop-packages/MakeNovel Studio 20261105-135044-bda052`，版本 0.0.27，Electron 45.1.0 / Node v22.17.0，收据登记 36,292 个内容文件；这个数字不包含收据自身，也不与后续完整目录或来源映射数量混算。

[首次启动收据](local/round27/studio-first-launch.json)记录 UTC `2026-11-05T05:54:27.4982608Z` 启动该包的 `MakeNovel.exe`，PID 13820，TEMP 工作目录、仅 Windows 系统 PATH，使用 `.local/round27-author` 与 `.local/round27-desktop`，服务端口 3011。这是包进程启动记录，窗口和操作完成情况按后续事件另记。

## 正式 Studio 包内作者操作

本节来自主代理的实际 Computer Use 操作及[正式原生验收记录](local/round27/native-acceptance.json)。记录汇总 30 张原始截图（开发 3、正式 Studio 14、独立玩家 13）的实际时间、窗口与程序路径、文件大小、JPEG 尺寸和 SHA256，组织成 13 项有界观察；[原始事件列表](local/round27/native-events-in-progress.json)已在正常退出后停止追加。截图、观察及包审计不加入自动测试 262 的计数。

本轮作者目录是独立的 `.local/round27-author`，包括第二十六轮条件作品副本和故意保留缺失目标的实验作品；[夹具记录](local/round27/fixtures-before-native.json)保存复制来源与文件摘要。旧选择、分支、场景和素材均为预置；本轮真实 GUI 创作的是 `memory.txt` 中新增的一句对白及重新封存，不能将副本写成整部作品由本轮 GUI 原创。

| 正式程序操作 | 已观察结果 | 截图 |
| --- | --- | --- |
| 包启动与工作台 | Studio 游戏列表出现；Ctrl+Shift+K 打开工作台，条件作品显示 4 场景、7 对白、0 错误、2 提醒和 11 引用 | [Studio](local/round27/studio-package-home.jpg)、[作品检查](local/round27/workbench-conditional-inspection.jpg) |
| 错误定位及报告保留 | 实验作品显示 2 错误；点击中文场景问题后展开 `章节/车站.txt` 第 3 行并高亮，返回检查页仍保留原报告 | [问题](local/round27/workbench-lab-inspection.jpg)、[定位](local/round27/workbench-lab-line-jump.jpg)、[返回报告](local/round27/workbench-report-retained.jpg) |
| 场景搜索 | 输入 `memory` 后目录仅保留 `memory.txt`，通过目录选中场景 | [搜索](local/round27/workbench-scene-search.jpg) |
| 生成并审阅 | 在原 `return` 之前准备一条林的“【回忆深处】这句约定，我们都没有忘记。”对白，差异显示新增行与新身份，没有删除原行 | [差异](local/round27/workbench-proposal-review.jpg) |
| 校验与明确提交 | 校验后提交按钮启用；原生确认框可见，确认期间导航禁用；确认后报告提交成功并清除旧提案状态 | [校验](local/round27/workbench-proposal-validated.jpg)、[确认](local/round27/workbench-commit-confirmation.jpg)、[结果](local/round27/workbench-commit-success.jpg) |
| 提交后重读 | 场景变为 5 行、3 节点，新对白位于原对白与 `return` 之间 | [重读节点](local/round27/workbench-reopened-nodes.jpg) |

[提交前磁盘核对](local/round27/author-before-commit.json)于 UTC `06:00:29.973235` 确认生成提案后仍等于复制基线，尚未写盘。[作者源码审计](local/round27/author-source-after-native.json)于 UTC `06:03:08.961706` 确认 `memory.txt` 从 236 增至 370 字节：原 2 个节点身份保持、新增 1 个身份；移除新增行后精确还原原始字节。旧轮次作者目录 18 文件和实验作品 3 文件保持；本轮条件作品副本仅 `memory.txt` 与重新封存的 manifest 变化。这是字节审计与界面行为的相互佐证，不把文本输入等同于本轮真实中文 IME 组合事件验收。

[紧凑截图](local/round27/workbench-compact-inspection.jpg)是 Windows 贴靠后的实际 **853×595** 画面，检查页场景导航、摘要卡和按钮可见，未观察到横向溢出。后续工具激活恢复正常窗口大小，因此本轮只登记该静态布局观察，不宣称完整紧凑交互、精确 820×600 或 DPI/屏幕矩阵完成。

## GUI 封存、导出与 Studio 关闭

Studio 原生创作工具菜单[重新封存](local/round27/studio-resealed.jpg)记录 14 个作品文件，旧清单备份保留。随后实际 GUI 导出打开[新导出目录](local/round27/studio-native-export-folder.jpg)：`.local/round27-author/Exported_Games/conditional-workshop-2026-11-05T06-03-00-817Z-bc77db5c`。

[导出收据](local/round27/native-export-receipt.json)从该目录原字节复制，`status=success`，projectId 为 `7a3bfd60-7b1c-4d35-969a-b47b91079abe`，92 项 ASAR 文件，archive SHA256 `33439f9e7ffecdd97202665bd6d1197891ef880d22d5c07e46b2f16de76d105e`；manifest 为 `61621b3207b015a58fa8df09cbca2c0d8da7f88560be6c267749a8c981edb27f`。这是 Studio GUI 导出，不是 CLI 替代操作。

Studio 随后正常关闭；[关闭后现场](local/round27/studio-closed-processes.json)在 UTC `2026-11-05T06:03:51.7911811Z` 记录相关进程与监听为空。

## 独立玩家与正常重启恢复

随后使用这次 GUI 导出的 `WebGAL.exe`，以 TEMP 工作目录、仅 Windows 系统 PATH 和新 `.local/round27-player-branch` profile 启动；[首次启动](local/round27/player-first-launch.json)记录 UTC `06:04:55.7507675Z`、PID 32156。实际[标题](local/round27/player-fresh-title.jpg)正常显示，继续游戏初始灰色；全过程为独立程序窗口。

高信任选择“回忆”后，通过一层 `callScene` 进入 `memory.txt`。原第一句完整显示时保存普通槽 1；推进显示本轮新增第二句时手动快速存档；再推进，经 `return` 回主场景共同汇合。这为三种恢复方式建立了不同的预期位置。

玩家随后正常关闭；[重启前进程核对](local/round27/player-before-restart-processes.json)在 UTC `06:10:11.1492467Z` 记录空进程清单，[同包同 profile 重启](local/round27/player-restart-launch.json)于 `06:10:12.0440888Z` 启动 PID 3580。以下三个入口在这**一次正常重启后**分别验证，不写成三次不同重启：

| 验证 | 实际恢复及后续 | 截图 |
| --- | --- | --- |
| 本轮新对白与存储位置 | 普通槽 1 保存原第一句，手动快档保存新第二句；新对白说话人为林，随后正常返回共同汇合 | [普通槽](local/round27/player-ordinary-slot1-created.jpg)、[新对白](local/round27/player-memory-second.jpg)、[手动快档](local/round27/player-quick-save-second.jpg)、[重启前汇合](local/round27/player-merge-before-restart.jpg) |
| 标题 Continue | 恢复主场景共同汇合，与普通档及手动快档的场景位置不同 | [Continue 汇合](local/round27/player-restart-continue-merge.jpg) |
| 手动快速读档 | 恢复被调用 `memory.txt` 的第二句，继续推进实际返回主场景汇合 | [快读第二句](local/round27/player-restart-quickload-second.jpg)、[返回汇合](local/round27/player-quickload-return-merge.jpg) |
| 普通槽 1 | 恢复原第一句及说话人林，再推进新第二句，通过 `return` 到共同汇合，最后 `end` 回标题 | [普通读档](local/round27/player-restart-ordinary-first.jpg)、[第二句](local/round27/player-ordinary-next-second.jpg)、[汇合](local/round27/player-ordinary-return-merge.jpg)、[标题](local/round27/player-ordinary-ending-title.jpg) |

玩家最后用 Alt+F4 正常退出；[最终现场](local/round27/native-finished-processes.json)于 UTC `2026-11-05T06:17:15.1977088Z` 记录 Studio/玩家相关进程与监听均为空。这一轮证明的是正常退出和重启、一层调用栈及三种不同保存位置；两层嵌套恢复只引用自动测试。没有据此增加强退、物理断电、真实中文 IME、声音试听、完整三条剧情路线重跑、紧凑窗口交互或干净机器/离线验收结论。

## 包、来源与资料终检

[正式包审计](local/round27/package-integrity-baseline.json) **10/10** 检查通过：Studio 全部内容与来源、8 项生成文件、打包后的路线检查模块、editor 源码/输出、播放器壳与 GUI 导出 ASAR、当前作品清单及两条补丁来源均对应。历史字段名 `cli` 指本次 Studio GUI 导出，报告明确解释，不能据此改写为 CLI 导出。

| 审计对象 | 实际值 |
| --- | --- |
| Studio 完整目录 | 36,293 个物理文件、1,139,455,027 字节；包含 36,292 内容文件与收据 |
| Studio 来源映射 | 36,294 项；与物理文件数是不同集合 |
| Studio 收据 SHA256 | `ccc96030b0f0e8fe33da8050cd75ab7329c9abadaafa91809d40f51045f0992a` |
| GUI 导出玩家目录 | 81 个物理文件、312,980,974 字节 |
| 玩家 ASAR | 92 项文件，其中非 public 51、解包 native 8 项 |

基线采样时间为 UTC **06:03:44.805–06:04:34.380**：已晚于 Studio 作者操作与 GUI 导出，在首次独立玩家启动之前，不是“所有 GUI 操作前的基线”。[运行后包比较](local/round27/package-integrity-final-20261105T061633238688Z.json)于 `06:16:33.238688–06:17:44.681348` 核对两包文件集合、大小及 SHA256 全部保持，无新增、缺失或变化。

[作者与来源终检](local/round27/source-author-final-2026-11-05T06-16-33-152Z.json)于 UTC `06:16:33.152–06:16:54.571` 确认作者目录 18 文件及封存保持，Studio 36,294 项来源仍与当前文件相符。包与来源审计不读取玩家 profile；恢复结论来自上面的实际窗口操作。

[最终资料保留检查](local/round27/preservation-after.json)于 UTC `2026-11-05T06:17:51.806411+00:00` 确认既有资料 **2,588 项**保持、私有输入未跟踪。构建、窗口行为、源码与资料保持分别记录，不把任何一类证据替代其他类别。
