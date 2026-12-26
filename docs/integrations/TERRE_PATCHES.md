# Terre 补丁重放

MakeNovel `0.0.35` 的 81 份 Terre 顺序补丁使用上游提交 `cf73dd58535d3ef15bddf0852adee153fa92d7da`。第 26 份提供跨场景引用查询。[引用检查记录](../evidence/ROUND36_ASSET_REFERENCES.md)

第 27 份接入素材面板、影响预览和按摘要提交的服务。第 28 份增加配置草稿恢复，并让 SVG 解析依赖复用上游冻结锁中的 sax 1.4.4，使安装、构建和导出继续使用同一份锁文件。工作台与 CLI 源码随根仓分发。[清单与 SHA-256](../../patches/terre/manifest.json) · [归集文件与源码树](../evidence/local/round38/patch.json)

第 29 份提供图形自由表达编辑，与先前独立分支使用的第 27 份内容相同。[作者操作](../RUNTIME_AI_BRANCH.md)

第 30 份更新后端端到端测试，覆盖实际首页和 API 就绪响应，并在测试结束后关闭应用。可用 `npm.cmd run test:editor-e2e` 在隔离作者库复跑。

第 31 份修复 Windows 写锁声明在释放瞬间引发的读取竞态。其他写入者会在原截止时间内重读同一个声明；只有确认进程已退出才能回收他人的声明。[并发重现与回归](../evidence/INTEGRATED_FULL_REGRESSION.md)

第 32 份让模板样式的 `image-set()` 引用参与素材删除预检，并在自带引擎的作品导出时排除作者的素材授权登记和立绘校准方案。[补丁](../../patches/terre/0032-player-exports-and-template-asset-links.patch)

第 33 份让自带引擎作品的标题入口、清单、关联样式表和作者保存的立绘校准方案参与素材替换与删除的影响预览，并在提交时复查。[补丁](../../patches/terre/0033-title-and-figure-plan-asset-impact.patch)

第 34 份让提案的素材复查与场景写入共用作品锁，补齐配音交付格式的素材导入和替换，并修正含 `#` 的标题素材与作品内相对场景路径的识别。[补丁](../../patches/terre/0034-guarded-scene-assets-and-media-paths.patch)

第 35 份按 HTML 文档的基准地址识别自定义标题页的图片与样式引用，供素材替换预览和删除提交复查。依赖锁定 parse5 7.3.0 及 entities 6.0.1。[补丁](../../patches/terre/0035-html-base-asset-references.patch)

第 36 份按 WebM 中声明的轨道类型与编码检查音频和视频素材，Studio 返录核对与 Terre 的导入、原位替换复用相同检查。[补丁](../../patches/terre/0036-verify-webm-media-tracks.patch)

第 37 份将 HTML `<object data>` 的图片纳入素材影响预览，并在编辑器和 Terre 的素材读写中保留已有作品目录名中的字面百分号。[补丁](../../patches/terre/0037-title-object-and-project-names.patch) · [复验](../evidence/REVIEW_OBJECT_PERCENT.md)

第 38 份还原标题页 CSS URL 中的转义字符，并让 Terre 的 M4A 素材检查与 Studio 返录核对共享 MP4 音轨识别。[补丁](../../patches/terre/0038-css-escapes-and-m4a-audio-tracks.patch) · [复验](../evidence/REVIEW_CSS_M4A.md)

第 39 份在素材上传、清单和变更中保留原文件名中的百分号，并按媒体 URL 对应的文件检查剧本引用。[补丁](../../patches/terre/0039-literal-percent-asset-filenames.patch) · [复验](../evidence/REVIEW_PERCENT_ASSETS.md)

第 40 份还原浏览器上传的 UTF-8 文件名，并让背景选择器能将字面百分号写入场景的素材 URL。[补丁](../../patches/terre/0040-upload-filenames-and-background-picker.patch) · [复验](../evidence/REVIEW_UPLOAD_PICKER.md)

第 41 份编码背景文件名中的分号，编辑器转场预设继续使用场景中已有的媒体 URL。[补丁](../../patches/terre/0041-semicolon-backgrounds-and-scene-presets.patch) · [复验](../evidence/REVIEW_SEMICOLON_BACKGROUNDS.md)

第 42 份为立绘选择启用场景媒体 URL 编码，并让变换工具用原始文件名查询尺寸。[补丁](../../patches/terre/0042-figure-assets-and-transform-paths.patch) · [复验](../evidence/REVIEW_FIGURE_RECOVERY.md)

第 43 份修复导出清单中作品名与简介的转义和误替换，并缩短过长的 Windows 导出目录名，在回执记录完整名称。[补丁](../../patches/terre/0043-export-manifest-and-output-name.patch) · [复验](../evidence/REVIEW_EXPORT_AND_PLAYER_START.md)

[第 44 份](../../patches/terre/0044-export-copy-diagnostics-and-file-set.patch)补全 Windows 导出文件集合核验和复制拒绝提示。[第 45 份](../../patches/terre/0045-escape-hash-in-scene-images.patch)修复图形选图和转场预设对文件名中 `#` 的处理。

第 46、47 份提供 Studio 跨窗口外观、上下文帮助、作品库与独立练习引导。第 48 份将工具文案与作品题材分离，统一源码与图形编辑配色。第 49 份增加空白模板和显式模板选择，Studio 与作者工具共用新建流程。

第 50 至 52 份简化图形编辑。普通对白默认插在末尾结束命令之前，焦点进入新台词。对白、转场与分支面板按需展开，脚本统计包含尚未保存的输入。

第 53 份增加静态立绘的[舞台定位与缩放](../../patches/terre/0053-position-static-figures-on-the-stage.patch)。第 54 份为[单个素材改名、移动与恢复](../../patches/terre/0054-preview-move-and-restore-media-with-references.patch)提供引用计划和版本保护。第 55 份让发布页与原导出流程共用 [Windows 文件检查](../../patches/terre/0055-review-windows-files-and-open-studio-release.patch)，在编辑器导出菜单增加入口。[本版核对记录](../evidence/STUDIO_PLAYER_0033.md) · [清单](../../patches/terre/manifest.json)

第 56 份整理[空作品库和分支目标的显示](../../patches/terre/0056-read-branch-destinations-and-empty-library.patch)。向导生成的唯一标签按分支、汇合点与实际行号显示，原始名称保留在展开项与源码中。重复、未找到或自定义的标签仍按原文显示。选择跳转、路线匹配、存盘和恢复始终使用原值。

第 57 份加入[语句查找、键盘操作与输入框显示](../../patches/terre/0057-keyboard-command-picker-and-readable-actions.patch)。按名称或命令筛选，方向键浏览。取消返回来源按钮，插入与删除按更新后的场景定位，场景切换或改稿时不沿用旧焦点。深色模式统一提示文字、字段边界和主按钮悬停色。

第 58 份加入[舞台动作时间轴与差分锚点](../../patches/terre/0058-stage-action-timeline-and-calibrated-expressions.patch)。局部演出从当前段落和可确定的前文取初态，沿用原生语句，按现有文档修订写回。校准只读取当前作品确认过的 PNG 和方案。

