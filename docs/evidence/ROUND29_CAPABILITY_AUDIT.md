# 第二十九轮：桌面创作能力核验与便捷预览

日期：2026-11-06（Asia/Shanghai）。开发版本 **0.0.29**。本报告回应[上一轮保留的七项问题](../CAPABILITY_AUDIT_NEXT.md)，区分源码已经实现的能力、自动验证和正式程序的实际操作。**本批完成并在下述边界内通过：443/443代码测试、受控构建、10组原生观察、10个真实包内CLI阶段、完整包/来源终检及4992项旧资料保全。** 原生记录覆盖保存预览、人机接力、隔离双实例、工作台、GUI交付与独立玩家完整`[1,1]`路线；自动结果与原生结论分别汇总。本轮不修改旧轮次证据，也不把旧版窗口当作新版验收。

## 七项问题的当前答案

| 用户问题 | 源码核验结论与本轮完善 | 尚不能据此声称的能力 / 本轮实机状态 |
| --- | --- | --- |
| 能否用界面编辑内容，并实时以游玩形式预览，有哪些便捷功能？ | 已有图形与源码编辑、内嵌舞台、从指定句发起预览、独立 F6 游玩窗口。本轮把“保存并预览当前句”和 `Ctrl+Shift+Enter` 接到真实保存回执；实时预览开关在成功保存后才同步。增加 F7 返回编辑器、F8 经确认重新载入当前游玩窗口。 | “实时”指保存成功后的受控同步，不是每次按键立即写盘或跳句。实际已观察内嵌与 F6 独立窗口的新对白，图形保存按钮、普通 Ctrl+S 自动预览、Ctrl+Shift+Enter、F7 与 F8 通过。脏稿不写盘、冲突保留已实测；源码模式专门实机与断线场景未重验。 |
| AI 接口是否完善，Codex 能否用命令行获得信息？ | 已提供本地 JavaScript API 和 JSON CLI，支持查询、静态检查、有界剧情执行，以及“提案 → 审阅 → 校验 → 提交”。本轮增加机器可读发现、逐命令帮助、三份 JSON Schema、选定服务连接诊断，共 16 个 CLI 命令。 | 是有明确边界的作者接口，尚未覆盖全部编辑功能；没有内置模型聊天、模型/密钥托管或 MCP 服务。正式包内 Node/CLI 已实际完成发现、帮助、三份 Schema、doctor、项目/场景/源码读取及提案审阅、校验、提交；结构化收据分别保留。 |
| 是否有方便 AI 使用的接口说明文档？ | [AI 创作指南](../AI_AUTHORING.md)、[作者工具契约](../../integrations/author-tools/README.md)、[路线执行契约](../../integrations/story-runner/README.md)提供入口、最短工作流、输入输出、失败和恢复说明；`discover`、`schema` 与 `<命令> --help` 可离线读取。 | 文档和 Schema 不替代原生语义、身份、字节、修订与操作重放校验。开发源码中的新帮助不会自动出现在旧发行包；最终包的发现、`source --help`及三份 Schema 已实际读取通过；全部命令帮助的契约另由自动测试覆盖。 |
| AI 能否完全不使用 Computer Use 操作一切？ | 已支持的查询、有限改稿和剧情控制流可直接用 CLI/API；封存与导出另有仓库工具。无需为这些已覆盖操作模拟界面。 | **不能概括为全部功能可调用。** 新建作品/场景、资源管理、完整分支向导、任意节点删除/重排等未纳入同一受控作者契约；真实视觉预览、播放器菜单和存档操作尚无对应 author-tools 控制接口。 |
| AI 与人类修改是否互通？ | 两者使用同一保存源码、原生解析和稳定节点身份；提交同用带 `expectedRevision` / `expectedWorkspaceId` 的保存事务。GUI 重新获焦/检查磁盘后读取外部修改；有未保存草稿时保留草稿并提示冲突。 | 互通的是保存版本；窗口未保存草稿和工作台输入稿不是 AI 可直接读取的磁盘源码。没有多人自动合并。GUI → CLI → GUI 双向接力、过期提案拒绝、脏稿保留及下载备份后载入磁盘版本已实测通过；这不是多人自动合并。 |
| 能否同时打开不同的制作中游戏？ | 桌面配置允许分别设置作者库、桌面 profile 和服务端口；本轮已以两个隔离 Studio 进程各编辑一件作品，分别核对保存与预览。 | **同一 Studio 仍只有一个主编辑窗口及共享 activeGame。** 两个隔离实例不等于同一实例原生多项目编辑。两个实例同时运行、分别读取和改稿、乙预览不影响甲、甲F7返回正确编辑器已实测；作者终检确认两作品只发生各自授权修改。 |
| 制作工具界面能否美化？ | 主编辑器已有主题、字体/字号和预览显示设置。本轮针对工作台改进固定状态、路线入口/选择摘要、待选项位置、长对白键盘滚动区、返回编辑器按钮，并调整元信息字号、间距和长文本换行。 | 这些是现有结构内的可用性改进，尚未统一主编辑器、工作台、播放器的全部视觉系统。默认窗口及813×815窄宽截图下的路线摘要、键盘滚动、返回并保留工作台状态已实测；未完成820×600最小高度或全DPI验收，错误跳转与待选项前置仅有自动测试。 |

