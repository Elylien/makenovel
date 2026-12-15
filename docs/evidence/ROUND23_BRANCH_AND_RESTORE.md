# 第二十三轮：图形分支创作与相同版本玩家备份恢复

日期：2026-11-01。目标版本 **0.0.23**。编辑、程序内预览和独立游戏播放器继续通过程序窗口使用。本记录分开登记源码实现、自动测试、真实存储模块测试、打包来源与原生交互；原始日志、JSON 和截图位于忽略目录 `docs/evidence/local/round23/`。

**本轮两条产品主线的有限验收已完成。** Studio 从空场景完成图形两路分支创作、真实中文候选、一次撤销/重做、保存重开、封存、F6 独立窗口路线一及原生导出；关闭 Studio 后，导出 EXE 的两条路线分别走到共同结尾再返回标题。玩家备份完成同版本导入、恢复前副本下载、重启、普通/快速读档与数字音频，以及再次导入副本后逐值恢复初始活动记录。19 个入口 691/691、双运行时真实存储 40/40、两端补丁重放与构建、最终包复核及 1,358 项资料保留通过，退出后相关程序与端口均已关闭。不扩大为全部场景或正式发行验收。

## 隔离现场与来源

[初始夹具记录](local/round23/fixtures-before-native.json)记录本轮作者目录 `.local/round23-author`，其中：

- `games/branch-workshop` 为新隔离作品，projectId `122685fc-f21d-408d-b68d-68c307e38ca6`。素材由已有原创演示生成器提供；`start.txt` 已改为空白作者起点，仅保留 BOM、作者注释和 CRLF，初始 SHA256 为 `8f29690139ee9a8a04a15696ab93ba6eda28a41accbdde92083c26be5f09428f`。生成器原收据中的旧 manifest 不代表该空场景已封存；后续必须由图形向导创作、明确保存并重新封存。
- `games/audio-recovery` 为第二十二轮音频作品的隔离副本，保留 projectId `af115601-14fe-4980-984a-4e4810376b42` 和 manifestHash `30450734140f093b4dadfa4bc04a29f6087f70b21ebf4d10fd80cdb2cf8068db`，用于同一版本旧备份恢复。复制既有作品不等于新增创作，也不等于导入已经通过。
- 原始作品、历史验收目录和私有输入的开始摘要见 [preservation-before.json](local/round23/preservation-before.json)。播放器使用新隔离目录 `.local/round23-player-audio`，实际执行文件和首次进程见[audio-first-launch.json](local/round23/audio-first-launch.json)。最终摘要比较和退出现场待全部操作后登记。

## 图形分支向导：实现范围

入口位于 Studio 图形编辑器的场景状态栏下方 **创建选择分支**。作者填写 2–4 个不同的选项文字、每条路线的说话人和一句对白，可选填写汇合对白。说话人留空生成明确旁白。预览显示“选择 → 各路线对白 → 汇合”，不要求作者填写标签或节点身份。

[`branchAuthoring.ts`](../../vendor/WebGAL_Terre/packages/origine2/src/pages/editor/SceneDocument/branchAuthoring.ts)使用锁定的原生 parser 和现有 `insertSceneStatement` 生成 `choose → label/say/jumpLabel → merge label`；空场景补 `end`。新标签检查已有标签冲突，每条新语句分配独立节点身份。既有源码、未知命令、作者注释、BOM、CRLF 和旧身份标记按原字节保留。向导不增加另一套剧情执行器。

[`BranchWizard.tsx`](../../vendor/WebGAL_Terre/packages/origine2/src/pages/editor/GraphicalEditor/components/BranchWizard.tsx)将填写内容保留在本地表单，仅明确应用后通过一次 `SceneDocument.edit` 进入共享草稿。整批一次撤销/重做；取消、输入错误、旧来源或旧历史快照均不半写。应用不自动保存，向导内 Ctrl+S 也只加入草稿。预览保留机制阻止把尚未应用的本地表单当作干净场景直接运行。

