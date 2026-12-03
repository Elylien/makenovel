# 第二十六轮：条件选择与跨场景路线

日期：2026-11-05（Asia/Shanghai）。MakeNovel 根仓与桌面版本为 **0.0.26**。实现、六个自动入口 **320/320**、前端类型检查、Terre19/runtime10 独立重放及受控构建已完成。新版 Studio 已实际创作、修改、保存、重开并导出条件分支作品；F6 独立程序预览的低信任路线已走通。独立 EXE 在 Studio 关闭后走完调用返回、跨场景结局和无条件汇合三条内容路线，正常退出；运行后两包文件、作者作品与包来源保持均已复核。本轮有限功能闭环完成，未覆盖范围仍按下文保留。

## 已实现范围

分支向导沿用普通图形编辑器的 2–4 选项、每路线 1–8 句与汇合 0–8 句接口，增加以下设置：

- 每个选项可用变量与有限数字进行 `==`、`!=`、`>`、`>=`、`<`、`<=` 比较，条件不满足时隐藏或禁用。至少保留一个无条件选项，避免玩家无法继续。变量名、数值与脚本分隔符经过校验；科学计数法展开为十进制，避免原生条件解释器把 `e` 当变量。
- 路线对白之后可回本场景汇合、通过 `callScene` 调用其他场景后回来，或通过 `changeScene` 切换场景。目标来自当前作品新读取的 `.txt` 场景目录，支持安全的子目录与中文路径；跨场景应用前再次读取目录，拒绝已删除、移动或大小写不一致的目标。
- 目录读取有 10 秒超时、批次和数量边界。只在本场景汇合的分支不必等待目录响应。验证期间防止重复应用与表单结构变更；取消、卸载、换文件、主文档或历史版本变化后，旧响应不能写入草稿。验证失败保留向导内容，刷新结果不会被更早的请求覆盖。
- `choose` 仍跳向本场景稳定标签，条件使用原生 `(条件)->文字` 或 `[条件]->文字`。每路线末尾都有汇合跳转：成功 `changeScene` 后旧场景的跳转不可达；加载失败而停留原场景时，下次推进会回汇合，不会串入另一选项对白。失败仍由原生运行时记录诊断，不把失败伪装成成功切场。

生成过程保留原注释、BOM、换行、未知源码和已有节点身份。整组语句只进入一次草稿历史；保存仍由作者显式触发，不新增写盘或静默保存入口。新建向导不是已有分支的反向结构编辑器。

旧 `Choose` 单句编辑器现在把条件前缀与可见选项名称分开，显示原有条件及源码修改提示；改名称、改目标、默认选项和增删邻项时保持条件原文。包含多个 `->` 的旧复杂选项原样只读，不重新猜测其语义。相关新增界面文案已进入四份 PO 目录。

## 同名场景流程图修复

只读兼容检查复现：运行时进入 `chapter/child.txt` 时，`sceneName` 可能只有 `child.txt`。原流程图同时按该简称和 `sceneUrl` 匹配，导致根目录 `child.txt` 的节点也被解锁。实际生产 `FlowchartManager` 的隔离复现见[兼容检查日志](local/round26/core-compatibility-review.log)；这份日志保留修复前现象。

runtime 第十补丁只调整 `unlockCurrentScene`：非空 `sceneUrl` 经现有规范化后成为唯一匹配路径；没有 URL 的旧状态仍回退 `sceneName`。不修改存档字段、已有解锁记录或未知数据，也不追溯删除之前已经保存的进度。

新加七项检查覆盖根目录/子目录同名、不同子目录、显示名称误匹配、路径斜杠、中文编码和缺失 URL 的旧状态。修复前原套件 **23 通过 / 4 失败**，修复后 **27/27**；原有图片、演出、覆盖界面、会话失效及存储边界一并通过。[红测试](local/round26/flowchart-path-red.log)和[绿测试](local/round26/flowchart-path-green.log)分别保留，不重复计算。