第 59 份加入[批量移动及目录恢复](../../patches/terre/0059-batch-media-moves-and-folder-recovery.patch)。素材目录包含空子目录。服务按批次检查路径、文件身份、可用空间、引用与备份，在原记录外单独保存群组日志。工作台与命令行共用接口。资源列表的媒体改名也经过预览，打开的标签和目录跟随变更。

第 60 份[固定编辑器的 CommonJS 加载规则](../../patches/terre/0060-deterministic-editor-commonjs.patch)。对生产构建使用 `strictRequires: true`，在首次请求模块时执行初始化。语言服务依赖含条件加载，交给打包器自动判断时，两次独立构建出现过不同的加载代码。复验见[离线重建](MAINTENANCE_REHEARSAL.md)。

第 61 至 81 份与 Studio 0.0.35 配套。文件名与 SHA-256 见[清单](../../patches/terre/manifest.json)。

| 顺序 | 改动 |
| --- | --- |
| 61、63 | 素材上传后可直接选用，保留字面文件名。检查重名、扩展名和目录，新增语句需先选择资源或明确停止 |
| 62、67 | 静态网页发布、导出错误和目录反馈。阻止把嵌套作品包带入交付物 |
| 64 | 场景草稿与磁盘版本对照、留存和恢复。保存或替换前校验目标版本 |
| 65 | 分支向导、标签和名称校验。区分循环音效及对应停止操作 |
| 66 | 图形创建并重开 1–6 轮的短对话，生成受限原生脚本 |
| 68 | 素材接口测试初始化独立资料库，真实核对目录边界 |
| 69 | 给空白对白移焦时保留原文，一次撤销即可去掉新增对白 |
| 70 | 浏览命令控件时不重新序列化语句。没有实质修改时不分配新节点身份 |
| 71 | 等待、演出、对白等开关保留变量表达式和显式 false，编辑邻近字段不改写它们 |
| 72 | 网页清单预检和导出时标记当前共享引擎的静态入口，按交付清单启用可选 Live2D 库。保留旧版及自定义入口 |
| 73 | 模板替换前预览文件差异，核对来源与目标版本，在作品外保存可恢复的旧模板。保护新建目录，调整空白项目的已读文字颜色 |
| 74 | 模板源码与图形属性共用草稿、版本检查和历史。按节点更新样式，保留注释、内嵌图片和未知配置，保护素材、字体导入 |
| 75 | 作品 JSON 使用版本检查与本机恢复。验证动画结构并维护索引，保护只读文件。统一作品和模板的文件标签与键盘操作 |
| 76 | 流程图切换到版本化文件。首次保存只允许独占创建，保留未编辑的字段、数值和原始格式。支持节点、连线、主支线、场景关联与冲突恢复 |
| 77 | 图形编辑支持选择鉴赏画面、音乐和影片。目录选择、引用查询、改名和撤销按文件清单核对，避免空格与字面百分号混淆。动态目录参数留在源码中 |
| 78 | 在作品库或项目配置中按时间选择模板备份。按页读取本作品的记录，预览和恢复时复核文件版本，中断时优先恢复现场 |
| 79 | Windows 导出失败时尝试在本次新目录写入未完成标记，不覆盖已有文件。复制被拒时向 Studio 传递阶段、时间、错误码和文件名，供发布页诊断 |
| 80 | 让 33 个语句命令适配窄窗。功能区超宽时提供翻页和滚轮操作，键盘焦点自动移入可见区。恢复系统对比色，并补齐已有的英、日、韩翻译条目 |
| 81 | 分支、短对话等表单关闭后把键盘交还编辑区，焦点落在页面空白处时仍可保存和撤销。新分支默认接在刚写的句子之后。输入法组字时工具栏高度不变，不再误报待处理文件。作品库「设置」按钮的读屏名称与文字一致 |

第 73 至 80 份的验证见[模板、资源与玩家菜单](../evidence/TEMPLATES_0035.md)，第 81 份见[桌面实操验收与修复](../evidence/DESKTOP_ACCEPTANCE_20261226.md)。模板样式与动画需要 WebGAL 第 47、48 份补丁。鉴赏影片的 `-video` 参数需要 WebGAL 第 53 份补丁。

WebGAL 的独立补丁顺序与变更说明见[运行时清单](../../patches/webgal/manifest.json)和[运行时补丁](RUNTIME_PATCHES.md)。

## 第三十一轮模板、作者素材配置与共享预设

| 项目 | 当前值与证据 |
| --- | --- |
| 新增第 22 补丁 | `0022-template-authoring-presets.patch`，111,872 字节；SHA-256 `2ae38a4881e35ad4410abe0655c8a7e8df6f631b4e4494a8941e90a3cdfbbae2` |
| 新增第 23 补丁 | `0023-bounded-large-asset-assertion.patch`，1,211 字节；SHA-256 `990c492fe5158b59ac055d582c8cac2a87633c0a2e76bca0d22510e739f68d5c` |
| 最终清单 SHA-256 | `603f0e8ec3c348292d95372ab95817781dd01f6778ae8c13298f4eea2ffdfdaa` |
| 开发树与独立重放树 | `cd91ff113b7a9e1330aa55ef080cd0d7e68a1b44` |
| 最终独立重放 | [J 批 / 最终 JSON](../evidence/local/round31/terre-independent-replay-final.json)，23 份顺序应用、开发树一致、逆序恢复与真实 index 保持，18 项通过 |

第 22 补丁归集模板专用会话/就绪重放、GUI/AI 共用预设构造器、素材目录与只新增导入、配置版本事务及 GUI 待保存副本。11 个内置预设共用参数检查，图形应用仍为一次可撤销草稿修改；素材与配置接口保留明确 workspace/revision、原始源码和受限操作边界。桌面 ZIP、CLI 命令接线及根仓测试保持在根仓，不混入 vendor 补丁。

第 23 补丁只将大 Buffer 测试的深比较改为有界字节比较，解决 16 MiB 断言在默认堆下的测试开销，无新增产品行为。早期失败日志保留，修订后的后端 196 项及其余入口以[902 唯一汇总](../evidence/local/round31/automated-test-summary.json)记账；类型检查、构建和两条链的独立重放不加到该数。

修订 [editor 构建](../evidence/local/round31/editor-build-v2.log)、[Studio 构建](../evidence/local/round31/desktop-build-v2.log)与[包基线](../evidence/local/round31/studio-integrity-baseline-v2.json)对应 `20261106-204032-414761` 的 422 个编辑器输入和 264 个产物。v2 原生已完成冷模板首次样例/主动重载、立绘预设应用/撤销/重做/保存、合法配置冲突副本关/重开及明确载入磁盘；[源码回读](../evidence/local/round31/native-preset-readback/summary.json)和[配置回读](../evidence/local/round31/native-config-conflict/summary.json)各自确认保存结果。F6 短篇与 GUI 封存 37 文件/导出已完成，游戏基线为 81 文件/319,445,684 字节/117 ASAR 项；GUI ZIP 经[独立解压审计](../evidence/local/round31/zip-unpack-audit-v2.json) 11 项通过，82 文件 SHA/大小吻合。Studio/3011 关闭后，解压 EXE 已实际完成 8 句/end，正常关闭后[相关进程/监听为空](../evidence/local/round31/final-native.json)。[最终审计](../evidence/local/round31/native-final-audit/final-summary.json)确认 Studio 6/6、游戏与 40 个作者源项 2/2、ZIP/解压/交付副本保持；目录副本为原游戏 81 文件，启动说明只进入 ZIP，解压为 82 文件。错误要求目录副本也含说明的助手断言已修正并通过针对性复核，原失败保留。[最终旧资料保全](../evidence/local/round31/preservation-after.json)确认 6,356 项保持及私有输入未跟踪。该包中已展开的名称输入框在载入磁盘配置后仍显示旧值，第 24 份 Terre 补丁修复了此问题。[配置输入回归](../evidence/ROUND32_CONFIG_INPUT.md)

