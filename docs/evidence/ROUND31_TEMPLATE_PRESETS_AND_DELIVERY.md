# 第三十一轮：模板首次预览、演出预设与游戏交付

日期：2026-11-06。版本：0.0.31。实现、最终 v2 构建及本批有限原生验收已完成。模板首选/重载、GUI/AI 接力、代表性演出、F6 完整短篇、GUI 封存导出和 ZIP 解压后的独立游玩均有直接证据。编辑、程序内预览和独立游戏继续使用程序窗口；自动测试、文件审计与原生观察分别记账。

## 本轮实现

### 模板首次预览

模板编辑器使用专用预览会话。组件首次选择可在连接前排队，就绪后展示最后选择的样例，无需先点击“开始游戏”；连接、加载、就绪和重连状态可见，并提供“重新载入预览”。会话销毁与重连保持明确边界，避免旧请求影响其他预览。

模板样例不读取、恢复或写入真实玩家库，也不作为真实游戏的存读档入口。它与实际作品的封存身份、玩家兼容性检查分开；不以放宽玩家初始化保护来解决首次预览。

### GUI 与 AI 共用的 11 个演出预设

背景提供柔和淡入、从左滑入、柔焦显现、直接出现；静态立绘提供淡入、从左入场、从右入场；立绘动作提供跳一下、左右晃动、轻轻点头、短促震动。GUI 和 AI 使用同一目录与构建器，目录包含用途、适用目标、默认值和参数范围。说明及完整 ID 见[演出预设](../PERFORMANCE_PRESETS.md)。

选择预设和调节参数不立即改稿，“应用预设”一次写入，可一步撤销/重做；仍需保存后从效果前一句游玩以观察完整动画。未知或高级源码沿用原有保护，本地导演草稿不越过其时长编辑边界。

动作相对执行前的计算布局运行，结束复位，保持缩放、旋转等原属性；提前结束与重复执行不累积偏移。转场使用受限内联帧，旧动画文件名保留原语义；退场透明度从实际旧对象当前值开始，不把 0.75 突变为 1。新图片不会追改旧图片的退场配置，旧对象仍按此前设置退出。字段、对象键、幅度和总时长严格校验；未新增白幕、百叶窗等尚未实现的 shader 效果。

### 素材、配置与 AI 接口

作者工具扩展为 **25 个命令、8 份 Schema**，新增递归素材目录、媒体导入、配置读取/更新、预设发现和预设操作生成。Codex 等可直接调用 CLI/JavaScript 接口，读取结构化结果；契约与示例见[AI 作者说明](../AI_AUTHORING.md)。

媒体导入仅创建不存在的安全目标，拒绝覆盖与路径越界；单次最多 16 MiB，按类别和基本文件签名检查，再通过临时文件和无覆盖发布写入。它不提供删除/替换，也不把签名检查当成完整解码或播放验收。

配置修改使用作品库身份与字节修订进行比较后写入（CAS），明确区分预览与提交；只改允许字段，保留无关原文、BOM 和换行，`Game_key` 不可改。GUI 与 AI 共用保存版本保护。GUI 冲突时保留当前编辑会话内已形成的合法 `pendingText`，供复制后重新载入磁盘；本地格式非法的原始输入可能尚未形成该副本，退出编辑器或进程后的持久恢复也不在保证范围。预设仍经过源码提案、审阅、校验和提交，不开放任意原始动画帧插入。

### 完整游戏 ZIP

新增“制作当前作品的游戏 ZIP…”入口，基于已成功导出的 Windows 游戏保留完整目录副本，再压缩并逐条读取核对 SHA256；ZIP 包含资源、运行库、许可证和“开始游戏.txt”，也核对原导出目录未改变。

玩家的使用方式是解压完整目录后双击 `WebGAL.exe`，无需安装 Studio、Node 或打开浏览器。这是 Windows x64 目录包的 ZIP，不能只分发 EXE，也不是单文件程序或安装器。本轮已实际制作完整 ZIP，并在关闭 Studio 和本地服务后，从独立解压目录运行完整短篇，结果见下方。

## 自动证据

按[自动测试汇总](local/round31/automated-test-summary.json)去重，**17 个入口、63 个独立测试文件、902 项通过，失败 0、跳过 0**。K 的模板 13 项替代 A 的 10 项，存档初始化 18 项复跑替代旧结果，不额外累计。只计各入口选定的完整结果，失败尝试、被替代的旧结果和相同用例复跑不重复累计。批量执行使用项目指定的 GPT-6.1 Sol / high 测试代理。