## 自动验证

[自动汇总](local/round26/automated-summary.json)逐项登记原始日志的文件大小和 SHA256，正式计数为六个唯一入口 **320 通过、0 失败、0 跳过**。

| 唯一入口 | 通过 | 原始日志 |
| --- | --- | --- |
| `test:branch-authoring` | 106 | [分支、向导、目录、旧 Choose 与生产运行时](local/round26/test-branch-authoring.log) |
| `test:graph-input` | 132 | [图形编辑边界](local/round26/test-graph-input.log) |
| `test:author-input` | 21 | [作者输入事件边界](local/round26/test-author-input.log) |
| `test:identity` | 28 | [源码身份](local/round26/test-identity.log) |
| `test:integrated-story` | 6 | [既有集成剧情](local/round26/test-integrated-story.log) |
| `test:flowchart-readiness` | 27 | [流程图及就绪生命周期](local/round26/flowchart-path-green.log) |

分支测试使用生产 parser、生成器、`SceneDocument` 和条件/场景运行时，覆盖六种数值比较的真假路径、负数、科学计数法、未初始化变量、隐藏与禁用、调用返回、切换场景以及目标加载失败后的安全汇合。UI 测试执行生产组件回调；React/Fluent 宿主、文件选择、网络、渲染或持久化按各套件替身边界隔离，不声称这些测试完成实际鼠标、键盘、中文输入法或播放器窗口验收。

前端 `node ../../node_modules/typescript/bin/tsc --noEmit --pretty false` 在 `vendor/WebGAL_Terre/packages/origine2` 返回 0，无诊断；[类型日志](local/round26/typecheck-choose.log)、[向导审查](local/round26/ui-wizard-review.json)与[Choose 审查](local/round26/ui-choose-review.json)由独立代理记录，原字节从 `.scratch/r26-ui-review` 复制到本轮证据目录。先行核心 15、向导 31、Choose 5 等复跑均已包含在正式 106 中，不额外累计；类型检查、兼容抽查和补丁重放也不计入 320。

## 补丁来源

两个 vendor 仍锁定原上游 HEAD，前序补丁字节保持。本轮登记如下；四份 PO 补全之前的先行 Terre19 收据仅作历史对照，不能替代最终值。

| 项目 | Terre19 | runtime10 |
| --- | --- | --- |
| 新增补丁 | `0019-conditional-scene-branch-wizard.patch` | `0010-flowchart-exact-scene-path.patch` |
| 范围 | 6 个前端源码/样式文件 + 4 份 PO，共 10 文件 | `Core/Modules/flowchart.ts`，1 文件 |
| 字节数 | 50,524 | 1,386 |
| SHA256 | `61bb304bb5566a8fb60b48adda7fc0a08f237d8bc3591e931e758b0f74065753` | `031334a0cc4fba86965bec800e3e2bb3f70c768d62618c0c098029e52f693dd7` |
| 完整来源树 / 重放树 | `d94fbfec3a9b6d7cb24ccbf626c143950ec6df51` | `c802e2b703d3745014be7d7214e3d1b336ecff8c` |

[Terre 独立重放](local/round26/WebGAL_Terre-patch-replay.json)与[runtime 独立重放](local/round26/WebGAL-patch-replay.json)均记录完整顺序应用、开发树与重放树一致、逆序恢复干净基树及两个真实 Git index 字节保持。[Terre 检查](local/round26/patch-check.log)和[runtime 检查](local/round26/patch-runtime-check.log)确认当前链分别为 19/19 与 10/10。补丁详情见[Terre 说明](../integrations/TERRE_PATCHES.md)和[运行时说明](../integrations/RUNTIME_PATCHES.md)。

## 兼容性与尚未验证的边界