当前聚焦语句优先作为插入位置，未选中时优先在已有结束语句之前；空场景从起点开始。作者可明确选择场景末尾，但界面提示已有结束或跳转可能令新增分支不可达。单行文本校验拒绝会改变原生语义的脚本分隔符、参数和变量插值，复杂脚本继续使用源码入口。组合输入、取消、快捷键、重复点击和卸载后的延迟回调有保护。

`test:branch-authoring` 的 **34/34** 包括源码保留、碰撞/非法输入、一次历史事务、表单取消与 IME 边界、图形入口焦点和文件切换，以及实际生产剧情执行器逐一走完两选项和四选项的全部六条路线。六条路线均只执行所选对白，再汇合并结束；该结果是执行器自动测试，不是窗口点击或系统输入法验收。

## 玩家备份导入：实现范围

[`SaveImportPanel.tsx`](../../vendor/WebGAL/packages/webgal/src/UI/SaveDataTools/SaveImportPanel.tsx)在独立游戏系统选项底部提供 **从备份恢复此版本**。流程为文件选择 → 只读预检摘要 → 取消或 **保留副本并恢复** → **下载恢复前备份** → **重新启动游戏**。预检显示存档/记录数、将替换的当前记录、备份缺少的当前记录以及忽略的其他版本记录。

[`saveImport.ts`](../../vendor/WebGAL/packages/webgal/src/Core/controller/storage/saveImport.ts)仅接受当前 `projectId` 与 `manifestHash` 对应的完整玩家状态，复核备份结构、摘要、设置、快照及原生场景。预检计划绑定实际检查结果和玩家会话，伪造摘要不能授权提交。当前版本数据按备份状态替换，备份中没有的当前记录仅保留在恢复前副本；其他作品和版本保持原样。不进行跨版本迁移。

[`saveImportTransaction.ts`](../../vendor/WebGAL/packages/webgal/src/Core/controller/storage/saveImportTransaction.ts)通过同一 IndexedDB 事务核对当前记录仍与预检时一致、保留恢复前副本并替换记录。失败时不报告成功收据；事务中断的回滚与重新启动后的持久性分别验证。恢复前副本沿用可导出的备份格式，可再次导入撤回本次替换。

[`playerStorageSession.ts`](../../vendor/WebGAL/packages/webgal/src/Core/controller/storage/playerStorageSession.ts)管理同版本玩家窗口的共享锁和导入独占锁。已经发出的存储写入结束前不释放共享锁；有其他参与该协议的窗口时拒绝恢复，正在恢复时新窗口也不能继续写。提交开始后存储锁定直到重启，避免旧内存状态再次覆盖导入结果。缺少所需存储或锁能力时拒绝导入，不把任意旧运行时或外部写入者称为已受保护。

## 自动检查快照

[root-checks.json](local/round23/root-checks.json)登记前 11 个入口的 **366/366**；8 个核心回归日志另有 **325/325**，合计 **19 个唯一入口，691/691**。计数不重复相加分支执行器子用例、runtime-restore 的入口内分段或子代理先行回归，也不自动承接上一轮未重跑的测试。独立 Electron 的 40 次执行另列，不混入本表。

[最终自动证据汇总](local/round23/automated-summary.json)只读复核了全部日志的 691 个不同子测试标题、零失败、零跳过，以及 40 次独立存储执行。它还核对当前源码、bundle、测试脚本、运行时可执行文件和两份新增补丁摘要；这是已有证据汇总，没有重跑测试或新增产品 GUI 通过项。691 是 TAP 测试用例数，不是内部 `assert()` 调用次数。