## 第三十轮多作品创作工作区（历史首版与修订来源）

`0021-multiwork-authoring-workspace.patch`包含19路径：前端桌面导航/预览参数、URL编码及样式，后端分组host、受控创建作品/场景和同目录创建API测试源码。桌面窗口注册、工作台/CLI/主题以及根仓会话测试不入vendor补丁。

| 来源 | 补丁字节/SHA256 | 完整重放树与验证 |
| --- | --- | --- |
| 首版，首个0.0.30正式包采用 | 56,274；`48b575f75f17750a47f59fa78d4577ac0f922c1bcb6cdadb1a66b39173b6e7ef` | `6c73a090240e4ee4cdda01196a3a9c80a3ca0266`；[独立重放18项](../evidence/local/round30/terre-independent-replay.json)通过 |
| 第三十轮修订版，仅新增库空scope处理差异 | 56,504；`a18454bf920222ec84f338606db24ed5b69074c6bcb9b337ca226b5e09c130f7` | `b8e9cfaae40798130fd20ae18a9090931acff9a6`；[v2独立重放18项](../evidence/local/round30/terre-independent-replay-v2.json)通过 |

v2[归集收据](../evidence/local/round30/terre-incremental-patch-v2.json)记录前20补丁不变、真实index保持、旧v1补丁与manifest另存；这不是追加第22份，也不重写旧轮次补丁。两次重放均用独立对象库和临时index，核验应用/幂等/Check/反向/完整树一致及真实index字节保持。

首包的runtime→editor→Studio受控构建和完整基线通过，已实际完成双作品保存/预览/关闭；这些只对应首版来源。v2修复库明确无scope时不附加空参数，编辑器UUID与非法参数拒绝保持，预览入口10/10；修订desktop142及全轮665/665已归档，修订editor/Studio构建及36,310文件/36,469来源基线通过；双工作台恢复/主题同步已有原生证据，模板重选后样例联动、GUI导出/独立两路线和Studio运行后核验已通过；首次模板无响应/空身份提示仍待改善，游戏终检2项、作者15项与5,681旧资料保全通过，详见本轮报告。backend162排除单列创建17，desktop子集不重复累计。历史链与操作说明如下。

`scripts/Apply-Patches.ps1` 在原版提交 `cf73dd58535d3ef15bddf0852adee153fa92d7da` 上应用根仓库审查过的补丁。submodule 仍锁定上游提交，根仓库保存补丁与清单。测试兼容适配单独位于 `integrations/terre-tests/`，不需要修改上游测试配置。

清单位置为 `patches/terre/manifest.json`，格式：

```json
{
  "baseCommit": "cf73dd58535d3ef15bddf0852adee153fa92d7da",
  "patches": [
    { "file": "01-reviewed-change.patch", "sha256": "64-digit SHA-256 of the exact patch bytes" }
  ]
}
```

补丁文件按清单顺序应用；清单与实际补丁需由维护者一起审查和提交。工具不会自动生成或接受缺失清单，不会静默更新 hash。

## 第二十九轮保存版预览（历史）

追加 `0020-saved-scene-preview.patch`，26,882 字节、13 个文件，SHA256 `1887eb8fc14b2e6cddd3bf63d4beae7a377bf0ea9ceb3f787da274f26d25300c`。前十九补丁字节保持。图形与源码编辑共用保存预览逻辑：按钮及 Ctrl+Shift+Enter 先完成保存，再发出当前句预览；可选的保存后自动预览只响应本次本地保存成功，不把未保存草稿、冲突、组合输入或外部刷新当作同步请求。

[独立重放记录](../evidence/local/round29/terre-independent-replay.json)确认 20 份顺序应用后的树为 `871067aed1487d3a266fb5b0666d816bb2bd666b`，与开发树相同，逆序恢复原版，实际 index 字节保持。相关保存预览自动测试 15/15；本轮全部八个代码入口共 443/443，前端类型检查、runtime→editor→Studio 构建通过。最终 0.0.29 程序内已验证保存并预览、普通保存后的自动预览、CLI 修改接力及未保存草稿冲突保护；这些原生结果单列于轮次报告。

## 第二十六轮条件与跨场景分支（历史）

`0.0.26` 从十八补丁完整树 `48cdc7fe8310b02539735436424fd9be2c59b85d` 追加 `0019-conditional-scene-branch-wizard.patch`。最终补丁包含六个前端源码/样式文件：`GraphicalEditor/components/BranchWizard.tsx`、`branchWizard.module.scss`，`SceneDocument/branchAuthoring.ts`、`branchSceneCatalog.ts`，以及 `GraphicalEditor/SentenceEditor/Choose.tsx`、`sentenceEditor.module.scss`；另含 `locales/en.po`、`ja.po`、`ko.po`、`zhCn.po`，共 **10 文件**。前十八份补丁和锁定上游提交保持。

| 项目 | 第二十六轮值 |
| --- | --- |
| 当前补丁数量 | 19 |
| 新增补丁 | `0019-conditional-scene-branch-wizard.patch`，50,524 字节 |
| 新增补丁 SHA256 | `61bb304bb5566a8fb60b48adda7fc0a08f237d8bc3591e931e758b0f74065753` |
| 补丁清单 SHA256 | `08a75e816f30f9ebe4b8e1b64dbbffe0073edb181e21c3f85135d4a20a6c2b90` |
| 开发树与独立重放树 | `d94fbfec3a9b6d7cb24ccbf626c143950ec6df51` |
| 独立重放 | 19 份顺序应用通过，树相同、逆序恢复干净 base，两个真实 index 字节保持 |

[最终独立重放 JSON](../evidence/local/round26/WebGAL_Terre-patch-replay.json)对应含四份 PO 的完整补丁；补全本地化之前的先行收据不再代表最终来源。向导新增六种数字比较、条件隐藏/禁用、无条件兜底以及本场景汇合/调用后返回/切换场景；安全相对目标来自当前作品递归目录，应用前重新核验存在性。新目录请求不会覆盖较新结果，过期文档、取消或卸载后的响应不能应用。所有路线带失败后汇合保护，保留原生执行器与一次草稿事务。