生产场景诊断器将新生成的条件、`callScene` 与 `changeScene` 识别为合法、可预览的核心语句，无错误或高级源码误报。AI 诊断复用该分析器；`patchDialogue` 修改对白时保留这些控制语句，独立抽查已通过。AI `insertBefore` 现有白名单仍不包含这三类控制语句，这是既有操作范围，不是新语法诊断失败。手工流程图读取 `flowchart.json`，不会因创建分支自动增加节点或连线。

封存和导出检查作品文件集合及精确字节摘要，不按选择前缀重新解释脚本；源码审查未发现新语法造成误阻断的入口。本轮随后实际完成 Studio 封存、GUI 导出及独立 EXE 三条内容路线，具体收据和范围见下节。

既有 parser 对部分带转义分隔符的高级选择存在边界，例如 `choose:(code=="a:b")->路\|口\:旁:old|留下:fallback;` 在进入组件前可能丢失 `:old`。本轮向导不生成这种语法；高级 Choose 保留测试直接提供 `ISentence.content`，只证明组件保留原文，不授予这类旧源码整个解析链通过，也没有修改 parser。

[最终保留检查](local/round26/preservation-after.json)在 UTC `2026-11-05T04:53:12.896204+00:00` 核对既有资料 2,323 项保持、私有输入未跟踪。运行后包与作者作品比较另见文末，不将文件保持检查扩成玩家 profile 内记录的恢复语义验证。真实中文输入法、声音试听、完整故障恢复、干净机器及下节未覆盖的 Windows 流程不从自动结果推导。

## 受控构建与程序包

本轮按 `baseline:build → editor:build → desktop:build` 完成受控来源链。[runtime 构建](local/round26/baseline-build.log)产生 25 项引擎文件，engine SHA256 为 `198dd456168de0a7572eb732fc8f919450d5b235d36da40c2604eaa152cf5fea`；[editor 构建](local/round26/editor-build.log)记录 408 项源码、255 项输出，同步 25 项 runtime 文件并保持模板 `game`。构建日志中的大 chunk 提示不计作失败。

[Studio 构建](local/round26/desktop-build.log)确认 Terre19/runtime10、引擎收据与 editor 来源通过，产物为 `.local/desktop-packages/MakeNovel Studio 20261105-121721-475e8b`，版本 0.0.26，36,291 内容文件，Electron 45.1.0 / Node v22.17.0。内容文件数不与来源映射或包含收据的物理文件总数混算。

## 已完成的原生作者与预览操作

本节来自主代理通过 Computer Use 对实际 Windows 程序操作的[正式原生验收记录](local/round26/native-acceptance.json)及[原始截图事件列表](local/round26/native-events-in-progress.json)。正式记录保存 34 张截图的实际 UTC、窗口/程序路径、文件大小和 SHA256，归纳为 11 项有界观察；截图数和观察项不加入自动测试 320 的计数。Studio 使用[独立作者/桌面目录与启动记录](local/round26/studio-first-launch.json)，作品位于 `.local/round26-author/games/conditional-workshop`。低/高信任 `trust=1/5` 的入口选择、素材、`memory.txt` 和 `结局/同行.txt` 是预置夹具；后面的三路线、对白与汇合由作者在 GUI 向导中实际填写生成，不能把预置部分写成全部由 GUI 创作。