| 入口 | 结果 | 日志与范围 |
| --- | --- | --- |
| desktop | 63/63 | [日志](local/round23/test-desktop.log)；桌面退出、作品库锁等回归 |
| desktop-packaging | 10/10 | [日志](local/round23/test-desktop-packaging.log)；打包来源与拒绝边界 |
| branch-authoring | 34/34 | [日志](local/round23/test-branch-authoring.log)；分支生成、事务、组件和真实执行器 |
| graph-input | 132/132 | [日志](local/round23/test-graph-input.log)；已有图形/导演输入及导航回归 |
| author-input | 21/21 | [日志](local/round23/test-author-input.log)；作者输入契约 |
| identity | 28/28 | [日志](local/round23/test-identity.log)；节点身份与源码编辑 |
| manifest | 33/33 | [日志](local/round23/test-manifest.log)；作品版本封存 |
| export-integrity | 16/16 | [日志](local/round23/test-export-integrity.log)；导出完整性 |
| integrated-story | 6/6 | [日志](local/round23/test-integrated-story.log)；既有综合故事生成与原生流程 |
| save-import-ui | 10/10 | [日志](local/round23/test-save-import-ui.log)；备份恢复组件回调，文件/下载边界由替身隔离 |
| preview-notice | 13/13 | [日志](local/round23/test-preview-notice.log)；预览提示回归 |
| save-import | 34/34 | [日志](local/round23/save-import-core-tests.log)；只读预检、版本/快照/设置、会话、错误拒绝，含真实 Round22 导出备份预检 |
| save-storage | 35/35 | [日志](local/round23/save-storage-core-tests.log)；玩家存储写入边界 |
| save-initialization | 16/16 | [日志](local/round23/save-initialization-core-tests.log)；初始化与降级 |
| save-backup | 36/36 | [日志](local/round23/save-backup-core-tests.log)；备份捕获、校验和记录保留 |
| save-compatibility | 42/42 | [日志](local/round23/save-compatibility-core-tests.log)；精确版本和快照兼容 |
| runtime-restore | 83/83＋4/4，共 87 | [日志](local/round23/runtime-restore-core-tests.log)；同一入口两段，合并计一次 |
| favorites | 55/55 | [日志](local/round23/favorites-core-tests.log)；收藏、恢复状态及播放器记录 |
| flowchart-readiness | 20/20 | [日志](local/round23/flowchart-readiness-core-tests.log)；流程图与快照就绪边界 |

分支前端 TypeScript 检查通过，命令为 `node node_modules/typescript/bin/tsc -p packages/origine2/tsconfig.json --noEmit`，运行目录 `vendor/WebGAL_Terre`。`save-import` 最后一项通过生产校验器预检实际第二十二轮原生导出的备份与本轮未改动的同版本封存文件；该项没有通过产品界面把它提交到活动存储。构建与打包来源另列，不能用类型检查或预检代替打包和实际恢复。

### 真实 IndexedDB 与多渲染进程自动测试

最终 [native-import-tests.json](local/round23/native-import-tests.json)和[完整日志](local/round23/native-import-tests.log)记录 **20 个唯一场景**分别在 Studio Electron **45.1.0** 与导出播放器 Electron **29.3.3** 执行，两个运行时各 **20/20**，合计 **40/40**。使用隔离的隐藏 renderer、真实 IndexedDB 和 Web Locks，报告核对实际进程版本、可执行文件摘要、生产源码摘要及测试 bundle 摘要，`sourceHashesMatchCurrent=true`。这是存储模块自动化，不是产品 GUI 操作；两个运行时版本保持分别登记，不把 Studio 升级等同于播放器壳升级。早期 `save-import-native-17.json` 保留历史，不再作为最终计数追加。

已覆盖原子替换及其他命名空间保留、第一项写入后主动 abort 的整事务回滚、恢复前副本 UUID 冲突、预检后增/改/删记录拒绝、非法目标拒绝、不支持的旧 Blob 数据保留、恢复前副本再次导入、多 renderer 互斥、未完成写入期间维持锁、重新启用/陈旧排队写入拒绝，以及完整退出 Electron 后重启仍保留已提交数据和副本。最终增加的三项分别验证异常 UI 订阅者不能打断导入锁定或成功状态、等待旧写入超时仍维持共享锁、独占锁超时后的延迟回调不得写入。主动事务 abort 不等于物理断电；这些结果也不扩展到任意旧运行时或外部写入者。