| 入口 | 通过 | 采用批次 |
| --- | ---: | --- |
| `test:desktop` | 148 | A |
| `test:desktop-packaging` | 11 | B |
| `test:template-preview` | 13 | K |
| `test:save-initialization` | 18 | K |
| `test:multiwindow-preview` | 11 | A |
| `scene-preview` | 15 | B |
| `test:performance-presets` | 19 | E |
| `test:perform-lifecycle` | 24 | E |
| `test:author-tools` | 101 | G；其中 7 项契约采用 I 复跑 |
| `test:config-editor` | 10 | D |
| `test:editor` | 196 | I，20 个套件 |
| `test:documents` | 69 | F，66 + 3 |
| `test:source-input` | 13 | E |
| `test:graph-input` | 134 | F |
| `test:runtime-restore` | 94 | E |
| `test:story-runner` | 15 | G |
| `test:short-story` | 11 | G |

预设测试调用生产解析器、构建器、动画脚本与源码事务，覆盖相对布局、重复动作复位、退场透明度、非法输入、中文空格资源路径及一步撤销。GPU 时间线和舞台宿主仍使用测试适配。后端测试使用隔离文件系统与服务，覆盖媒体并发发布、16 MiB 请求、配置版本冲突，以及真实 CLI 的导入、配置修改和预设提案提交；不等同于最终程序包验证。

前端 TypeScript 检查在 D 通过，最终运行时 TypeScript 检查在 [K](local/round31/test-k/summary.json) 通过，均不折算为测试用例数。补丁独立重放另计：WebGAL 最终 **13 个补丁 / 18 项检查**在 [L](local/round31/test-l/summary.json) 通过，替代 H 的运行时 12 补丁结果；Terre 最终 **23 个补丁 / 18 项检查**在 [J](local/round31/test-j/summary.json) 通过。L 的 552 个、J 的 661 个受检文件前后摘要分别相同；J 替代 H 的 Terre 22 补丁结果。补丁重放不代表构建或原生验收。

### 失败、修复与复跑

- **B 预设：**最初 17 项中 2 项失败。补齐真实退出路径需要的舞台测试宿主方法，并将 GUI 已支持的背景参数纳入精确白名单；同时修正旧对象退出时的透明度基准、补齐退场与未知参数回归。E 最终 19 项通过。
- **D 后端 TypeScript：**`author-assets.ts` 的 `unknown` 收窄问题使 9 个套件无法加载；显式使用返回 `never` 的拒绝函数恢复收窄。最终 I 全部 20 个套件、196 项通过，D 的部分通过不计入总数。
- **E React 测试替身：**缺少 `createContext/useContext` 和 `useId`，导致消息与图形测试入口未能完整启动。补齐测试替身后，F 的文档 69 项与图形输入 134 项通过；未启动不记作通过或跳过。
- **G 大 Buffer 断言：**后端 Jest 在默认堆限制下退出 134，未产生总计。16 MiB 文件断言改为用 `Buffer.equals` 精确比较字节后断言布尔结果，避免巨型对象比较；I 在默认堆设置下通过 196 项，不以调高堆限掩盖问题。

各批次命令、退出码、stdout/stderr 路径和替代关系均保留在自动汇总及其所指向的本地日志中。

## 构建与原生验证

### 首包构建与完整性

首包 `MakeNovel Studio 20261106-201932-981c73` 已实际构建，见[构建日志](local/round31/desktop-build.log)。[完整性基线](local/round31/studio-integrity-baseline.json)的五组检查均通过：完整文件集与摘要、登记源码对应、生成/复制组件、受控编辑器收据、运行时收据与补丁来源。该基线对应当时的 Terre 23 / WebGAL 12 补丁；不能作为后续语言层修复后源码的对应证明。

首包目录实际包含 **36,335 个文件、1,140,239,689 字节**（包含收据；构建日志登记的组件文件为 36,334）。[使用后完整性复核](local/round31/studio-files-final-2026-11-06T12-34-11-661Z.json)确认相对基线没有新增、缺失或改动文件，逐文件大小与 SHA256 相同。检查只证明本地文件与收据的对应，不代表干净机器、离线或原生功能验收。

### 首次模板选择发现遮挡