旧选择编辑器将条件前缀与可见名称分离，改名和改目标保持前缀原文；多个箭头的高级选项只读。根仓正式分支入口 106/106，六个唯一入口共 320/320，前端 tsc 无诊断；实际组件回调和运行时边界测试不替代中文输入法或新 Windows 包验收。构建、封存、导出和原生结果在[第二十六轮记录](../evidence/ROUND26_CONDITIONAL_BRANCH.md)单独更新。新增测试、目录夹具和证据不混入 vendor 补丁。

## 第二十四轮多句分支向导（历史）

`0.0.24` 从第十七补丁完整树 `a6fccc5292824a0beb6f64712e5cd7edccf49902` 追加 `0018-multiline-branch-wizard.patch`。前十七份字节和锁定上游提交保持，只修改三个前端文件：`BranchWizard.tsx`、`branchWizard.module.scss`、`branchAuthoring.ts`。

| 项目 | 第二十四轮值 |
| --- | --- |
| 当前补丁数量 | 18 |
| 新增补丁 | `0018-multiline-branch-wizard.patch`，27,821 字节 |
| 新增补丁 SHA256 | `e75b8051b47b1c2ed7a6cd2e7965187cad66eeba6c8e39ff987ae7747bbc5c7b` |
| 补丁清单 SHA256 | `a5daeb231346e951779720d3106a2844a31cbf65b5bfe49853ffe176cdc06340` |
| 开发树与独立重放树 | `48cdc7fe8310b02539735436424fd9be2c59b85d` |
| 独立重放 | 18 份顺序应用通过，树相同、逆序恢复干净 base，两个真实 index 字节保持 |

[独立重放 JSON](../evidence/local/round24/WebGAL_Terre-patch-replay.json)登记树与 index 结果；[构建日志](../evidence/local/round24/build-desktop.log)记录当前 18/18 反向检查通过。补丁支持每路线 1–8 句、汇合 0–8 句的独立说话人和对白，稳定本地表单 ID、增删排序后的焦点/选区恢复，以及组合输入期间的结构保护。保留旧单句输入接口，应用仍为一次草稿事务，不自动保存；原注释、BOM、换行及已有节点身份保持。

嵌套复用已有原生语句前插入入口，本轮用真实 parser/executor 验证内层汇合后继续所属外层和原剧情，未迁移执行架构，也未新增条件分支编辑。分支 55/55（原 34 + 新增 21），前端 tsc 通过；全轮十个唯一自动入口合计 383/383。实际 Studio 已通过本次 `ni` 候选 Ctrl+S 保护、上移后继续输入原句、四路线 2/1/1/1 句和 2 句汇合、一次撤销/重做、内层两选项插入、保存重开与封存 13 项；源码核验确认 26 节点和外层原文/身份保持。F6 独立窗口已显示四选择，GUI 导出对应 91 项 ASAR；跨包 profile 拒绝及旧档副本兼容已另行实测；独立 EXE 五条内容路径已实际走至所属对白、内层返回、两句汇合和标题，正常退出后三包文件保持；推进混合空格与点击，不扩大为全键盘通过。续玩发现的结束后首键问题由 runtime 第九补丁修复，第二十五轮新包Space/Return首键已原生复验，有限强退恢复和文件保持另记。详见[第二十四轮记录](../evidence/ROUND24_MULTILINE_AND_PLAYER.md)。

独立播放器单实例入口和模板适配位于根仓 `integrations/player-shell/`，由根仓 CLI 导出及桌面制包接入，不包含在本 vendor 补丁中；旧缓存、上游 main/preload 和玩家数据位置保持。Studio 制包的 36,291 个内容文件与 36,293 条来源映射是两种计数，不能写成同一文件总数。

## 第二十三轮图形选择分支（历史）

`0.0.23` 从第十六补丁完整树 `b7265592850826e800325f3009ecaba160d991d6` 追加 `0017-graphical-branch-wizard.patch`，前十六份补丁原字节保持，锁定上游仍为 `cf73dd58535d3ef15bddf0852adee153fa92d7da`。

| 项目 | 第二十三轮值 |
| --- | --- |
| 当前补丁数量 | 17 |
| 新增补丁 | `0017-graphical-branch-wizard.patch`，29,954 字节 |
| 新增补丁 SHA256 | `6d4dbc68b4bb9c41de6adab3441657da93175e65c62d2a9ac774467567832904` |
| 补丁清单 SHA256 | `73ccd24adff5056c00b6f41be5eef6545af71e4057025b75f53c86c3c6ba4487` |
| 开发树与独立重放树 | `a6fccc5292824a0beb6f64712e5cd7edccf49902` |
| 独立重放 | 17 份顺序应用通过，树完全一致，逆序回到 base，源码与独立 checkout 的真实 index 字节不变 |

[最终重放 JSON](../evidence/local/round23/WebGAL_Terre-patch-replay.json)登记本次结果。首次检查的顺序/逆序已通过，但 Git 可选 stat-cache 刷新改变了 index 字节；禁用该刷新后重跑全部检查通过，不能把首次 index 断言直接记作产品故障或最终通过。

补丁新增原生图形编辑器中的选择分支向导，使用 `choose/label/jumpLabel` 创建 2–4 路对白和汇合，检查名称碰撞、源文档版本、组合输入、重复操作及卸载后的过时回调。应用复用场景文档的一次历史事务，保留原注释、BOM、换行和已有身份；高级条件和跨场景结构没有据此获得完整编辑支持。根仓测试夹具与证据不混入 vendor 补丁。

分支 34/34 代码测试包括生产执行器逐一执行两选项和四选项的六条路线；整个 Round23 的 19 个唯一代码入口为 691/691，原生存储 40 次单独记录。当前 0.0.23 Studio 已实际通过真实候选与组合期禁存、取消不写盘、完整分支一次撤销/重做、保存关闭重开、菜单封存 13 项和 F6 路线一。程序内导出收据确认 89 项 ASAR；独立 EXE 在 Studio 关闭后走通两路、汇合并各自回标题，包内 81 文件游玩前后完全不变。构建、源码树、真实界面和目录包核验各自留证，完整 G1/G2、四路窗口及复杂分支不因此默认通过。详细范围见[第二十三轮](../evidence/ROUND23_BRANCH_AND_RESTORE.md)。

## 使用

在项目根、停止对 vendor 源码的并行写入后运行：

```powershell
pwsh -NoLogo -NoProfile -File scripts/Apply-Patches.ps1 -Check
pwsh -NoLogo -NoProfile -File scripts/Apply-Patches.ps1 -Apply
```

无参数等价于 `-Apply`，默认目标为 `WebGAL_Terre`。`-Target WebGAL` 使用独立的运行时清单，见 [运行时补丁与模板同步](RUNTIME_PATCHES.md)。`-Check` 报告已经应用的数量和剩余可应用数量；返回成功表示当前状态是已审查的 base 或补丁前缀，不代表所有补丁已经应用。`Already applied` 表示全部补丁已在工作树中，重复调用不再写文件。测试新 clone 可额外指定绝对 `-RepositoryPath` 和 `-ManifestPath`。

## 状态校验与失败处理