## 补丁、构建与包来源

Terre 新增 `0017-graphical-branch-wizard.patch`，SHA256 `6d4dbc68b4bb9c41de6adab3441657da93175e65c62d2a9ac774467567832904`。[独立重放记录](local/round23/WebGAL_Terre-patch-replay.json)确认 17 份补丁重放树与开发树同为 `a6fccc5292824a0beb6f64712e5cd7edccf49902`，逆序恢复干净 base，实际工作树和独立 checkout 的 index 字节未改变。首次检查遭遇 Git 可选 stat-cache 刷新导致 index 字节断言失败；禁用该可选刷新后重跑通过，不能把首次失败混成产品运行故障。

Runtime 新增 `0008-same-version-backup-import.patch`，最终 SHA256 `4cad07eb07fd6f621f1ba0121824474737b6a61a619cfea88f5783fc311e0998`。[独立重放记录](local/round23/WebGAL-patch-replay.json)确认 8 份补丁重放树与开发树同为 `90ed7781b4a6f033c4f51e17bee8551ece9ef9f0`，逆序恢复干净 base，两个 index 字节不变。此摘要包含最终 UI 与核心源码，不沿用更早候选补丁摘要。

[最终 runtime 构建日志](local/round23/build-runtime-final.log)显示构建通过，登记 25 项引擎文件，收据中的 `engineSha256` 为 `3b2a41d29df01a3342ed170cf19766f3500e81aff3fced3cfd6dcf97459e76fc`。日志仍有大于 500 kB 的分块提示，该提示不是构建失败，也不凭构建成功得出性能验收结论。

[编辑器构建](local/round23/build-editor.log)已通过，登记 407 项源码和 255 项输出，并同步 25 项 runtime 文件、保留模板作品。[桌面构建](local/round23/build-desktop.log)生成 `.local/desktop-packages/MakeNovel Studio 20261101-215603-219b12`，版本 0.0.23，36,289 个内容文件，Electron 45.1.0、包内 Node v22.17.0，打包校验 `verified=true`。下节 Studio 作者操作使用此确切目录，结论按已经执行的步骤分别登记。

[恢复播放器导出日志](local/round23/export-audio.log)对应 `.local/exports/MakeNovel Round23 Recovery 20261101-215807-caafb7`，核验 13 项作品文件、39 项 public 文件，ASAR SHA256 `c59b9224d16a0c20f0da5fc605837962ffbe3c5792eb3d2453d04e86ddaace61`。以下玩家恢复原生操作均使用该目录的 `WebGAL.exe`，工作目录为 TEMP，未把开发页面视为独立游戏程序。

分支作品通过 Studio 原生“导出可执行文件”生成 `.local/round23-author/Exported_Games/branch-workshop-2026-11-01T14-26-35-856Z-10c098bc`。该目录 `makenovel-export.json` 为 schema 1、`status=success`，ASAR 内 89 项文件通过核验，archive SHA256 为 `b826b4b42d1430bf3cacfc74f346e387d740895b104172cbb0f4b143454596aa`；对应 projectId 与刚封存的 manifestHash 均一致。不能把恢复播放器 CLI 导出的 schema 2 收据误称为本次 Studio 导出的 schema。

