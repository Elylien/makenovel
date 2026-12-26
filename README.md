# MakeNovel

面向 Windows 的视觉小说创作工具。图形编辑、源码编辑和外部 AI 工具共享作品源码。编辑、预览和游玩都有独立窗口。

当前开发版本 **0.0.35**，基于锁定的 WebGAL 与 Terre 改造。支持轻量作品包、独立 Windows 游戏和静态网页。

## 当前能力

- 默认新建空白作品。首次引导可关闭，练习工程独立保存。按 **F1** 查阅当前工具的离线帮助，在「窗口 → 外观」选择浅色、深色或跟随系统。
- 图形编辑器可按名称或命令[查找和插入语句](docs/DESKTOP_GUIDE.md#写对白)，直接导入素材，创建对白、分支、短对话和场景跳转。图形与源码共享草稿、撤销和重做。
- 在[模板编辑器](docs/DESKTOP_GUIDE.md#编辑模板样式和字体)调整样式、图片和字体，应用前检查逐个作品的变化。可从[历史备份](docs/DESKTOP_GUIDE.md#给作品应用或恢复模板)恢复指定版本。[动画和 JSON](docs/DESKTOP_GUIDE.md#编辑动画与-json-文件)支持格式检查、版本比较和草稿恢复。
- 在[流程图编辑器](docs/DESKTOP_GUIDE.md#编辑流程图)关联场景、安排支线并检查玩家可返回的节点。未保存时切换文件会保留修改。
- 为[鉴赏模式](docs/DESKTOP_GUIDE.md#设置与浏览鉴赏内容)添加画面、音乐与影片。玩家可搜索已解锁的内容、回看和收藏台词。通过标题页继续游戏时会等待刚才的进度保存完成。
- 同一 Studio 同时打开不同作品，各自拥有编辑器、工作台和预览。保存后可预览当前句，F6 打开独立预览、F7 返回所属编辑器。
- 作品检查可保存并复跑路线用例，按顺序核对场景、对白、说话人和变量，定位改稿后的首处偏差。可带前文预览指定句，从那里继续试玩。[路线检查点](docs/ROUTE_CHECKPOINTS.md)
- [舞台](docs/DESKTOP_GUIDE.md#在时间轴上编排动作)可拖放立绘、校准表情、编辑移动终点和衔接，在局部时间轴重播动作或整段。按 F6 核对实际演出。
- 11 个 GUI/AI 共用演出预设，覆盖背景切换、立绘入场及跳跃、晃动等动作。
- 在作品编辑窗口按 **Ctrl+Shift+F** 可以跨场景查找已保存的台词、命令或注释，点击结果定位到工作台的源码和可编辑节点。[剧本查找](docs/DESKTOP_GUIDE.md#在作品中查找剧本)
- **创作工具 → 素材管理** 与作者 CLI 支持替换、删除、批量改名和移动目录。提交前查看引用差异，提交后可撤销移动。[素材操作](docs/DESKTOP_GUIDE.md#批量改名和移动目录)
- 场景的「版本与恢复」可对照草稿与磁盘版本，先留副本再替换。配置项可以[按字段恢复](docs/DESKTOP_GUIDE.md#重新打开作品后恢复配置草稿)。
- 外部 AI 可使用 CLI/API 查询、提案、审阅、校验、提交，以及新建作品/场景、管理素材、更新配置和执行有界路线。当前源码提供 28 个命令、9 份 Schema。
- 在 Studio 选 **创作工具 → 制作当前作品的轻量作品包…**，生成单个 `.mnpkg` 文件。玩家准备一次 MakeNovel Player 即可离线打开多部作品，在书架中续玩。[作品包与播放器](docs/DESKTOP_GUIDE.md#制作轻量作品包)
- [发布作品](docs/DESKTOP_GUIDE.md#发布作品)可核对交付文件、路线结果、离线选项和公开署名。未登记素材可按组查看和登记，换版后需复核。Windows 目录和 ZIP 可随包附带勾选的公开署名。轻量包和 Windows 成品可附离线核对页，读者能检查文件及解压目录。网页目录可在隔离窗口本机试玩，关窗清除试玩进度。
- 两种播放器退出时核对写入结果。失败时可返回、重试或放弃本次保存。可以导出完整备份或[仅导出当前版本](docs/SAVE_COMPATIBILITY.md#选择备份范围)。恢复备份前会保留当前版本的[本机副本](docs/DESKTOP_GUIDE.md#从玩家备份恢复相同版本)。

预览和打包读取已保存版本。CLI 不读取 GUI 未保存稿，也未覆盖全部界面操作。有界路线执行不渲染画面或播放声音。

[免安装套件](docs/TESTING.md#校验并生成免安装交付包)完整解压后，运行 `Studio/MakeNovel.exe` 创作。发布轻量包后点 **打开作品包** 就能试玩，无需设置文件关联。单独游玩可运行 `Player/MakeNovel Player.exe`。两个程序各有独立 ZIP，Player 另有当前用户安装程序。开发包尚未签名。

[本机程序与交接](docs/HANDOFF.md) · [当前版本验证](docs/evidence/TEMPLATES_0035.md) · [独立作品创作与试玩记录](docs/evidence/ROUND35_MISTLINE.md)

## 游戏内 AI

在图形编辑器配置自由表达分支，或[创建短对话](docs/DESKTOP_GUIDE.md#创建短对话)。作者预写选项、回复、演出和出口。玩家可直接选择固定路线，或在支持联网的窗口主动连接模型。匹配结果由玩家确认，确认时不再调用模型。MakeNovel Player 始终离线。

[操作与作者配置](docs/RUNTIME_AI_BRANCH.md) · [本地模型实测](docs/evidence/RUNTIME_AI_0035.md) · [独立样片](integrations/runtime-ai-demo/README.md)

## 使用与开发

创作目录包入口为 `MakeNovel.exe`，需要保留完整目录。当前本地产物位置见[交接](docs/HANDOFF.md)。操作方法见[桌面指南](docs/DESKTOP_GUIDE.md)。

源码开发使用 PowerShell 7、Node.js 22、Corepack 和锁定依赖。安装、补丁、runtime → editor → Studio 构建及测试入口集中在[测试与构建指南](docs/TESTING.md)，不直接重置已应用补丁的 vendor 工作树。

先用 `discover` 离线查阅外部 AI 工具，再将下方示例地址换成目标 Studio 的实际地址。

```powershell
node integrations/author-tools/cli.mjs discover
node integrations/author-tools/cli.mjs doctor --origin http://127.0.0.1:3011
```

完整契约、包内 Node 用法与失败处理见[AI 作者说明](docs/AI_AUTHORING.md)。

## 仓库结构

| 要找的内容 | 维护位置与用途 |
| --- | --- |
| Studio 窗口、菜单、工作台 | [desktop/](desktop/) 管理本机服务、作品窗口和编辑器与预览之间的切换。图形编辑器位于 Terre。 |
| 图形编辑、作品读写 | [vendor/WebGAL_Terre/](vendor/WebGAL_Terre/) 中的 `packages/origine2` 是编辑器前端，`packages/terre2` 是作品服务。仓库中可重放的修改登记在 [Terre 补丁清单](patches/terre/manifest.json)。 |
| 剧情执行、舞台、玩家数据与游戏内 AI | [vendor/WebGAL/](vendor/WebGAL/) 的 `packages/webgal` 实现游戏运行时。[WebGAL 补丁清单](patches/webgal/manifest.json)记录本项目的改动，[上游锁定文件](upstream.lock.json)记录两套子模块的基线。 |
| 外部 AI 创作、路线检查 | [author-tools](integrations/author-tools/) 提供 CLI/API，[story-runner](integrations/story-runner/) 执行支持的剧情控制流。 |
| 轻量作品包与 MakeNovel Player | [game-manifest](integrations/game-manifest/) 封存、读写和核验 `.mnpkg`。[player/](player/) 实现书架与游玩窗口。[原生回归](integrations/game-pack-tests/)覆盖打包与续玩。 |
| 独立 Windows 游戏 | [windows-export](integrations/windows-export/) 组装和核验游戏，[player-shell](integrations/player-shell/) 提供独立游戏入口。目录与 ZIP 交付操作在 [desktop/](desktop/)。 |
| 构建、测试与样片 | [scripts/](scripts/) 管理补丁、构建及模板同步。[integrations/](integrations/) 中的 `*-tests`、`*-demo` 分别组织专项回归与样片，[experiments/source-roundtrip/](experiments/source-roundtrip/) 保留源码往返实验。按 [package.json](package.json) 和[测试指南](docs/TESTING.md)选择入口。 |

`.local/` 保存本机作品、程序包等资料，`.scratch/` 用于隔离验证。公开的历史结论从[证据索引](docs/evidence/README.md)查找，本机产物的位置从[交接](docs/HANDOFF.md)查找。

## 文档导航

| 需要了解 | 入口 |
| --- | --- |
| 已完成、未验证、未实现 | [当前状态](docs/PROJECT_STATUS.md) |
| 待实现与开发顺序 | [路线图与待办](docs/PROJECT_REVIEW_AND_ROADMAP.md#近期工作)、[开发与重构方案](docs/DEVELOPMENT_PLAN.md)、[新增验收场景](docs/REQUIREMENTS_TRACEABILITY.md#新增验收场景) |
| 外观与入门 | [界面规范](docs/DESIGN_SYSTEM.md)、[首次教程与菜单帮助](docs/ONBOARDING_AND_HELP.md) |
| 开发协作 | [Agent 入口](AGENTS.md)、[测试与证据](docs/TESTING.md) |
| 当前作品、程序包与恢复现场 | [交接](docs/HANDOFF.md) |
| 创作和预设操作 | [作者流程](docs/AUTHOR_WORKFLOW.md)、[演出预设](docs/PERFORMANCE_PRESETS.md) |
| 数据与问题边界 | [存档说明](docs/SAVE_COMPATIBILITY.md)、[已知问题](docs/KNOWN_ISSUES.md) |
| 完整需求与历史依据 | [需求追踪](docs/REQUIREMENTS_TRACEABILITY.md)、[证据索引](docs/evidence/README.md) |

## 开源与素材

自有代码采用 [MPL-2.0](LICENSE)。WebGAL、Terre、依赖和素材保留各自许可，见[第三方说明](THIRD_PARTY_NOTICES.md)。上游示例用于开发验证，不自动成为正式作品素材。

用户原始规划文件仅保存在被忽略的 `docs/private/`，不提交或上传。源码公开不等于所有本地开发稿已经发布，也不等于素材取得再发行许可。