## 保存与预览的具体边界

新增入口先保存当前 SceneDocument，再核对回执成功、保存文本与修订仍匹配当前文档，才发送当前物理句。保存期间出现新输入、切换场景、IME 组合、错误、冲突或项目内其他草稿屏障时，不把旧请求当作当前内容播放。断线或阻挡时明确显示“已保存，未发送”或预览暂停；发送结果仅说明请求发出，不声称收到了渲染确认。

实时预览开关原已存在，本轮补齐它与 `saving → saved` 成功变化的实际联系，每个保存修订最多同步一次。初次读取、窗口重新获焦后的外部重读、未保存文本不触发自动跳句；手动“保存并预览当前句”不要求开启实时预览。核心实现见 [savedPreview](../../vendor/WebGAL_Terre/packages/origine2/src/pages/editor/SceneDocument/savedPreview.ts) 与 [useSavedScenePreview](../../vendor/WebGAL_Terre/packages/origine2/src/pages/editor/SceneDocument/useSavedScenePreview.ts)。具体阻挡规则由控制器和编辑器交互测试覆盖，正式计数以下文统一日志为准。

F6 仍在原生桌面窗口中打开当前作品。独立预览接收与活动作品相符的命令，状态查询由内嵌预览回答；活动作品标识缺失时沿用已有兼容降级，不能把它描述成覆盖所有异常状态的多项目隔离保证。F7 返回原编辑器，不关闭工作台或清除稿件；F8 仅对当前独立游玩窗口提供确认后重载，离开未存档游玩位置，编辑器未保存修改不会凭重载进入作品。桌面入口见 [main.cjs](../../desktop/main.cjs)。

## 作者接口覆盖与返回规则

| 类别 | 当前入口 | 返回与边界 |
| --- | --- | --- |
| 发现和说明 | `capabilities`、`discover`、`schema`、`commands`；`help <命令>` / `<命令> --help` | 离线 JSON；原生命令可查询不代表都能由提案插入。三份 Schema 分别描述操作数组、生成的完整提案、路线计划。 |
| 连通性与读取 | `doctor`、`projects`、`assets`、`source`、`scenes` | 显式选定 loopback 服务；兼容默认 3001，独立 Studio 通常 3011，双实例须各传实际端口。素材只列类别顶层元数据，不验证解码或声音。 |
| 诊断与路线 | `diagnose`、`inspect`、`run-story` | 静态检查不执行条件；路线使用生产控制流，报告有界初态与选择序列，不绘制舞台或播放声音。 |
| 有限改稿 | `propose`、`review`、`validate`、`commit` | 单场景三种操作：登记身份、按身份改对白、插入允许命令。完整提案重放、精确审阅摘要、修订/工作区/资源再次校验后才提交。 |
| 独立配套工具 | 作品清单工具、`game:seal`、`game:export` | 有各自参数、来源与封存/导出要求，不计为上述 16 个命令，也不假定错误格式完全相同。 |

`doctor` 仅核验实际访问的 profile、作品目录，以及可选保存场景的字节修订/工作区；它不试写，不检查渲染、玩家或导出，不扫描备用端口。真实服务的状态读取会确保管理目录存在，因此这里的只读指不写作品、配置或迁移资料库，不表示整个文件系统绝无目录创建。诊断前后复核 profile 仍不是多请求原子事务。

JSON Schema 与生产校验已独立交叉核对：变量 map 省略或为 `null` 时归一为空对象，map 内单值 `null` 拒绝；操作1–64项、选择最多256项、变量最多128项、步数1–1000、默认256等限制保持。字符串的运行时长度使用 UTF-16 单元；JSON Schema 的 `maxLength` 仅为外层限制，不能绕过生产校验。源文本还受无损 UTF-8、NUL 与 2 MiB 字节边界约束。