[两游戏包来源完整性](local/round23/package-integrity-report.json)最终 SHA256 为 `904b6b0b04390eec16b7dbb782b76f70b285bc777e2940254a2386248b5bc31d`，只读核验两个目录各 81 项外部文件、完整 ASAR、8 项解包原生依赖、71 项原始壳文件，以及当前受审 runtime 和各自封存作品。分支包为 89 项 ASAR/40 项 public/14 项游戏文件（含清单），恢复包为 88/39/13；文件集合、大小和摘要均匹配。报告还确认 Studio 内嵌 122 项播放器模板文件与原始锁定壳缓存相同，Studio 收据 SHA256 为 `007ade8dfb3f5c44faa991f9fbd892031f47e30ef58189f918234e777f228c57`，登记 36,289 项内容文件。

该报告的 `branch.afterNativePlay` 在独立 EXE 两路完成并正常关闭后，对比[游玩前完整抓取](local/round23/branch-package-before-native.json)：81 项文件集合、大小、SHA256 全部相同，没有新增、缺失或改变。[最终 Studio 包复核](local/round23/desktop-verify-final.log)再次验证 0.0.23 包的 36,289 项内容文件与收据一致。文件核验与原生路线操作分别提供证据，不能互相替代。

桌面指南已冻结为中性操作说明，SHA256 `df4f961061d467f4b2f490b643d5976a7dc720edaa3ae5954dc3743d9347f358`。之后原生结果更新本证据文件，不通过修改已打包指南制造新包验证结论。

最后的 [Terre 补丁检查](local/round23/patch-check-final.log)和[runtime 补丁检查](local/round23/runtime-patch-check-final.log)仍分别为 17/17、8/8，逆向检查通过。原始资料保留及最终退出现场见收尾记录。

## 原生 Studio 作者流程：本次两路流程通过

[Studio 首次启动记录](local/round23/studio-first-launch.json)确认作者目录 `.local/round23-author`、页面数据目录 `.local/round23-desktop`，从 TEMP 启动实际包内 `MakeNovel.exe`，服务端口 3011。首先打开仅含原注释的[空场景](local/round23/studio-blank-scene.png)，全部分支字段通过程序中的向导填写，没有用预置完整脚本替代作者操作。

真实输入法验证在选项字段键入拼音 `n`、`i`，出现[系统候选条](local/round23/studio-wizard-ime.png)。[组合期间 Ctrl+S](local/round23/studio-wizard-ime-ctrls.png)仍保持候选状态，没有应用或保存；空格选词后[得到“你”](local/round23/studio-wizard-ime-committed.png)，再取消向导。负责人只读核对磁盘仍为初始 SHA256 `8f29690139ee9a8a04a15696ab93ba6eda28a41accbdde92083c26be5f09428f`。这项证据是本次真实候选路径，不能扩展为所有输入法与字段组合通过。

随后[正式填写向导](local/round23/studio-wizard-filled.png)：

| 位置 | 玩家选项 | 说话人 | 对白 |
| --- | --- | --- | --- |
| 路线一 | 去窗边 | 林 | 【窗边路线】窗外的雨停了。 |
| 路线二 | 去月台 | 羽 | 【月台路线】末班车还在等我们。 |
| 汇合 | — | 林 | 【共同结尾】我们带着这封信继续出发。 |

“创建并加入草稿”后出现[完整分支草稿](local/round23/studio-branch-draft.png)；一次[撤销](local/round23/studio-branch-undo.png)回到原空场景，一次[重做](local/round23/studio-branch-redo.png)恢复全部分支。保存前磁盘摘要一直为上述初始值。明确[保存脚本](local/round23/studio-branch-saved.png)后，关闭 `start.txt` 标签再[重新打开](local/round23/studio-branch-reopened.png)，分支仍在。

随后首次 F6 独立游玩时，夹具仍使用未更新的旧清单。[版本门禁](local/round23/studio-preview-stale-version-guard.png)准确提示“作品内容已变化，暂不能存读档”，指出 `game/config.txt`，要求重新登记版本后重开；没有把该受限启动写为封存后的游玩通过。关闭游戏窗口后，使用 **创作工具 → 封存当前作品版本**，[原生完成界面](local/round23/studio-seal-completed.png)报告 13 项文件。