1. 验证固定上游 SHA、清单 baseCommit、每份补丁 SHA-256 和清单目录边界；工作树里的暂存改动会被拒绝。
2. 用独立临时 Git index 从上游构建 base 与各补丁前缀的树。另一个临时 index 收集真实工作树的 tracked 文件和未忽略的新文件；必须完全匹配其中一个已知树。
3. 对已应用的前缀，在第三个临时 index 逆序执行 `git apply --reverse --check` 和反向应用，要求最后回到原版树。该步骤兼容重叠补丁、新增文本文件及 binary diff。
4. 正式应用前再次比对工作树，每份应用后比对预期树。未知改动、缺文件、额外未忽略文件、hash 不符或应用失败均停止，不执行 reset/clean，也不自动抹掉用户修改。

临时 index 放在根 `.local/patch-tools/` 并在结束时删除。工具可能向 Git object database 写入 blob/tree，但不更新真实 index、HEAD 或分支。Git 自身负责路径校验与正常 attributes 行尾规范化；忽略的构建产物不参与树比较。不要在并行进程持续写源码时使用该工具：应用前后检查能发现变化，但不构成跨进程文件锁。中途失败时已应用的已知前缀会保留，确认现场后可再次调用。

拒绝未知修改时，先查看 `git -C vendor/WebGAL_Terre status --short` 和实际差异，保存/审查修改。不要通过删除文件、强制覆盖或扩大忽略规则绕过检查。

## 导出已审查修改

Git 默认 diff 不包含未跟踪的新文件。建议在单独 PowerShell 进程中用临时 `GIT_INDEX_FILE`，从固定 HEAD `read-tree`，再把**明确审查过的路径** `git add --all -- <paths>` 放入临时 index，最后执行：

```powershell
git -C $checkout diff --cached --binary --no-ext-diff --output=$patchPath HEAD --
if ($LASTEXITCODE -ne 0) { throw 'Patch export failed' }
```

使用 Git 的 `--output` 直接落盘，避免 PowerShell 重定向改变补丁编码。随后计算 `Get-FileHash -Algorithm SHA256 -LiteralPath $patchPath`，生成清单；恢复调用进程原本的 `GIT_INDEX_FILE` 并删除临时 index。不要向真正的 submodule index 暂存改动来导出，也不要把 root 的私有输入文档加入补丁。

公开之前至少在干净 clone 检查和应用，并在当前开发工作树运行 `-Check` 验证其准确等于清单补丁树。通过测试不等于依赖升级或 Windows 发布验收。

## 工具回归证据

可重复测试入口 `integrations/patch-tests/Test-PatchReplay.ps1` 在新的 shared clone 中生成两份有重叠修改的夹具补丁，包含新增 UTF-8 文本和二进制文件。测试覆盖纯检查、前缀识别、顺序应用、结果字节比对、二次幂等、真实 index 保持、反向恢复，以及 tracked、untracked、staged 用户改动拒绝。测试只操作新 clone，不修改工作中的 vendor。夹具保留在根 `.scratch/`，机器结果保留在忽略的证据目录，脚本不是发行验收。

结果与原始日志：`docs/evidence/local/round2/patch-replay-result.json` 和 `patch-replay.log`。真实产品补丁的独立重放应在导出清单后另行执行并记录。

## 第三轮产品补丁

`0.0.3` 保留 `0001-local-editor-versioned-scenes.patch`，按顺序追加 `0002-scene-contract-identities-windows-export.patch`。第二份包含核心场景分析、持久节点身份及图形局部编辑、源码诊断和 Windows native ASAR 旁置修复。两个 submodule 的锁定提交均未改变。

| 文件 | SHA256 |
| --- | --- |
| 0001 | `eb998275cca8241be8206ce85e3a0a9d1bb6371d72ea87d289906657d55a7da5` |
| 0002 | `0a61e99b72608d91a28d63b7411ef95e84670a496a5e399004cb8ed449e23459` |

2026-10-07 在无 alternates、无共享对象的独立干净 clone 中通过 17 项检查：纯检查 `Ready 0/2`、顺序应用 `Verified 2/2`、重复调用幂等、最终工作树和开发树一致、临时 index 逆序撤销 `0002 → 0001` 回到上游树。两个仓库的真实 index 前后 SHA256 完全一致。最终树为 `00be9825e28de33ef40b8e10bd2b7642fdfe9b35`；本地机器报告在 `docs/evidence/local/round3/product-patch-replay.json`。

这是源码可重放检查，产品构建、198 项代码测试与 GUI 子项另见 [第三轮证据](../evidence/2026-10-07-round3.md)。

## 第四轮产品补丁

`0.0.4` 保留前两份补丁的原始字节和摘要，追加 `0003-document-history-draft-recovery.patch`。内容包括场景共享历史、组合输入边界、草稿恢复面板与存储，以及保存工作区前置条件。第三份从第二份应用后的完整树导出，不能直接相对原版 HEAD 导出后再追加，否则会重复包含旧修改。

| 文件 | SHA256 |
| --- | --- |
| 0003 | `78408e0d6fbd4596a043616823a4eb6e6d3bf1cb3902dd04461f906ade677926` |

三份补丁的最终树为 `18b0104c074def8309016c95b9e6e173d743bd47`。构建、独立重放和真实编辑器结果统一见 [第四轮证据](../evidence/2026-10-07-round4.md)。WebGAL 的画布修复使用自己的清单，不能与 Terre 补丁混用。

## 第七轮有限导演补丁

本轮在前三份原字节之后追加 `0004-dialogue-director-session.patch`，从第三份完整树 `18b0104c074def8309016c95b9e6e173d743bd47` 导出增量；submodule HEAD 仍为原版 `cf73dd58535d3ef15bddf0852adee153fa92d7da`。第四份不能直接应用到裸上游，也不重复包含前三份修改。

| 来源 | 第七轮审查值 |
| --- | --- |
| `0004` SHA-256 | `8d9f4c93e176ef47ca372b9b804a190ba1f225859cf3aca058801e759f92aafb` |
| 四份补丁后的完整 tree | `bf2524446919f35385194a1e7b9a3dab3c0aa09a` |

范围是普通单行对白及其紧邻的既有安全舞台/声音命令：局部导演会话复用原生 parser 与已有 token 编辑器，编辑时独立草稿，按需登记节点身份；一次应用到共享文档、整步撤销，主文档或历史版本改变时拒绝过期应用。等待与独立注释只读，未知/条件/多行语法继续作为边界，不推断早先对白或分支的继承舞台。面板打开期间禁用舞台执行入口，应用后仍须显式保存再预览，不新增直接写盘通道。

同份补丁包含导演弹窗的限定样式优先级修正，避免 Fluent 默认宽度和 grid 布局覆盖面板；`stageImageExtensions` 仅给背景、立绘与差分三个选择器增加 SVG，可选视频/模型入口仍沿用原限制，不全局放宽图像选择类型。图形控件代码回归 30 项通过，包含实际控件 SVG 参数和关闭面板前同步释放预览占用的检查。最终浏览器已独立验证修复后布局、选材、取消、整步撤销/重做、保存重开及原生预览；真实 Windows 中文 IME 候选输入仍未验收。

本轮最终构建和独立重放已完成。后续修改第四份补丁时仍需重新构建，并在构建/导出/写源码/Git index 刷新停止后执行完整独立重放：