主代理通过 Computer Use 控制首包的独立 Studio 窗口，进入模板编辑器并首次选择文本框。预览状态达到就绪，界面树已生成 `WebGal` 和对话框样例文字，但实际画面仍被 **LANGUAGE SELECT** 层遮挡，见[界面记录](local/round31/native-ui/template-first-selection-settled.json)与[截图](local/round31/native-ui/template-first-selection-settled-0.png)。因此这次模板首次原生验收**不记为通过**。

修复在 `Translation.tsx` 的语言初始化 effect 开头识别专用模板会话并直接跳过玩家语言流程，不读取或写入玩家 `lang`，保留普通玩家的原有选择逻辑。K 新增回归后模板 13 项、存档初始化 18 项及运行时类型检查通过，L 最终 13 补丁独立重放通过；v2 冷启动的首次选择与主动重载已确认遮挡消失，详见下一节。

首包已正常退出并关闭服务；[v2 构建前进程记录](local/round31/before-v2-build-processes.json)中的进程和监听均为空。v2 按 runtime → editor → Studio 完成重建，三阶段日志分别为[运行时](local/round31/baseline-build-v2.log)、[编辑器](local/round31/editor-build-v2.log)和[Studio](local/round31/desktop-build-v2.log)。

### 最终 v2 来源与模板冷启动

最终 Studio 为 `MakeNovel Studio 20261106-204032-414761`，包含 **36,335 个物理文件、1,140,239,725 字节、36,494 条来源映射**；其中内容文件 36,334 个，另有一份收据。使用 Electron 45.1.0、内置 Node v22.17.0；运行时 535 个源项对应 25 个引擎文件，Terre 422 个输入对应 264 个产物。[v2 基线](local/round31/studio-integrity-baseline-v2.json)五项通过；[中断恢复只读复核](local/round31/studio-final-2026-11-06T13-00-15-623Z-resume.json)六项通过，包内文件与冻结源码均保持。最终运行后审计在下文另列。

使用新的 `.local/round31-desktop-v2` profile，进入“第三十一轮首次预览”模板，在没有点击开始游戏或选择玩家语言前，首次点击文本框组件便显示 `WebGal` 与“对话框文字”，没有 LANGUAGE SELECT 遮挡或身份警告；点击“重新载入预览”后自动重放同一样例。直接证据为[冷启动首次选择截图](local/round31/native-ui/v2-template-first-selection-settled-0.png)、[重载重放截图](local/round31/native-ui/v2-template-reload-replay-0.png)及同名 JSON。正常 F6 与独立游戏的冷玩家 profile 仍显示语言选择，两条初始化路径没有混用。这里只验收文本框首选及主动重载，不扩展为全部组件、快速切换或断线重连矩阵。

### 包内 CLI 与 GUI 保存接力

首包自带 CLI 已对隔离作品 `spring-letter` 完成可逐步核对的实际操作：[核对汇总](local/round31/native-author-after-gui/summary.json)确认创建作品及子目录场景、导入 WebP 与目录修订读回、重复目标拒绝、配置预览不写入、配置提交与身份保留、旧修订冲突拒绝。四个预设 `motion-jump`、`motion-sway`、`background-slide-left`、`background-soft-focus` 已经过提案、审阅、素材校验、提交及源码读回；这是保存源码证据，不是动画播放证据。

一次性 fixture 本身仍为 **failed-final-semantic-check**：37 次调用中 35 次返回退出码 0 的 JSON，另 2 次是预期的 `TARGET_EXISTS` 与 `REVISION_CONFLICT` 拒绝；最终静态断言因默认 `start.txt` 的两个占位跳转目标失败，同时有两条不明确语句警告。不得把这些分步骤成功写成整套 fixture 成功。

随后主代理在 Studio GUI 把入口保存为 `say` 和指向 `演出/初遇.txt` 的 `changeScene`，见[保存界面记录](local/round31/native-ui/gui-entry-saved.json)。接口重新读取该保存版本并静态检查，得到 **2 场景、1 条解析成功的路线引用、8 句对白、0 错误、0 警告**。汇总核对入口、演出场景、配置和导入素材的磁盘摘要与相关回执一致。这证明 GUI 修改与 CLI 读取相通；检查明确为 `executed:false`，不代表路线已实际执行或动画已显示。

### GUI 预设与配置冲突接力

在 `演出/初遇.txt` 的 `r31-hero` 选择“立绘从右入场”4000ms：仅选择时仍为已保存；应用后成为未保存，一步撤销回已保存，重做后再次未保存，随后保存。原生状态和截图见 `native-ui/v2-preset-*`；[包内 CLI 读回](local/round31/native-preset-readback/summary.json)十项核对通过，唯一改动是该立绘时长和入/退场参数，14 个节点 ID 及顺序、BOM/CRLF、其他源码字节、原位置 120/0 和缩放 0.7/0.7 均保留。选择器重新挂载会回到本地默认“淡入”选项，不表示已保存的右滑入场被改回。