| 原生操作 | 已观察结果 | 证据 |
| --- | --- | --- |
| 条件与目标设置 | “同行”在 `trust>=5` 时可选，未满足则禁用，路线后切换 `结局/同行.txt`；“回忆”未满足时隐藏，调用 `memory.txt` 后返回；“告别”无条件并回汇合 | [条件](local/round26/wizard-conditions.png)、[场景目标](local/round26/wizard-destinations.png)、[完整向导](local/round26/wizard-complete.png) |
| 一次草稿事务 | 应用后为未保存草稿；一次撤销回已保存状态，一次重做恢复整组 | [应用](local/round26/draft-applied.png)、[撤销](local/round26/draft-undo.png)、[重做](local/round26/draft-redo.png) |
| 旧选择编辑器改名 | 选项名称与条件分别显示，把“同行”改成“同行约定”后条件仍在 | [分离显示](local/round26/choice-editor-conditions.png)、[改名保持](local/round26/choice-renamed-condition-retained.png) |
| 显式保存与重开 | 保存完成，关闭并重新打开 `start.txt` 后仍为已保存、扩展场景存在 | [保存](local/round26/scene-saved.png)、[重开](local/round26/scene-reopened.png) |
| 未封存门禁 | 首次 F6 在作品变更未重新封存时显示门禁并禁用存储；关闭预览后执行创作工具菜单封存 | [门禁](local/round26/preview-unsealed-guard.png)、[封存完成](local/round26/seal-complete.png) |
| F6 低信任选项 | `trust=1` 时“回忆”不显示、“同行约定”灰色；点击禁用项不推进，“告别”可选 | [选项状态](local/round26/preview-low-conditions.png)、[禁用点击](local/round26/preview-disabled-click.png) |
| F6 无条件路线 | “告别”自己的对白 → 共同汇合 → 原 `end` 回标题，没有进入其他路线 | [告别](local/round26/preview-fallback-dialogue.png)、[汇合](local/round26/preview-fallback-merge.png)、[标题](local/round26/preview-fallback-title.png) |

[保存前磁盘审计](local/round26/author-disk-before-save.json)仍为 715 字节原稿；[保存后源码审计](local/round26/author-source-after-save.json)为 2,426 字节，核心诊断无错误，10 个原节点身份保持、14 个新节点身份加入，原始各行顺序与原文保持。该审计与真实撤销/重做观察各自留证，不将源码比较替代界面行为。

## GUI 导出与独立启动

创作工具菜单封存当前作品 14 个文件，保留先前清单副本；作品 manifest 为 `fd018dd20f16dade5e92dda7d318e4dfde1404f0bd2a1ca440aebb8be669f9e0`。随后在 Studio 执行“导出为可执行文件”，原生资源管理器打开导出目录，见[导出完成画面](local/round26/native-export-folder.png)。

实际导出位于 `.local/round26-author/Exported_Games/conditional-workshop-2026-11-05T04-41-25-065Z-a40fa7dd`。[导出收据](local/round26/native-export-receipt.json)由目录中的 `makenovel-export.json` 原字节复制：`status=success`，92 项 ASAR 文件，projectId `7a3bfd60-7b1c-4d35-969a-b47b91079abe`，ASAR SHA256 `94c49f5b26e078c4f2f90adc3fa23aa693a96c8e56cea899df51372c9b1befa2`，manifest 与上述封存一致。这不是 CLI 替代 GUI 导出的记录。

Studio 随后正常关闭；[关闭核验](local/round26/studio-closed-before-standalone.json)于 UTC `2026-11-05T04:42:45.7272950Z` 确认程序列表及 3011 监听为空。独立 `WebGAL.exe` 随后以 TEMP 工作目录、仅 Windows 系统 PATH 和新的 `.local/round26-player-branch` profile 启动，见[启动收据](local/round26/player-first-launch.json)及[中文标题画面](local/round26/standalone-title.png)。它使用本次 GUI 导出的包，不是浏览器标签或开发服务中的页面。