```powershell
pwsh -NoLogo -NoProfile -File integrations/patch-tests/Test-RuntimePatchReplay.ps1 -Target WebGAL_Terre -ExpectedPatchCount 4 -EvidencePath docs/evidence/local/round7/terre-independent-replay.json
if ($LASTEXITCODE -ne 0) { throw 'Terre independent replay failed' }
```

最终独立重放 **18/18** 通过，准确匹配上表 `0004` 摘要和完整树，未沿用旧补丁或前轮树的检查结论。新脚本使用无 hardlinks/alternates 的独立 clone、临时 index 验证正反向和幂等，并核对开发树及真实 index 不变；完整语义见 [补丁回归说明](../../integrations/patch-tests/README.md)。最终 GUI、模板同步和 EXE 结果分别记录，不由补丁应用成功推定。第七轮最终 EXE 在开发服务全程停止时独立通过坏 SVG failed 后两种拒存、原槽保留、快读 BASE、换 day 恢复两种保存，以及正常退出重启后槽 2 恢复 RECOVER 和双角色；未全机断网，详细有限证据见 [第七轮记录](../evidence/2026-10-08-round7.md)。

## 第八轮新增命令与来源补丁

`0.0.8`（2026-10-09）保留 `0001` 至 `0004` 的原始字节，追加 `0005-director-insertion-source-context.patch`。第五份从第七轮完整树导出增量，不重打前四份，也不修改 submodule 的锁定 HEAD。

| 来源 | 第八轮审查值 |
| --- | --- |
| 增量导出基树 | `bf2524446919f35385194a1e7b9a3dab3c0aa09a` |
| `0005` SHA-256 | `ea937296a3d21d9d0d9a1a1c495b06a4276a83c36bfe792963877f7306415d22` |
| 五份补丁后的完整 tree | `40dc0cb9472a10018d43e16eb462dc2d5e4ba79e` |

审查范围仅为原导演会话、面板及其样式三个文件。局部会话可新增完整单行 `changeBg`、`changeFigure`、`bgm` 和 `playEffect`，复用既有原生插入器放到所选对白及其独立身份标记前。新增命令有新身份，仅本次新行可撤掉；原行不删不重排，未改原行不因位移补登记身份。插入后核对原生语句数量、语义与行位移，提交仍检查完整源文和历史版本，一次应用只产生一步共享文档修改。

新建素材限定静态图片 png/jpg/jpeg/webp/svg、音频 mp3/ogg/wav/opus，或明确关闭 `none`；空素材、占位提示、条件、插值、未知参数及身份/额外语句注入不能作为新增命令进入共享稿。面板选材未完成时保留独立待选卡并阻止应用；撤掉或取消后迟到回调不得写入。原生序列化器的长行折叠经过原生预处理及单命令检查，新增行另有重选素材入口用于从关闭状态恢复，重选后更新该控件实例并拒绝旧缓存回调。

只读来源展示当前场景线性前文的最近命令及位置，区分本句前设置与较早前文、明确 `none`、未见及未知。允许越过简单对白、等待和注释；标签、控制流、动作、条件、未知参数与插值构成边界。差分仅显示命令来源，不推断模型/图片目标上的结果；效果音来源不代表此刻仍在播放。这不是跨分支舞台重建，也不扩展到新增差分、视频、模型、原行删除或完整时间轴。

在构建、导出和源码写入停止后，按五份清单进行独立重放：

```powershell
pwsh -NoLogo -NoProfile -File integrations/patch-tests/Test-RuntimePatchReplay.ps1 -Target WebGAL_Terre -ExpectedPatchCount 5 -EvidencePath docs/evidence/local/round8/terre-independent-replay.json
if ($LASTEXITCODE -ne 0) { throw 'Terre independent replay failed' }
```

以上 hash/tree 记录导出目标，不等于重放或产品验收结果。第八轮重放、构建、真实 GUI 与 Windows 结果分别以当轮最终证据为准，不能沿用第七轮 `4/4` 和 `18/18` 的结论。

最终本轮五补丁独立重放 **18/18 通过**，准确匹配上述 `0005` SHA 与完整树，两个真实 index 保持原字节；证据为 `docs/evidence/local/round8/terre-independent-replay.json`。构建和有限 GUI/Windows 结果独立记录于 [第八轮证据](../evidence/2026-10-09-round8.md)。

## 第九轮来源定位补丁

`0.0.9` 保留 Terre 0001–0005 原字节，追加 `0006-director-source-navigation.patch`。从第五份完整树 `40dc0cb9472a10018d43e16eb462dc2d5e4ba79e` 导出五个前端源文件；不改变原生运行时、后端、锁文件与上游HEAD。

- 0006 SHA-256：`90d536c4550d1860944e121ce1e44dd587ed96bc18b466804331b90457bd2ad4`，25,781字节。
- 六份完整 tree：`cae19ae2f2d9619016fbb726b442923a28fdbb4d`。
- 清单 SHA-256：`5a8d7705d5af50e492985176fd891d70fdc3390b7aac40fde234f9bdc6670ee8`。

新增精确来源/返回位置契约、导演面板定位入口和输入门禁、GraphicalEditor虚拟列表焦点/高亮/返回与生命周期失效、backdrop草稿保护。定位不改稿、保存、登记ID或执行预览。独立重放 **18/18**，无hardlinks/alternates，正反向、幂等、开发树与两个真实index均核对通过。

```powershell
pwsh -NoLogo -NoProfile -File integrations/patch-tests/Test-RuntimePatchReplay.ps1 -Target WebGAL_Terre -ExpectedPatchCount 6 -EvidencePath docs/evidence/local/round9/terre-independent-replay.json
```

本轮构建、500项代码、长场景GUI与文件保持另见 [第九轮证据](../evidence/2026-10-09-round9.md)。未导出新Windows包，不把前轮EXE结果记作本轮验收。

## 第十轮结构编辑补丁

`0.0.10` 保留 Terre 0001–0006 原字节，追加 `0007-director-structure-editing.patch`，从第六份完整树 `cae19ae2f2d9619016fbb726b442923a28fdbb4d` 增量导出。仅修改 `directorSession.ts`、`DirectorPanel.tsx` 和面板样式，不改锁文件、后端或 runtime。

- SHA-256：`32d9a1cd5bca8394e1b1e701d8572b2171b6652722139da7590a696786396ae4`，29,873 字节。
- 七份完整树：`88fc8d1c98e50326f2028d390683bb2fece1ca37`。
- Manifest SHA-256：`ebfa3b4592add9089fd799c6c32106b0d603ac3748489831a97caf83a176eea8`。

删除仅支持本组安全舞台命令，作者行内注释转为只读独立行，所属身份元数据去除；重排只交换物理相邻的完整原生块，携带 legacy 身份，保留未登记状态。等待/独立注释/空行/对白是硬边界，变量和连续执行参数拒绝结构操作。重新解析后检查全场景原生句子及位置映射，原有完整源码/历史版本门禁与整批撤销继续生效。确认卡绑定具体局部源码，失焦提交、IME/pending/错误守卫和稳定身份回调避免丢稿或误改行。