[保存与封存只读核验](local/round23/native-branch-source.json)使用当前生产身份/语法契约、原生 parser 和 `verifyGame`，只生成证据 JSON，没有编辑夹具。结果为：11 个非空物理行、10 条原生执行语句、10 个唯一节点身份，身份诊断为空；UTF-8 BOM 与纯 CRLF 保留。前 68 字节就是完整的初始空场景，SHA256 与创作前相同，原注释未改。最终场景 1,264 字节，SHA256 `c231f097e8c657eac13b03cdccb7d2affbb49715817d2705469fe6a561029e8f`。

新封存保持 projectId `122685fc-f21d-408d-b68d-68c307e38ca6`，manifestHash 为 `0696e42209fdcb59dce630563d434c6425dc2559932fa7a5d44b942c29aec1c8`。全部 13 项文件与清单一致，`start.txt` 的大小和摘要匹配；核验前后源码和清单字节不变。这证明已经保存的原生结构和封存对应；下列路线结果来自另行执行的实际程序操作。

重新封存后按 F6 打开 MakeNovel 独立游戏窗口，不再显示旧清单提示。选择简体中文，从标题开始，出现[两个选择](local/round23/studio-preview-choices.png)；选择“去窗边”后依次看到[林的窗边路线](local/round23/studio-preview-route1.png)、[共同结尾](local/round23/studio-preview-merge.png)，执行结束后[回到标题](local/round23/studio-preview-end.png)，再关闭这个窗口。本次在 Studio 的 F6 窗口实际走路线一；没有将它重复计为嵌入预览或 F6 的路线二实测。

尚未导出时曾点击 **交付当前作品的 Windows 游戏**，[原生门禁](local/round23/studio-delivery-pre-export-guard.png)拒绝不存在的成功导出；这不是已完成交付副本的证据。随后通过编辑器 **导出 → 导出可执行文件** 成功，实际[导出目录界面](local/round23/studio-export-folder.png)对应上节 schema 1 收据。

[独立分支播放器启动记录](local/round23/branch-first-launch.json)记录确切 `WebGAL.exe`、PID 4084、TEMP 工作目录和隔离 `.local/round23-player-branch`；启动环境 PATH 仅保留 Windows 系统目录。随后正常关闭 Studio，负责人确认没有 MakeNovel 进程和 3011 监听，再继续操作导出播放器。游戏不依赖仍运行的编辑器服务；这一现场不等于已执行全机断网或干净机器测试。

独立 EXE 选择简体中文后，从标题两次正常开始，分别点击[选择界面](local/round23/branch-player-choices.png)的两条路线：

| 路线 | 所选对白 | 汇合与结束 | 本次结果 |
| --- | --- | --- | --- |
| 去窗边 | [林／窗边路线](local/round23/branch-player-route1.png) | [林／共同结尾](local/round23/branch-player-route1-merge.png) → [返回标题](local/round23/branch-player-route1-end.png) | 未出现月台路线对白 |
| 去月台 | [羽／月台路线](local/round23/branch-player-route2.png) | [林／共同结尾](local/round23/branch-player-route2-merge.png) → [返回标题](local/round23/branch-player-route2-end.png) | 未出现窗边路线对白 |

两次均从标题经过正常选择，没有用行号跳转或执行器夹具替代玩家操作。完成后用 Alt+F4 正常关闭独立 EXE；最终进程与包状态由收尾记录核对。