| 独立玩家路线 | 实际结果 | 证据 |
| --- | --- | --- |
| 高信任调用并返回 | `trust=5` 时三个选项均可见可选；选“回忆”进入作者“回访”对白，再进入 `memory.txt` 的林回忆，经 `return` 回到主场景共同汇合，原 `end` 回标题 | [高信任选项](local/round26/standalone-high-conditions.png)、[调用前](local/round26/standalone-call-lead.png)、[回忆场景](local/round26/standalone-call-scene.png)、[返回汇合](local/round26/standalone-call-return-merge.png)、[标题](local/round26/standalone-call-title.png) |
| 高信任切场景 | 重新开始并选高信任，“同行约定”进入作者同行对白，切到中文路径 `结局/同行.txt`，显示林的同行结局，由该场景 `end` 回标题；未执行主场景共同汇合 | [路线对白](local/round26/standalone-change-lead.png)、[中文路径结局](local/round26/standalone-change-ending.png)、[标题](local/round26/standalone-change-title.png) |
| 低信任无条件路线 | 重新开始选低信任，“同行约定”灰色、“回忆”隐藏；点击灰项仍留在选择页，“告别”对白 → 共同汇合 → 原 `end` 回标题 | [选项状态](local/round26/standalone-low-conditions.png)、[禁用点击](local/round26/standalone-disabled-click.png)、[告别](local/round26/standalone-fallback-dialogue.png)、[汇合](local/round26/standalone-fallback-merge.png)、[标题](local/round26/standalone-fallback-title.png) |

以上三条内容路线各实际完成一遍。窗口里验证了隐藏、禁用和条件满足后的可选行为；运行时目标加载失败兜底与同名流程图修复仍引用自动测试，没有把正常原生路线扩成这两项的窗口故障注入。没有据此新增真实输入法、声音听感、存档/恢复或物理断电结论。

## 包来源核对与退出现场

[正式包审计](local/round26/package-integrity-baseline.json) **9/9 通过**：Studio 全部内容文件与 36,293 条来源映射对应、8 项生成文件可追溯、editor 收据源码/输出一致、播放器入口适配对应、GUI 游戏 ASAR/外壳/作品清单与当前源码对应，版本及两条补丁链一致。其历史字段名 `cli` 保存的是本次 Studio GUI 导出包，报告明确 `exportOrigin=native-studio-gui`，不能据字段名把本次导出写成 CLI。

| 核对对象 | 正式采样结果 |
| --- | --- |
| Studio 完整目录 | 36,292 个物理文件、1,139,396,842 字节（36,291 内容文件另加收据） |
| Studio 收据 SHA256 | `5c1b110080576743049d38256f9a2c378681e47abca8f9b3141fa6fd448a38b9` |
| GUI 独立玩家完整目录 | 81 个物理文件、312,980,840 字节 |
| 玩家 ASAR | 92 项文件，其中 public 41、非 public 51；解包 native 文件 8 项 |

该基线的实际采样为 UTC **2026-11-05 04:44:12.479 至 04:45:01.498**，与独立玩家操作并行，已晚于作者操作和部分玩家事件；不得写成“所有 GUI 操作之前”。首次审计因 helper 对摘要的 canonical 序列化计算不一致而失败，原[尝试记录](local/round26/package-integrity-baseline-attempt1.json)保留；修正审计 helper 后重新核对，包未为迎合断言而修改。正式结果只引用修正后的 9/9。

独立播放器完成低信任路线后用 Alt+F4 正常退出；[最终进程记录](local/round26/native-finished-processes.json)于本地 **2026-11-05 12:48:12 +08:00** 确认无 Studio/玩家进程和监听，新的原生窗口清单也未发现这两个程序。此处是正常退出，不能记作崩溃或强退恢复。

[运行后完整包比较](local/round26/package-integrity-final-20261105T044750673470Z.json)在 UTC `04:47:50.673470–04:48:52.330885` 核对 Studio 36,292 与独立玩家 81 个物理文件：文件集合、大小和 SHA256 全部等于上述带时间基线，无新增、缺失或变化。[作者作品与来源终检](local/round26/source-author-final-2026-11-05T04-50-42-497Z.json)在 UTC `04:50:42.497–04:51:02.313` 确认作者目录 18 文件与封存保持，Studio 36,293 条记录来源仍与当前文件一致。这两项只读审计没有读取玩家 profile，不推定存档/恢复的新测试结果。
