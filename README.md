# MakeNovel

面向 Windows 的视觉小说创作工具。图形编辑、源码编辑和外部 AI 工具共享作品源码；编辑、预览与最终游玩均使用独立程序窗口。

当前开发版本 **0.0.32**，基于锁定的 WebGAL 与 Terre 改造。作者可以交付单个作品包，也可以导出自带播放器的 Windows 游戏。

## 当前能力

- 图形/源码共享场景草稿与撤销重做，支持对白、有限分支、条件和跨场景编排，保留未知源码和版本冲突保护。
- 同一 Studio 同时打开不同作品，各自拥有编辑器、工作台和预览；保存后可预览当前句，F6 打开独立预览、F7 返回所属编辑器。
- 11 个 GUI/AI 共用演出预设，覆盖背景切换、立绘入场及跳跃、晃动等动作。
- 在作品编辑窗口按 **Ctrl+Shift+F** 可以跨场景查找已保存的台词、命令或注释，点击结果定位到工作台的源码和可编辑节点。[剧本查找](docs/DESKTOP_GUIDE.md#在作品中查找剧本)
- 工作台和作者 CLI 支持先查看引用位置再替换或删除素材。原位替换会保留剧本里的文件名，有直接或可能引用的素材会阻止删除。[素材操作](docs/DESKTOP_GUIDE.md#原位替换或删除一个素材)
- 重开作品可找回未保存的配置输入。遇到磁盘改稿时，可以逐字段对照并选择恢复或丢弃。[恢复配置草稿](docs/DESKTOP_GUIDE.md#重新打开作品后恢复配置草稿)
- 外部 AI 可使用 CLI/API 查询、提案、审阅、校验、提交，以及新建作品/场景、管理素材、更新配置和执行有界路线。当前源码提供 28 个命令、9 份 Schema。
- 在 Studio 选 **创作工具 → 制作当前作品的轻量作品包…**，生成单个 `.mnpkg` 文件。玩家准备一次 MakeNovel Player 即可离线打开多部作品，在书架中续玩。[作品包与播放器](docs/DESKTOP_GUIDE.md#制作轻量作品包)
- 封存后也可以导出完整 Windows 游戏目录和 ZIP。保留全部文件，双击 `WebGAL.exe` 即可游玩，不依赖 Studio 或开发服务。

预览和打包读取已保存版本。CLI 不读取 GUI 未保存稿，也未覆盖全部界面操作。有界路线执行不渲染画面或播放声音。MakeNovel Player 提供免安装目录与 MSI 构建。开发包尚未签名，干净机器验收仍在推进。

《雾线以北》是用当前工具制作并导出的七章双结局作品。四种固定选项组合做过路线检查，独立 Windows 播放器实际走完两个结局并从第三章普通存档恢复。想试玩或继续编辑，可在交接页找到独立游戏和作者工程各自的入口。[作品记录](docs/evidence/ROUND35_MISTLINE.md) · [本地产物与交接](docs/HANDOFF.md)

## 游戏内 AI

《渡口的最后一盏灯》样片已接入自由表达分支。作者可在图形编辑器展开选择语句，填写场景事实和选项意图。玩家可直接使用固定选项，或配置模型后提交文字。审核和匹配分两次调用，引擎仅执行当前可用的作者预写路线。[操作与作者配置](docs/RUNTIME_AI_BRANCH.md)

局部场景短对话和受控演出组合仍在规划中。[游戏内 AI 设计](docs/RUNTIME_AI_DESIGN.md)

## 使用与开发

创作目录包入口为 `MakeNovel.exe`，需要保留完整目录；当前本地产物位置见[交接](docs/HANDOFF.md)。操作方法见[桌面指南](docs/DESKTOP_GUIDE.md)。

源码开发使用 PowerShell 7、Node.js 22、Corepack 和锁定依赖。安装、补丁、runtime → editor → Studio 构建及测试入口集中在[测试与构建指南](docs/TESTING.md)，不直接重置已应用补丁的 vendor 工作树。

外部 AI 从离线命令发现开始，再连接明确选定的 Studio 服务：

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
| 开发选题与协作 | [项目安排](docs/PROJECT_REVIEW_AND_ROADMAP.md)、[Agent 入口](AGENTS.md) |
| 当前作品、程序包与恢复现场 | [交接](docs/HANDOFF.md) |
| 创作和预设操作 | [作者流程](docs/AUTHOR_WORKFLOW.md)、[演出预设](docs/PERFORMANCE_PRESETS.md) |
| 数据与问题边界 | [存档说明](docs/SAVE_COMPATIBILITY.md)、[已知问题](docs/KNOWN_ISSUES.md) |
| 完整需求与历史依据 | [需求追踪](docs/REQUIREMENTS_TRACEABILITY.md)、[证据索引](docs/evidence/README.md) |

## 开源与素材

自有代码采用 [MPL-2.0](LICENSE)。WebGAL、Terre、依赖和素材保留各自许可，见[第三方说明](THIRD_PARTY_NOTICES.md)。上游示例用于开发验证，不自动成为正式作品素材。

用户原始规划文件仅保存在被忽略的 `docs/private/`，不提交或上传。源码公开不等于所有本地开发稿已经发布，也不等于素材取得再发行许可。