独立干净 clone 的 18 项重放检查通过，真实 index 字节保持；七补丁产物树与开发树一致，反序移除回到锁定原版。机器报告位于 `docs/evidence/local/round10/terre-independent-replay.json`。运行命令：

```powershell
pwsh -NoLogo -NoProfile -File integrations/patch-tests/Test-RuntimePatchReplay.ps1 -Target WebGAL_Terre -ExpectedPatchCount 7 -EvidencePath docs/evidence/local/round10/terre-independent-replay.json
```

代码、实际构建、GUI 与文件保存证据见 [第十轮报告](../evidence/2026-10-09-round10.md)。

## 第十一轮等待编辑补丁

`0.0.11` 保留 Terre 0001–0007 与 WebGAL 0001–0004 原字节，追加 `0008-director-wait-editing.patch`。增量基树 `88fc8d1c98e50326f2028d390683bb2fece1ca37`，仅涉及六个前端源文件及四份翻译目录；后端、锁文件、上游 HEAD 和 runtime 不变。

- SHA-256：`90461f066ba5e6fe5f2e21a90557b873a4c5d6d883f49df78f481c4acbb1a5ae`，27,240 字节。
- 八份完整树：`9251575c495fe730b409526f0af9e07cbbf14d3e`。
- Manifest SHA-256：`91274b87c08fb8543b22e33f6798c1f579ef6293aada2dff057e7b7bd78ff252`。

Wait 保留原生控件，在导演会话先验证原始输入，阻止非法时长被序列化器解释成注释。支持范围为 0–2147483647 的十进制整数和可选布尔 nobreak；等价修改保持原拼写和身份，全语义往返恢复原字节，并复核原生解析。执行说明复用原生 ADD_NEXT_ARG_LIST，区分 BGM/SE 的隐式连续执行与其他命令的显式参数；不创建独立执行器或累计时间轴。

独立无 alternates clone 的正向、幂等、反序和真实索引保持检查 **18/18 通过**。记录 `docs/evidence/local/round11/terre-independent-replay.json`；运行：

```powershell
pwsh -NoLogo -NoProfile -File integrations/patch-tests/Test-RuntimePatchReplay.ps1 -Target WebGAL_Terre -ExpectedPatchCount 8 -EvidencePath docs/evidence/local/round11/terre-independent-replay.json
```

代码、构建、保存与实际播放分别见 [第十一轮报告](../evidence/2026-10-09-round11.md)。


## 第十二轮背景转场补丁

`0.0.12` 保留Terre0001–0008/runtime0001–0004原字节，追加 `0009-director-background-transition.patch`。增量基树 `9251575c495fe730b409526f0af9e07cbbf14d3e`，仅五个前端文件；上游HEAD、锁文件、后端与runtime不变，构建后无需新增PO变更。

- SHA256 `086b3406d25f587b1d9903acada47911b635aedc7fbef75612266b3c1a76f487`，24848字节。
- 九补丁完整树 `7863611a8c1e2a566a84a0162b6aa0e7d3570f7a`。
- Manifest SHA256 `2cfa7a0efe518b76164f339d5350931126eea517c7d6fde9e3713bfb06dbca67`。

复用原生ChangeBg，raw整数/空值先校验再局部写回，保持next缺省/false、长折行和完整背景往返语义；高级只读行仍用原控件初值。导演111及图形107回归通过。最终独立clone正向、幂等、反序和真实index保持检查18/18通过。首次重放因期间重新导出补丁触发hash门禁，最终固定补丁复测通过，分别保留机器证据。

```powershell
pwsh -NoLogo -NoProfile -File integrations/patch-tests/Test-RuntimePatchReplay.ps1 -Target WebGAL_Terre -ExpectedPatchCount 9 -EvidencePath docs/evidence/local/round12/terre-independent-replay.json
```

代码、受控构建、真实编辑与播放、未运行Windows范围见 [第十二轮报告](../evidence/2026-10-09-round12.md)。


## 第十三轮静态立绘转场补丁

`0.0.13` 保留 Terre0001–0009/runtime0001–0004 的原字节，追加 `0010-director-figure-transition.patch`，增量基树 `7863611a8c1e2a566a84a0162b6aa0e7d3570f7a`。仅四个前端文件：原生 ChangeFigure、编辑器 props、DirectorPanel 与 directorSession。

- SHA256 `5e3ba82f9b9e2245634803837ea9dbe8e882da5f9cfb672e3129cb1c6fc4ea29`，24373 字节。
- 十补丁完整树 `23c07e4ee8229c7d413493128420e745c1d10865`。
- manifest SHA256 `8cc89a8478e78fd73db98ba2c6b2f62feadb793aa9d2e49cf0ea9d94fdae7df5`。

新增原始时长适配、严格单位置和 ID 范围、显式 center/next=false 保留、完整语义无操作及恢复；首次位置同步初始化，原生 center→left/right 提交清除旧 center。复用局部草稿与原生运行时，不修改锁文件、后端、引擎或存档格式。

独立重放和构建后最终核验见 [第十三轮证据](../evidence/2026-10-09-round13.md)。运行重放时不得重新导出补丁或修改 manifest。

## 第十五轮有限动画补丁

`0.0.15` 保留前十份补丁原字节，追加 `0011-director-finite-animation.patch`。增量基树 `23c07e4ee8229c7d413493128420e745c1d10865`，SHA256 `5eef4d6325a523a4df649f331502af2c6455bc90eea3a2a100fbcfe49dbf0c0c`，38618 字节，十一补丁完整树 `f1dbce8b346b235e96da095beee935341c77aa40`。

覆盖 SetAnimation、SentenceEditor props、DirectorPanel、directorSession 和四份 locale。已有有限动画的资源/目标/next 复用原生控件与局部写回；已知模型只读，动画为结构边界，旧/动态/高级参数不做静默迁移。五个新消息 ID 随构建提取；非中文翻译待补。没有运行时新补丁或依赖升级。

最终十一补丁独立重放 18/18，真实 index/开发树保持；构建后反向检查 11/11。细分测试与实际 GUI 见 [第十五轮证据](../evidence/2026-10-26-round15.md)。下述第十九轮增量以上述十一补丁完整树为基准。

## 第十九轮作者输入与BOM分析补丁

`0.0.19` 保留Terre0001—0011与runtime七份补丁原字节，追加 `0012-author-input-and-bom-analysis.patch`。增量基树为 `f1dbce8b346b235e96da095beee935341c77aa40`，两个上游HEAD与锁文件保持。

- 文件数：8；补丁大小：11261字节。
- SHA256：`1e72d5297fd7594b97d4463730ab2d165169f26764a395b418c9a68e36f9aa28`。
- 十二补丁完整树：`1881fb345e93da773e7381be80f89201fabfdd16`。

八个文件包括共享 `isImeKeyEvent`、Sidebar/Choose/GameConfig/Assets/FileElement五个作者组件、共享scene-analysis和directorSession。作者组件的7个Enter入口在组合态不提前执行；共享分析仅从parser输入剥离文件首BOM，完整原文与诊断范围仍保留。导演的raw/originalRaw与identity span对齐，修复未登记首命令编辑及精确回退。没有修改锁定parser本体、运行时执行器、存档格式或业务写入协议；本地AI CLI另位于根仓 `integrations/author-tools/`。