成功退出不总等于内容通过：`validate` 还要看 `valid`，`inspect` 还要看错误数，`run-story` 还要看 `status` / `reason` / `omissions`。后者可在 `choice-required`、`blocked`、`limit-reached` 时正常返回。提交后仍需重读；传输结果不明确时不能盲目重放。接口来源见 [interface-contract.mjs](../../integrations/author-tools/interface-contract.mjs)、[author-tools.mjs](../../integrations/author-tools/author-tools.mjs)与 [CLI](../../integrations/author-tools/cli.mjs)。

## 工作台界面改进

固定工具栏保留当前场景和三页签，并加入简短状态及“错误详情”入口，避免长结果将状态埋到页面末尾；展开的错误详细数据仍位于正文。路线报告单独显示**实际执行入口和选择序列**，不借用当前编辑场景或后来改过的表单值。

待选项移到对白记录之前；完整对白放入有焦点标识、可用方向键和 Page Up / Page Down 阅读的滚动区，不截断内容。长路径、长对白和选项可换行，小号元信息略增字号，紧凑布局将顶部操作适当排列换行。既有页签 Left/Right/Home/End、场景上下方向键导航仍保留，不能将它们记作本轮新功能。

“返回编辑器”按钮与原生 F7 使用一致的聚焦行为，保留输入、提案和正在执行的只读请求。IPC 核对当前工作台、sender 和主 frame；编辑器关闭时明确拒绝。待确认提交与正在写入期间拒绝返回请求，不取消写入。实现与交互测试见 [工作台 UI](../../desktop/workbench-ui.js)、[原生宿主](../../desktop/workbench.cjs)、[UI 测试](../../desktop/workbench-ui.test.cjs)和[窗口测试](../../desktop/workbench-window.test.cjs)。源码/测试结论与下面的原生尺寸验收分开登记。

## 本轮材料与保全

[旧数据保全基线](local/round29/preservation-before.json)记录 **4992** 项，包含旧作者/玩家资料、Round28 既有证据与用户私有输入的摘要；不重建或覆盖。[最终比较](local/round29/preservation-after.json)于UTC 2026-11-06 05:06:49（本地13:06:49）通过4992项，私有输入仍未跟踪；没有用重建基线替代检查。

[夹具收据](local/round29/fixtures-before-native.json)记录两份全新作品：`.local/round29-author-a/games/seaside-letter`（《协作验收 · 海边来信》）与 `.local/round29-author-b/games/mountain-diary`（《并行验收 · 山城日记》）。它们由现有短篇生成器准备，具有不同 projectId 和开场标记；不是从空白作品逐步 GUI 创作，也未复制旧玩家资料。桌面数据使用独立的 `round29-desktop-a` / `round29-desktop-b`；实际端口分别3011和3012，分别由[甲恢复启动](local/round29/studio-a-resume-launch.json)、[乙启动](local/round29/studio-b-first-launch.json)及包内doctor确认。

旧 **0.0.28** 正式包已只读打开作品甲，留下四张对照：[首页](local/round29/baseline-home.jpg)、[主编辑器](local/round29/baseline-editor.jpg)、[视图入口](local/round29/baseline-view-controls.jpg)、[已有设置](local/round29/baseline-settings.jpg)。它们证明改进前控件与布局，不能证明0.0.29功能。[原始事件](local/round29/native-events-in-progress.json)按实际操作时间记录，最终汇编将四张旧包基线单列；文件名沿用采集阶段名称，结论以最终汇总为准。

## 正式自动验证：443/443

本轮按八个唯一入口汇总。预览 agent、UI agent、API agent 的定向集合、重复运行、语法检查、构建和截图不再另加；尤其不能把工作台38项、作者工具定向86项再加到相应完整入口。

| 唯一入口 | 通过 | 本轮正式日志 |
| --- | --- | --- |
| `test:desktop` | 116 | [桌面完整套件](local/round29/desktop.log) |
| `test:desktop-packaging` | 10 | [桌面制包辅助](local/round29/desktop-packaging.log) |
| `test:author-tools` | 86 | [作者核心与真实 CLI 子进程](local/round29/author-tools.log) |
| 保存后预览控制器与实际 hook | 15 | [保存预览](local/round29/scene-preview.log) |
| `test:source-input` | 13 | [源码编辑交互](local/round29/source-editor.log) |
| `test:graph-input` | 134 | [图形编辑交互](local/round29/graph-input.log) |
| SceneDocument / draft core | 66 | [文档与草稿核心](local/round29/scene-documents.log) |
| message boundary | 3 | [消息边界](local/round29/scene-messages.log) |