| 检查 | 当前状态 | 必须记录的实际结果 |
| --- | --- | --- |
| 从空白场景打开向导并填写两路 | 本次路径通过 | 上述两路和汇合全部由原生向导生成，无手写分支脚本 |
| 中文候选、取消和草稿边界 | 本次有限路径通过 | `ni` 候选期间 Ctrl+S 不误提交，空格得到“你”；取消及正式保存前磁盘仍为初始摘要 |
| 应用后一次撤销/重做 | 本次路径通过 | 原生撤销/重做完整分支；源码核验确认 BOM/CRLF/原注释及 10 个唯一身份 |
| 保存、关闭并重开场景 | 本次路径通过 | 磁盘源码与重开结果一致，明确保存后才写入 |
| Studio F6 独立窗口 | 本次路线一通过 | 首次旧清单触发存储门禁；重封存后选择路线一 → 共同结尾 → 标题，无旧清单提示 |
| 封存、导出和独立 EXE 两路 | 本次两路通过 | 原生封存/导出与收据一致；Studio 关闭后，EXE 两路各自对白 → 共同结尾 → 标题，不串线 |

## 原生播放器备份恢复：已取得的有限结果

首次启动使用全新 `.local/round23-player-audio`，见[空进度标题](local/round23/player-empty-title.png)。在实际系统保存对话框导出 [player-before-import.json](local/round23/player-before-import.json)，当前记录 1 项、保留副本 0 项。随后通过系统文件选择器选取第二十二轮实际导出的 `native-player-backup.json`；[预检界面](local/round23/player-import-review.png)显示 4 项记录、3 个存档。先[取消](local/round23/player-import-cancelled.png)，再重新选择同一文件并确认恢复，界面[报告恢复完成](local/round23/player-import-completed.png)。

点击“下载恢复前备份”取得 [player-automatic-before-image.json](local/round23/player-automatic-before-image.json)，再点击“重新启动游戏”。[重启后的标题](local/round23/player-restored-title.png)和[再次导出界面](local/round23/player-restored-export.png)对应 [player-after-import.json](local/round23/player-after-import.json)：当前记录 4 项、保留副本 2 项。

[原生备份结构对照](local/round23/native-backup-comparison.json)已冻结，SHA256 `149937b26ca8ee0814f8b1810617448b6666e688baa5c5c6a0ca4503e33affc5`。它使用当前生产备份校验器和无损值比较，只读分析这些 GUI 导出文件，不直接操作活动玩家数据库，也不新增自动测试套件。结果确认：

- 自动恢复前副本的唯一玩家记录与导入前 baseline 的全部解码值完全一致。两份备份自身摘要都有效；创建时间和导出原因不同，因此整个 JSON/备份摘要无需相同。
- 重启后导出的 4 项当前记录与原第二十二轮备份的 4 项记录逐项一致，包含玩家设置、快速档和两个普通档，没有以记录数量代替内容检查。
- 两个保留副本中，一个完整等于 GUI 下载的恢复前副本；另一个包含 4 项刚导入的记录，根据内容、时间、`before-initialization` 原因及实际重启顺序，判断为初始化阶段保留的副本。后者归因是基于证据的推断。

原生普通槽一读档后[显示 A1](local/round23/player-imported-slot1-A1.png)，快速读档后[显示 A6](local/round23/player-imported-quick-A6.png)。两次读取指定播放器进程的 Windows Core Audio 会话峰值，各 20 次，共 40 次，均 active、零读取错误；会话 `instanceId` 明确指向本次导出的 `WebGAL.exe`，并非系统提示音。

| 导入后读档 | 数字峰值范围 | 证据 |
| --- | --- | --- |
| 普通槽一 → A1，BGM 脚本音量 40 | 0.012001039–0.012001044 | [A1 测量](local/round23/audio-imported-slot1-A1.json) |
| 快速档 → A6，BGM 脚本音量 10 | 0.0030002599–0.003000261 | [A6 测量](local/round23/audio-imported-quick-A6.json) |

平均峰值比例约 **3.99999993:1**，与该作品的脚本音量 40:10 相容。这证明两次导入后读档恢复了对应非零数字输出，不扩展为人耳听感、物理扬声器或所有音频设备验收。