原始输入回归21项全部失败后修复至21/21；BOM契约新增回归进一步捕获真实实现问题，修复后导演147/147。两类失败日志均保留。全部本轮代码共579/579，受控runtime→Terre构建通过；独立无alternates clone按最终固定补丁执行正向、幂等、反序与真实index保持检查18/18。实际作者/工具接力和正常双路线播放另见 [第十九轮证据](../evidence/2026-10-27-round19.md)，代码回归不授予真实系统IME或Windows包验收。

```powershell
pwsh -NoLogo -NoProfile -File integrations/patch-tests/Test-RuntimePatchReplay.ps1 -Target WebGAL_Terre -ExpectedPatchCount 12 -EvidencePath docs/evidence/local/round19/terre-independent-replay.json
```

后续增量以上述十二补丁完整树为基准。重放期间停止修改vendor、补丁和manifest；不得通过重写前十一份补丁或重置vendor掩盖差异。

## 第二十轮桌面创作与受控导出补丁

`0.0.20`从十二补丁完整树`1881fb345e93da773e7381be80f89201fabfdd16`追加`0013-desktop-authoring-and-export.patch`。13个文件包括用户目录日志与失败处理、后台就绪IPC/退出钩子、桌面Windows导出快照/封存/ASAR验证、对应后端回归、导出错误/产物位置提示及四种语言消息目录。独立桌面壳与打包工具位于根仓`desktop/`和`scripts/`，不混入vendor补丁。

| 来源 | 本轮值 |
| --- | --- |
| 0013大小 / SHA256 | 36285 bytes / `d78efe8c555db47d22a02820c0c32766187cd3fd1767ef7badbed5dd9dc8ee0a` |
| 十三补丁完整tree | `33b1e52230cf6620a933af39205b4d0bbafaf5dd` |
| 独立逆向恢复base tree | `327095a0c7fb4a76bd90aaf86e8005bbc67129eb` |
| manifest SHA256 | `8d9a4c2916a04a50f3e565afb8308ec0938a02b867fb7f904108a90470a0b6eb` |

本轮独立无alternates clone重放18/18通过，顺序应用/重复幂等/完整树一致/逆序恢复及两个真实index原字节保持均已检查。报告`docs/evidence/local/round20/terre-independent-replay.json`。编辑器16套/152项通过；不把该计数或重放结果当作套件GUI通过。

```powershell
pwsh -NoLogo -NoProfile -File integrations/patch-tests/Test-RuntimePatchReplay.ps1 -Target WebGAL_Terre -ExpectedPatchCount 13 -EvidencePath docs/evidence/local/round20/terre-independent-replay.json
```

最终套件的iframe同源重定向修复及独立单例工具窗口改动位于根仓`desktop/`，各增加6项与4项回归；桌面32/32通过。这些桌面层改动不改变上表0013补丁摘要或十三补丁完整树。实际窗口操作仍按对应候选单独留证。

新增环境参数：`WEBGAL_LOG_ROOT`指向可写日志目录；`WEBGAL_DESKTOP_MODE=1`开启桌面导出与就绪消息；`WEBGAL_MANIFEST_CLI`指定随包封存校验CLI。原非桌面导出路径保持原接口。桌面封存必须明确执行，导出不自动写作者清单，错误返回`DESKTOP_EXPORT_FAILED`和中文处理指引。用户确认后的GUI重导出已完成文件与收据核验；该续验未修改产品代码、补丁或上述树，E盘81文件一致副本的独立EXE启动、普通/快档、收藏与正常重启已另行实测；GUI与文件核验均不重复计入代码测试数。完整范围见[第二十轮证据](../evidence/2026-10-29-round20.md)。

## 第二十一轮导出目录反馈补丁

0.0.21保留前十三份字节，追加`0014-export-directory-open-feedback.patch`，从十三补丁tree`33b1e52230cf6620a933af39205b4d0bbafaf5dd`导出增量。八个文件修复`_open`的Promise传播、启动/模板悬空调用和目录控制器await；桌面导出已成功但目录打开失败时，响应附加`directoryOpenWarning`，成功提示展示该说明，磁盘收据保持不变。

| 项目 | 当前值 |
| --- | --- |
| 补丁大小 / SHA256 | 15921 bytes / `8030b372db0b914f7eb62d5f8f75a1e50a0becf2dbe0dbeb1b148497039438f8` |
| 十四补丁完整tree | `da89331c1120323b19cc254502d62f9804a3fd81` |
| 独立重放 | 18/18；独立/开发树一致、逆向恢复base，双真实index字节保持 |
| 后端 / 类型检查 | 18套162/162（含10新增）；前端tsc通过 |

原始记录位于`docs/evidence/local/round21/terre-patch-export.json`与`terre-independent-replay.json`。默认open完成只表示启动请求被接受，不确认外部Explorer显示结果；测试替身错误不冒充MSIX原生界面验收。根仓桌面交付菜单不混入该vendor补丁。完整分层结果见[第二十一轮证据](../evidence/2026-10-30-round21.md)。

## 第二十二轮进程崩溃与Windows锁恢复补丁（历史）

0.0.22保留前十四份补丁字节，追加0015场景写锁恢复和0016 Windows claim I/O有界重试。场景事务以独立PID＋UUID声明和choosing/ticket顺序仲裁；只回收可证明退出的owner，避免固定名删除竞态。完整未知记录、旧无owner空锁、活PID或可能复用的PID仍保守拒绝，原文读取不被旧锁阻止。

| 补丁 | SHA256 |
| --- | --- |
| `0015-crash-safe-scene-write-locks.patch` | `74b363ab6437b454d324e625fbbcdfc11b338686ab29470adbc5f8082d987b78` |
| `0016-windows-claim-io-retry.patch` | `1f72bae2f724c42acbe393fa8ec219daa99231b6d44888a6893b4bd36525d710` |

0016只对确认已死的独立claim读取/删除，以及自身claim释放的Windows短暂EPERM/EACCES/EBUSY做有界重试；不放宽权限，不删除活跃他人记录。永久写后释放失败仍明确返回`committed:true`，源文件已提交且下一进程可回收旧owner。

真实文件/独立进程故障15组、既有事务/快照/写入校验兼容回归44项通过，源文件fsync＋原子rename与revision拒绝保持。16/16补丁反向检查与独立干净树重放通过，开发树和重放树均为`b7265592850826e800325f3009ecaba160d991d6`，逆序回到base且两个真实index保持；清单SHA256为`BEC9B1F54A44A89FD670DB065DC1AA721B75A73B766241D1742B1138AC474912`。最终0.0.22 Studio包对应关系及原生故障复验已登记，详见[第二十二轮证据](../evidence/ROUND22_NATIVE_RECOVERY.md)。

桌面退出和作品库锁修复位于根仓`desktop/`，不混入Terre补丁。作品库完整JSON通过硬链接独占发布；不支持该能力的文件系统明确拒绝启动，旧未知标记保留。第二十二轮的运行时仍为7份原有补丁，当轮没有改变播放器源码；第二十三轮已追加第8份，见运行时当前登记。