GUI 名称保留未提交稿“春风来信·界面未提交草稿”时，v2 包内 CLI 按已读版本提交简介。GUI 随后以旧修订保存被拒，完整合法副本仍可见，关闭/重开“更多配置”后保持；明确选择保留副本后载入磁盘，配置对话框显示原名称“春风来信·演出工坊”和新简介“【AI接口更新】同一份作品，保留界面的未提交草稿。”。[冲突摘要与包内读回](local/round31/native-config-conflict/summary.json)记录八项核对和实际截图，Game_key 保持。读回只核对三个核心字段，不据此宣称其他字段全量不变。

**仍有一处界面同步问题：**载入磁盘后，顶部已经进入编辑态的单行名称框仍显示原未提交文字；重新打开编辑器后显示正确。磁盘没有被覆盖，完整配置对话框和 CLI 一致。本轮保留问题，不宣称所有配置控件都已同步。冲突副本仅覆盖当前编辑会话已形成的合法文本；非法原始输入、整个编辑器退出或崩溃后的持久恢复仍待补齐。

### F6 短篇与代表性演出

通过 Studio 菜单封存当前作品，实际生成 **37 条版本清单**，见[封存结果](local/round31/native-ui/v2-seal-result-0.png)。F6 打开独立程序预览，冷 profile 选择中文后开始游戏，实际依次显示入口、初遇、跳一下、左右晃动、背景左滑、柔焦显现、归位观察、终章，共 **2 场景、8 句对白、0 次选择**，执行 `end` 返回标题。最终对白与标题分别见[终章](local/round31/native-ui/v2-f6-final-dialogue-0.png)、[返回标题](local/round31/native-ui/v2-f6-end-title-0.png)。

实机观察了跳跃上移及回位、左右晃动的偏移及回位、背景左滑的偏移/透明中间态及完成态、柔焦显现的模糊/变暗及清晰完成态。截图为 `v2-f6-jump-*`、`v2-f6-sway-*`、`v2-f6-background-slide-*`、`v2-f6-soft-focus-*`。立绘入场最终显示正确；其明确右滑中间态在下文独立 EXE 另有直接证据。这些是实际画面观察，不是 GPU 数值或帧率测量，也不是全部 11 个预设和参数组合的原生验收。

### GUI 导出、ZIP 和解压后的独立游戏

在 Studio 原生菜单导出 Windows 游戏，导出目录自动打开，见[GUI 导出结果](local/round31/native-ui/v2-native-export-result-0.png)。[游戏基线](local/round31/gui-game-integrity-baseline.json)三项通过：**81 个物理文件、319,445,684 字节**，ASAR 117 项（51 项非 public、66 项 public，8 项 native unpacked），40 项作者文件及 37 条封存记录对应。

再通过“制作当前作品的游戏 ZIP…”选择新的交付目录，GUI 显示成功和摘要，见[ZIP 结果](local/round31/native-ui/v2-zip-result-1.png)。完整交付副本目录包含 81 个原游戏文件；`开始游戏.txt` 直接加入 ZIP，ZIP 与解压目录各为 82 文件。ZIP 为 **142,951,242 字节**，SHA256 为 `0c1192c8813c5d5bf461015deb01e21c1026a8aa14e6df9e78b41910f6ecccef`。

独立 Python 解压审计[修订回执](local/round31/zip-unpack-audit-v2.json) **11 项通过**，逐条检查路径、完整文件集合、大小和 SHA256，独占解压到新目录，重新打开核对 82 个文件与原导出游戏/启动说明一致，ZIP 和原游戏源保持。首个[审计失败](local/round31/zip-unpack-audit.json)发生于解压前：Windows Python 的路径 `stat` 与打开句柄 `fstat` 对 `ctime` 返回不同语义，身份比较误拒；`unpack_created=false`。助手改为设备/文件身份、大小与最终重新打开的 SHA256 检查，另写新回执；旧失败保留，没有把它算作产品失败或覆盖原证据。

