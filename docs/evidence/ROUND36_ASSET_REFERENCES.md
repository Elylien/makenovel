# 跨场景素材引用检查

2026-12-03，MakeNovel 0.0.31。作者可以在作品工作台的「素材引用」页搜索文件名、按状态筛选并展开源码。CLI 命令 `asset-references` 与工作台使用同一个只读服务。[桌面操作](../DESKTOP_GUIDE.md#查找哪些场景用到了素材) · [作者 CLI](../AI_AUTHORING.md#跨场景查找素材引用)

## Windows 实机验收

使用 `.local/desktop-packages/MakeNovel Studio 20261203-133218-37c41a/MakeNovel.exe`，从作品库打开《夜班电台》测试工程，在编辑窗口按 Ctrl+Shift+K。验收仅使用隔离资料库与 profile，服务端口为 3096。[启动记录](local/round36/studio.json)

| 在程序中做的操作 | 观察结果 |
| --- | --- |
| 检查整个样片，在工作台搜索 `night.svg` | 两个场景共 5 处引用。搜索显示 `start.txt` 第 2 行和 `chapters/return.txt` 第 3 行。包内 CLI 返回相同的位置、原句与场景修订。[工作台报告](local/round36/studio-report.txt) · [实际搜索](local/round36/studio-background-search.txt) · [CLI 报告](local/round36/fixture-report.json) |
| 点击缺失的 `game/vocal/来信.ogg` | 实际窗口展开并高亮 `chapters/return.txt` 第 4 行「主持人：这是午夜来信。」及其前后文。第 5 行 `{weather}.svg` 单列为动态路径。编辑目标仍为原来的 `start.txt`。[原生定位](local/round36/studio-location.txt) |
| 在该测试副本中另行插入一行，再点击旧报告中的背景位置 | 窗口提示资料库或场景已变化，并清空旧结果。重新检查后背景移至第 4 行、缺失配音移至第 5 行、动态路径移至第 6 行。随后恢复该测试文件的原始字节。[过期反馈](local/round36/studio-outdated.txt) · [刷新结果](local/round36/studio-refreshed.txt) |
| 用随包 Node 和 CLI 检查《雾线以北》完整版副本 | 3 个已保存的剧本文件（七章剧情、双结局）共 83 处可识别引用，均有对应本地文件。逐条用场景原始字节核对修订与行号。正常查询与窗口操作后，样片 8 个文件、《雾线以北》副本 27 个文件的内容和清单均与运行前一致。[两部作品核对](local/round36/native-cli-audit.json) · [完整作品报告](local/round36/mistline-report.json) |

## 构建与回归

- 受控 runtime → editor → Studio 构建完成。编辑器收据对应 423 个来源文件和 267 个产物，Studio 目录包的文件清单共 36,337 项，随包 Electron 45.1.0、Node 22.17.0。正常退出后复核目录包与测试副本。[编辑器构建](local/round36/editor-build.log) · [Studio 构建](local/round36/desktop-build.log) · [目录包核验](local/round36/desktop-verify.log) · [终态](local/round36/final-state.json)
- 作者工具 104 项、桌面 151 项、Terre 素材与配置 HTTP API 21 项通过，共 276 项。HTTP 用例覆盖多行与 BOM、没有登记节点身份的对白、空场景目录、小写扩展名、已有及缺失素材等情况。首次 HTTP 批次的 Jest 输出通过，但日志封装未留存命令退出码，修复封装后单独复跑，该组只计一次。[CLI](local/round36/cli-regression/summary.json) · [桌面](local/round36/desktop-regression/summary.json) · [HTTP 最终回归](local/round36/terre-api-confirm/summary.json)
- 第 26 份 Terre 补丁归集后端源码和测试。26/26 的树状态检查通过，独立副本重放 18 项通过，根仓工作台和 CLI 随 Studio 包分发。[补丁](../../patches/terre/0026-scene-asset-references.patch) · [重放记录](local/round36/terre-independent-replay.json)

## 范围

覆盖已保存的原生场景语句，包括背景、立绘和差分、头像、音乐、配音和音效、视频、鉴赏解锁以及跨场景目标。静态文件查询核对存在性，外部 URL 不联网，动态和无法静态确定的路径留给作者检查。提案中的 `playEffect` 现与原生播放器一致，按 `game/vocal/` 校验。

标题配置、模板、自定义逻辑与动画注册表仍需另查。项目级替换、删除与批量回填留在路线图。本轮验收范围为作者工作流，本机新目录包未执行干净 Windows 安装或玩家全流程回归。