[正式自动汇总](local/round29/automated-summary.json)由[输入清单](local/round29/automated-summary-input.json)与 `.scratch/round29-evidence.py automated` 生成。汇编核对唯一入口、日志完整 TAP 尾段、预期分段与计数、失败/取消/跳过/todo为零、文件字节及 SHA256；只汇编已有收据，不运行测试。结果明确标注 `scope=automatic-code-tests-only`、`roundAcceptance=not-assessed-by-this-report`，构建状态另列为 `passed`，完整包/来源、作者内容和旧资料终检作为不计数证据附入；自动汇总不代替下面单独的原生验收。

[Terre 独立重放](local/round29/terre-independent-replay.json)通过20个补丁的完整应用、幂等、逆序还原与开发树一致性检查；重放树为 `871067aed1487d3a266fb5b0666d816bb2bd666b`，旧19份补丁保留，新增第20份用于保存后预览。该收据的18项重放检查不另加到443项代码测试。前端 TypeScript 检查已退出0（[日志](local/round29/frontend-typecheck.log)为空 stdout，退出码由正式执行记录提供）；runtime → editor → Studio 构建均退出0；最终0.0.29包首次启动前与全部程序退出后的完整文件/来源核对均通过。

## 正式构建与已完成原生接力

[运行引擎](local/round29/baseline-build.log)、[编辑器](local/round29/editor-build.log)和[桌面包](local/round29/desktop-build.log)依次构建通过。新包 `MakeNovel Studio 20261106-014046-16b5e1` 为0.0.29，包含36,302内容文件加收据，共36,303文件；Electron45.1.0、内置Node22.17.0。

[完整包首次基线](local/round29/studio-integrity-baseline.json)在 UTC 2026-11-05 17:45:58.390–17:46:37.269（本地11月6日01:45:58–01:46:37）采样，发生在新包首次启动之前：36,303文件、1,139,808,758字节，36,462来源映射全部一致；编辑器410源/255输出、runtime514源/25引擎文件以及20份Terre/10份runtime补丁来源通过。中断前[首次启动](local/round29/studio-a-first-launch.json)已创建窗口，但没有新版GUI改稿；中断后确认程序已关闭，再于 UTC 11月6日04:23:35（本地12:23:35）用[恢复启动记录](local/round29/studio-a-resume-launch.json)继续。不能把首启时间当作下面操作的时间。

主代理用 Computer Use 操作原生窗口，当前[逐步事件](local/round29/native-events-in-progress.json)已证明：

- **保存版预览**：图形界面输入“【界面改稿甲】等灯亮了，我们一起出发。”时显示未保存草稿，预览仍为原开篇，磁盘修订保持 `e0967434…`；点击“保存并预览当前句”后，实际画面出现新对白。开启自动预览后，第二次界面改稿通过普通Ctrl+S保存，内嵌预览显示“【自动预览甲】灯亮以后，我们一起去看海。”。
- **CLI接力与旧提案保护**：包内CLI读取GUI保存版，制作并审阅旧提案；GUI后续保存后，旧提案提交返回 `REVISION_CONFLICT`，前后源码和workspace保持不变。重新提案、审阅、校验和明确提交成功，F7返回编辑器后干净文档载入“【CLI改稿甲】海风送来回信，我们一起出发。”；外部读取没有自动打断旧预览。显式Ctrl+Shift+Enter后，F6独立窗口实际显示这句新内容。
- **脏稿冲突保护**：GUI保留“【本地未保存稿】这段文字需要在冲突时保留。”的同时，CLI提交另一磁盘版本；F7返回显示“文件冲突-草稿已保留”，原稿仍在，保存和预览按钮禁用。经原生保存对话框把2052字节[草稿备份](local/round29/gui-conflict-draft.txt)写入后，明确“已备份，载入磁盘版本”，界面显示CLI新版本并恢复已保存状态。
- **独立窗口便捷操作**：F6聚焦既有独立游玩窗口，F7返回编辑器；F8先显示重新读取已保存作品的确认信息。确认后窗口重载并再次显示保存版本。受已连接的预览同步影响，画面仍定位当前句，**本次不声称F8回到标题，也未借此验证玩家存档**。