正常关闭 Studio、全部子窗口及 3011 服务后，以 TEMP 工作目录、仅 Windows 系统 PATH、新玩家 profile 启动**独立解压目录里的 `WebGAL.exe`**。原生玩家完成相同 8 句对白到终章，`end` 返回标题后正常退出。入口与终态见[独立 EXE 开场](local/round31/native-ui/unpacked-entry-0.png)、[终章](local/round31/native-ui/unpacked-final-dialogue-0.png)、[返回标题](local/round31/native-ui/unpacked-end-title-0.png)。同时直接观察右滑立绘的偏右/半透明中帧及就位，跳跃/晃动偏移及回位，背景左滑与柔焦的中帧和完成态；证据为 `native-ui/unpacked-*`。玩家为程序窗口，不要求启动 Studio 或外部浏览器。仅系统 PATH 的本机启动不等于在没有安装开发环境的干净机器上验收。

## 交付产物

所有路径相对于仓库根，两个程序都必须保留完整同级目录：

| 产物 | 路径 |
| --- | --- |
| 最终 Studio | `.local/desktop-packages/MakeNovel Studio 20261106-204032-414761/MakeNovel.exe` |
| 作者作品 | `.local/round31-author/games/spring-letter` |
| GUI 原始导出 | `.local/round31-author/Exported_Games/spring-letter-2026-11-06T13-15-16-531Z-0abda072` |
| 可分发 ZIP | `.local/round31-delivery/spring-letter-delivery-2026-11-06T13-17-12-157Z-0fd5c01b.zip` |
| 实际独立游玩目录 | `.local/round31-unpacked/spring-letter-delivery-2026-11-06T13-17-12-157Z-0fd5c01b/WebGAL.exe` |

首包 `20261106-201932-981c73` 仅保留为问题与修复前证据，不作为最终交付。结构化原生记录索引见[原生验收摘要](local/round31/native-acceptance-summary.json)。源码仍处于未提交工作树，本地程序包和证据不代表已经发布。

## 运行后终检

[最终审计汇总](local/round31/native-final-audit/final-summary.json)记录：Studio **6/6** 通过，36,335 文件及 36,494 来源对应保持；[游戏终检](local/round31/game-final-2026-11-06T13-29-46-697Z.json) **2/2** 通过，81 个游戏文件、40 项作者源及封存保持。Studio 精确回执为 [studio-final](local/round31/studio-final-2026-11-06T13-28-40-980Z-final.json)。ZIP 大小/SHA 和 82 个 ZIP/游玩后解压文件与基线相同；完整交付副本 81 文件/319,445,684 字节，解压目录 82 文件/319,446,185 字节。首次终检助手误将 ZIP 专有启动说明纳入交付副本的预期集合，退出 1；保留错误报告并按实际 81 项契约做一次定向复核后退出 0，未改产品或包。

[旧资料保全](local/round31/preservation-after.json) **6,356 项保持**，私有原件仍未被 Git 跟踪，`PROJECT_STATUS` / `HANDOFF` 的指定历史外部尾段保持。单次执行及[来源排除核对](local/round31/native-preservation-final/summary.json)确认本次 11 份状态/证据文档不在 36,494 项冻结来源映射，收尾写作没有使已验证程序包与源码失配。2026-11-06 21:26:53 +08:00 的[实际进程记录](local/round31/final-native.json)确认相关程序进程和 3000/3001/3011/3012 监听为空。

文档全量链接核对发现一个既有历史目标缺失：`PROJECT_STATUS.md` 保全尾段中的 `deliverables/MakeNovel毕业设计功能与模块设计说明书.docx` 当前不在此 checkout。保留该外部历史尾段，不把缺失文件当成本轮交付，也不声称所有历史链接可用；本轮新增链接及原生证据索引单独核对。文档检查属于导航证据，不增加 902 个产品测试计数。

## 保留范围与下一批

下一批优先修复载入磁盘后单行配置框的显示同步，再完善预设参数区的可读性/当前选择提示和窄窗布局，补齐其余预设及更多站位/参数组合。作者接口可继续增加有引用保护的素材替换及批量操作；模板和播放器操作尚无全覆盖稳定 API，未提供内置模型托管或 MCP 服务。

本批没有新增真实中文输入法、人耳音频、存读档重启、崩溃/强退或两层调用恢复验收。此前各轮已有的有限证据继续保留；非法配置输入、整编辑器退出后的配置副本、模板其他组件/断线重连、完整 G1/G2、全 DPI、干净机器/离线/普通用户、安装器、数字签名和跨平台仍分别开放。素材签名与存在性不代表所有媒体可解码，测试替身不代表真实画面或声音。