随后再次通过原生文件选择器导入自动恢复前副本。[撤回预检](local/round23/player-undo-review.png)显示 1 项记录、0 个存档，备份未含的 3 项当前记录将保留到新的恢复前副本。实际确认后经过[提交中](local/round23/player-undo-committing.png)、[恢复完成](local/round23/player-undo-completed.png)，点击重启回到[空进度标题](local/round23/player-undo-title.png)，再由[系统导出操作](local/round23/player-undo-export.png)取得 [player-after-undo.json](local/round23/player-after-undo.json)。

最终对照确认撤回后只有 1 项活动记录，全部解码值与初始 baseline 完全一致；快速档和两个普通档不再是活动记录。此前的 2 份保留副本连同元数据、摘要及全部内容均未改变，并新增第 3 份副本保存撤回前的 4 项记录。与较早的导入后导出文件相比，新副本仅快速档 `saveTime` 从 `2026/11/1 20:22:29` 更新为 `2026/11/1 22:10:29`，对应中间的原生验证过程；玩家设置、两个普通档及快速档其他字段均相同。这是保留实际撤回前状态，不将后续时间变化误报为导入内容损坏。

上述播放器操作完成后已正常关闭原生窗口；最终进程及包完整性核对见本记录的包来源与收尾章节。

| 检查 | 当前状态 | 必须记录的实际结果 |
| --- | --- | --- |
| 文件选择与同版本只读预检 | 已原生操作 | 4 项记录/3 个存档的摘要与实际导入文件一致；恢复前副本和 baseline 相同 |
| 取消 | 已原生操作 | 取消提示后重新选择；后续自动恢复前副本仍与 baseline 全部值一致 |
| 损坏/不匹配备份拒绝 | 本轮产品 GUI 待验证 | 自动拒绝测试另列，不将上一轮只读校验套用为本轮恢复导入拒绝 |
| 明确确认与恢复前副本下载 | 已原生操作并核对文件 | 已完成与下载；生产校验器确认副本摘要和 baseline 全值一致 |
| 重启、存档/设置与读档 | 本次有限路径通过 | 4 项当前记录与旧备份全值相同；普通槽一 A1、快速档 A6 可见且有对应数字音频 |
| 恢复前副本可再次导入 | 本次有限路径通过 | 重启后活动 1 项与 baseline 全值一致；2 份旧副本完整保留，新副本保留撤回前 4 项 |
| 其他窗口打开时拒绝 | 待验证 | 产品窗口层面的拒绝提示与原记录保留；隐藏 renderer 自动测试另列 |

## 收尾与后续边界

[最终验收汇总](local/round23/final-acceptance-summary.json)复核已有自动与原生证据、截图摘要、当前源码对应关系、包完整性和数据保留；[源码与包对应](local/round23/desktop-final-correspondence.json)确认 36,288 项打包输入仍与当前文件一致。另有[公开文档审计](local/round23/public-docs-audit.json)。这些是只读汇总，不新增 GUI 通过项或测试计数。

[最终资料保留比较](local/round23/preservation-after.json)为 **1,358 项全部保留**，`privateInputsUntracked=true`。本轮新内容、导出及玩家进度均位于隔离目录，未把私有输入加入公共版本管理。

[最终原生进程现场](local/round23/final-native-process-state.json)在 `2026-11-01T14:36:19.9716900Z` 只读检查 CIM 进程与 TCP 监听：没有剩余 MakeNovel/WebGAL 进程，3000/3001/3011 均无监听。该记录对应正常关闭后的本次现场，后续启动时应重新识别进程和端口，不复用历史 PID。

播放器损坏/不匹配备份的本轮产品导入 GUI、多个产品窗口恢复冲突仍没有在本记录新增原生结论，自动回归和隐藏 renderer 结果单列。跨版本迁移、任意旧运行时协调、真实磁盘损坏/断电、全部输入法、干净机器和全机断网不在已有证据中；不因上述有限结果而默认它们通过。用户操作指南见[桌面指南](../DESKTOP_GUIDE.md)与[作者操作流程](../AUTHOR_WORKFLOW.md)。