### 实际包内 CLI 收据

每个阶段使用新包自带Node与CLI，从TEMP、系统PATH运行，显式连接对应origin；保留原始stdout/stderr、退出码、来源hash、前后修订及workspace。检查与提案阶段不写作者源码；提交阶段只接受指定提案的精确审阅摘要。下表不是新增代码测试计数。

| 阶段 | 实际结果 | 收据 |
| --- | --- | --- |
| 甲库离线发现及真实读取 | 通过，保存源码与workspace不变 | [inspect-a](local/round29/live-cli-inspect-a/receipt.json) |
| 基于GUI保存版准备旧提案 | 提案/审阅/校验通过，不提交 | [stale-proposal-a](local/round29/live-cli-stale-proposal-a/receipt.json) |
| GUI后续保存后提交旧提案 | 只接受REVISION_CONFLICT，当前源码保持 | [stale-reject-a](local/round29/live-cli-stale-reject-a/receipt.json) |
| 供干净界面重读的新提案与提交 | 精确审阅摘要提交通过，重读与提案一致 | [提案](local/round29/live-cli-clean-proposal-a/receipt.json)、[提交](local/round29/live-cli-clean-commit-a/receipt.json) |
| GUI未保存稿存在时的新提案与提交 | 磁盘提交通过，GUI随后保留本地冲突稿 | [提案](local/round29/live-cli-conflict-proposal-a/receipt.json)、[提交](local/round29/live-cli-conflict-commit-a/receipt.json) |

## 双实例、工作台与GUI交付

甲实例继续运行时，第二个相同Studio包进程以独立作者库、页面数据和3012端口启动乙作品。乙GUI保存并预览新的“【界面改稿乙】”开场，甲的独立预览仍显示甲的CLI对白；两个服务同时监听。甲预览F7仍正确返回甲的`seaside-letter`编辑器。[乙初读](local/round29/live-cli-inspect-b/receipt.json)、[并行甲复读](local/round29/live-cli-dual-inspect-a/receipt.json)、[并行乙复读](local/round29/live-cli-dual-inspect-b/receipt.json)均通过，连同前表共**10个真实包内CLI阶段**，不计入443项代码测试。此结论限于两个资料目录和端口均隔离的实例，不是同一Studio的多编辑窗口。

工作台默认窗口实测固定作品/场景、导航、状态和返回入口。实际执行`start.txt`、选择`[1,1]`，得到27步、13句对白、2次选择及6项明确省略的演出；报告使用实际执行入口与选择，未将控制流结果当成画面或声音验收。聚焦完整对白区按End后，内部滚动到结局第8行，固定顶栏和统计仍可见。窄宽捕获尺寸**813×815**下状态和返回按钮换行、路线摘要及对白仍可读；尝试最小高度调整未形成820×600有效证据，不能据此宣称最小高度通过。返回按钮和工作台F7均在双实例环境正确聚焦甲编辑器，再回工作台时`[1,1]`、13句结果与滚动位置保留。错误详情跳转与待选项前置有自动测试，本轮没有原生专项操作。

甲作品通过GUI封存14项，再从菜单导出为可执行文件。原生事件中的`gui-export-complete`截图是回到编辑器后的状态，**不是导出结果页面**；成功与内容对应由导出收据和[游戏包基线](local/round29/gui-game-integrity-baseline.json)独立证明。导出目录为`seaside-letter-2026-11-06T04-40-39-540Z-406dfdbe`，外层81文件、312,984,553字节，ASAR92项；采样UTC04:46:27–04:46:29，发生在本次独立播放器启动前。ASAR SHA256为`0708628bdf5999cd288ceaf127c5785930cc88a19691e685aa207a4c2457cb84`，甲manifestHash为`7d00e8615dc7183bd91842fb12720d630172baaea3072d9d48b77b23bc474272`。

根代理确认本批最终作者状态后，[内容终检](local/round29/author-content-final-2026-11-06T04-58-54-642Z.json)与[作者快照](local/round29/authors-final-2026-11-06T04-58-54-675Z.json)通过：每部18文件，甲仅修改开篇指定节点和随后封存的manifest，其余16文件相同；乙仅修改开场对白，其余17文件相同。每部3场景、36唯一节点、原BOM/CRLF及非目标原文均保留。下载冲突稿2052字节与GUI未保存版本精确一致，SHA256为`bc52a9ed412ad408a10cf459701612ae86a1729cfc7d1288adf72332f0372270`。甲封存校验有效；**乙改稿后未重新封存，旧manifest校验明确失效，不能将乙写成有效封存或可交付版本。**

