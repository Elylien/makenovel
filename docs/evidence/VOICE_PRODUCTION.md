# Studio 配音交接与玩家补测

2026-12-03，Windows，独立工作树 `codex/voice-production`。配音功能使用本分支的桌面源码，Terre、编辑器和原生剧本解析器使用第 38 轮 Studio 目录包的构建产物。玩家实测将含补丁 0015、0016 的运行时重新构建，装入独立播放器测试副本。两次桌面流程分别创建作者库或玩家配置。

## 局部自动测试

| 测试入口 | 通过 | 覆盖 |
| --- | ---: | --- |
| `npm.cmd run test:voice-production` | 15 | 原生对白、角色继承、节点身份、改稿、CSV、返录分类、路径冲突、试听和交付期间换件 |
| `node --test desktop/main-window.test.cjs` | 12 | 已有 Studio 窗口回归 |
| `npm.cmd run test:favorites` | 56 | 收藏数据与批量管理 |
| `npm.cmd run test:favorites-ui` | 34 | 收藏界面 |
| `npm.cmd run test:player-hotkey` | 11 | 玩家键位 |
| `npm.cmd run test:save-import` | 35 | 存档导入回归 |

以上 163 项均通过，无失败或跳过，复跑按唯一用例计数。后四组在含此前玩家改动的主工作树补跑。配音测试默认使用工程自己的解析器，独立工作树亦可用环境变量 `MAKENOVEL_VOICE_TEST_NATIVE` 指向同基线 Studio 的 `resources/author-tools/native.mjs`。[配音日志](local/voice-production/voice.log) · [窗口日志](local/voice-production/windows.log) · [玩家四组结果](local/voice-production/player-suites.json)

## 桌面操作

- **Studio** 从作品的“创作工具”菜单打开配音交接，读取并搜索三句对白、导出任务。返录后将“我等你”改为“我陪你”，核对页同时显示新旧台词，另标出漏录和未知文件。实际音频控件能解码并推进 WAV 播放。在核对后替换文件，首次导出被拦住；重新核对后，交付目录只有合格句的 `game/vocal/harbor.wav` 和对应清单。比对了音频字节、节点 ID 和原始剧本。系统目录选择器使用测试路径，未做人工听感评估。[运行记录](local/voice-production/studio.json) · [核对界面](local/voice-production/studio-review.png)
- **独立 WebGAL.exe** 在设置中录入冲突键、改用 X 推进，确认原空格失效，实际推进两句。在历史中收藏两个条目，批量全选，返回选择后再次确认移除。关闭进程，使用同一玩家目录重开，再次验证 X 键和空收藏列表。[运行记录](local/voice-production/player.json) · [键位](local/voice-production/player-keyboard.png) · [批量确认](local/voice-production/player-batch-confirm.png) · [重开](local/voice-production/player-reopened.png)

复跑 Studio 流程使用 `node integrations/voice-production-tests/studio.cjs <electron.exe> <Studio目录> <playwright-core目录> [端口]`。默认后端端口为 3218，夹具和截图各自保存在 `.scratch/voice-studio/run-*/`。此批覆盖源码功能和两个桌面流程，全量回归与新版 Studio 安装分发验收留待集成。
