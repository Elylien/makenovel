# 配音版作品局部验证

2026-12-03，Windows，分支 `codex/voiced-edition`。从 `53f95da` 的配音交接继续实现 A-08、I-07、AT-25 中的按句回填。本次只运行相关自动测试和一次完整的桌面操作流程。

## 自动测试

| 测试文件 | 通过 | 核对内容 |
| --- | ---: | --- |
| `desktop/voice-binding.test.mjs` | 5 | 原生解析；显式、继承及多行对白；注释、未知参数、身份与其他台词保留 |
| `desktop/voiced-edition.test.mjs` | 6 | 两场景部分回填、多个新副本与独立玩家标识、同路径不同返录、缺失或更换文件及复制中原稿变化 |
| `desktop/import-game.test.cjs` | 5 | 共用作品复制逻辑的导入回归 |
| `desktop/voice-script.test.mjs`、`desktop/voice-delivery.test.mjs` | 15 | 原有发单、核对、试听和导出 |
| `desktop/main-window.test.cjs` | 12 | Studio 窗口管理 |

首次局部批次 42 项通过。共用配音路径新增一例后复跑受影响的两个文件，14 项通过。按六个文件的最终用例去重，共 43 项，无失败、取消或跳过。[首次批次](local/voiced-edition/initial.json) · [最终子集](local/voiced-edition/final.json)

新功能用例入口为 `npm.cmd run test:voiced-edition`。本机独立工作树用 `MAKENOVEL_VOICE_TEST_NATIVE` 指向同基线 Studio 的 `resources/author-tools/native.mjs`。

## Studio 与 F6

测试从本工作树启动 Electron 桌面源码，使用第 38 轮目录包的 Terre、编辑器和游戏引擎。系统目录选择器使用夹具路径，作品库和玩家配置均位于独立临时目录。

1. 生成三句台词的任务，模拟改稿、缺录和换件。补上一份录音后，两句符合绑定条件。
2. 在按场景排列的选择窗口清空、全选、返回，确认作品库没有新增副本。再次打开，勾选其中一句并生成。
3. 从作品库读回副本，对照源剧本、未选台词和音频字节。选中行绑定到新文件，副本有独立 `Game_key`。
4. 在 Studio 点击 **打开配音版作品**，使用 **游玩 → 在独立窗口游玩当前作品**（F6）进入游戏。从标题开始，首句的原生 `currentVocal` 加载副本中的核准 WAV，时长 1 秒，观测到播放进度。此步骤核对台词与音频路径、解码和播放，不涉及人工听感。

[最终桌面记录](local/voiced-edition/studio.json) · [选句界面](local/voiced-edition/edition-plan.png) · [F6 播放](local/voiced-edition/edition-playback.png)

可通过 `node integrations/voice-production-tests/studio.cjs <electron.exe> <Studio目录> <playwright-core目录> [端口]` 复跑。全量回归、独立玩家发行包和干净机器验收留待集成。