## 脱离编辑器的独立游戏验证

关闭两个Studio及其3011/3012服务后，使用[启动收据](local/round29/player-a-first-launch.json)从TEMP工作目录、仅Windows系统PATH与新的`.local/round29-player-a`启动GUI导出的`WebGAL.exe`。实际游玩中[进程记录](local/round29/processes-independent-player-running.json)只有该游戏进程族，编辑器服务监听为空；这不是浏览器页，也未依赖开发服务。

Computer Use 从中文标题菜单开始，按Space推进、鼠标选择`[1,1]`，完整经过13句对白、两次选择和共同汇合，看到人机接力后的最终节点“【CLI冲突测试甲】海风和灯火，会替我们记住今晚。”，进入“寄出的明天”结局并显示晨光背景。最后一句后Space正常执行`end`返回标题。对应7张独立玩家截图与事件保留在原生记录；本轮只重验此一条完整路线，其他结局不借用上轮证据计入本批。

随后Alt+F4正常关闭，最终[进程记录](local/round29/processes-after-final-close.json)于UTC **2026-11-06 05:04:34.7227364**（本地 **13:04:34 +08:00**）显示相关程序与所核对监听为空。本次没有实际音频、IME、玩家存读档、重启或强退验证。

## 最终验收与明确边界

| 核验范围 | 当前结论与仍待取得记录 |
| --- | --- |
| 正式新版包 | 已构建、原生启动与运行前后完整比较通过；36,303文件集合/大小/hash保持，36,462源码映射一致。 |
| 保存与预览 | 图形保存当前句、Ctrl+S自动预览、Ctrl+Shift+Enter、F6/F7/F8、冲突阻挡通过；未扩展为源码入口专门实机或断线全矩阵。 |
| 人机接力 | GUI保存→包内CLI读取、提案/审阅/校验/提交→GUI重读、旧提案拒绝及脏稿保护通过。 |
| 双实例 | 两个隔离资料库/页面数据/端口同时运行，各自保存/预览、甲F7归属及CLI复读通过；作者最终差异符合授权。 |
| 工作台布局 | 默认及813×815窄宽、实际路线统计、End键内部滚动、返回/恢复工作台状态通过；820×600、错误跳转、待选项专项未实机验收。 |
| 交付与收尾 | GUI封存/导出、作者终检、独立玩家完整[1,1]及正常关闭通过；游戏81文件、Studio36,303文件与源码终检通过，4992项旧资料保持。 |

[最终原生验收](local/round29/native-acceptance.json)由[输入清单](local/round29/native-acceptance-input.json)汇编，状态为`passed-with-explicit-boundaries`：10组实际观察引用31张新版截图，其中Studio19张、Studio独立预览5张、独立玩家7张；另列4张0.0.28对照，不计入新版通过。22份辅助收据包含10个包内CLI阶段、启动/运行进程、包完整性、作者差异和保全；这些数量均不加到443项代码测试。

[Studio运行后终检](local/round29/studio-final-2026-11-06T05-04-50-671Z.json)于UTC05:05:47结束，36,303文件/1,139,808,758字节相对首次基线无新增、缺失或内容变化，36,462来源映射仍与当前冻结源码一致。[游戏运行后终检](local/round29/game-final-2026-11-06T05-04-50-674Z.json)确认81文件/312,984,553字节全部保持，18项作者源文件仍等于导出时版本。核对文件不替代原生行为，也不代表干净机器、离线或普通用户发行验收。

`.scratch/round29-evidence.py`只校验并汇编已有材料，不重跑产品测试或操作程序。每个原生主张须引用当前版本事件；图像头仅提供尺寸元数据，不替代根代理的视觉判断。汇编器兼容实际进程收据的`checkedAtUtc`字段，并优先使用该原始时间；没有修改进程事实。自动与原生两份最终汇总使用同一汇编器SHA256 `d1e274f9c39d40b060248165d2fd92a149ee94d33e589694c591436db1d50626`。

本轮不自动扩大为全功能 AI 控制、多人协同自动合并、同一 Studio 多编辑主窗口、每次按键即预览、真实系统 IME/声音重验、强退/完整故障恢复、干净机器发行或全 DPI 验收。此前已有结果仍以各轮原始证据为准，本轮未重验的内容不能记作新增通过。
