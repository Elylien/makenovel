# 工作树合并后九项修复的验证

本次复核基于 `main` 的 `bbf6030`。Windows 上使用锁定的 WebGAL、Terre 和 Studio Electron 复现；测试作品、还原点和玩家配置单独创建。

## 全量测试与 Windows 包

- 全部 63 个自动测试入口通过，各执行一次。Node 1,709 项、Jest 211 项、Vitest 34 项，共 **1,954 项**。另外两个入口分别在 Studio Electron 45.1.0 和玩家 Electron 29.3.3 中运行，各通过 20 项原生存储测试。[逐入口结果](local/review-nine-20261204/suite/summary.json) · [测试文件覆盖](local/review-nine-20261204/coverage.json)
- 五个补丁审计入口通过。Terre 的 32 份补丁和 WebGAL 的 17 份补丁分别在独立克隆中应用和逆序移除，两条链各通过 18 项检查。[审计汇总](local/review-nine-20261204/audit/summary.json)
- 已重建运行时、编辑器和 Studio。最终目录包为 `MakeNovel Studio 修订版 20261204-235752-20e847`，独立校验通过，包含 36,423 个文件。[运行时](local/review-nine-20261204/runtime-build.log) · [编辑器](local/review-nine-20261204/editor-build.log) · [目录包校验](local/review-nine-20261204/studio-verified.json)
- 用同一份自带引擎的测试作品，从 Studio 界面和命令行分别导出 Windows 游戏。逐一打开两个 `app.asar`，均含公开署名且没有内部授权登记和校准目录。从 Studio 产物启动的独立玩家完成推进、改键、收藏和重启检查。[Studio 归档](local/review-nine-20261204/studio-custom-archive.json) · [命令行归档](local/review-nine-20261204/cli-custom-archive.json) · [玩家操作](local/review-nine-20261204/native-player.json)
- 使用最终包的立绘模块生成两份副本，再由 Studio 同版本 Chromium 读入 sRGB 画布。原图和两张副本的测量值均为 RGBA `[193, 68, 101, 255]`。[颜色实测](local/review-nine-20261204/studio-color.json)
- 最终 Studio 的十项窗口流程全部通过，涉及作品恢复、全文搜索、分支导航、路线用例、对白替换、配音与 F6、素材署名、立绘对齐、图形自由表达与 F6，以及共享引擎作品导出。测试在本机 Windows 完成，自由表达使用本地模拟模型。[窗口逐项记录](local/review-nine-20261204/native-studio.json)

## 对应的回归用例

| 场景 | 本次回归核对的行为 |
| --- | --- |
| 标题图片被标为可删除 | 标准和带前缀的 `image-set()` 都能定位到模板声明行。仍在使用的背景图无法提交删除；注释和 MIME 类型不会被当作图片。[Terre 用例结果](local/review-nine-20261204/suite/backend.json) |
| 自带引擎的作品夹带作者资料 | 内部授权登记、登记的写入临时文件和立绘校准目录排除在玩家资源之外，公开署名及自定义引擎文件按原样保留。独立校验器会拒绝夹带内部文件的归档。[导出测试](local/review-nine-20261204/suite/06-test-export-integrity.log) |
| 恢复时归档附件变成目录 | 锁定的 Studio Electron 在导入、还原点、恢复副本及配音副本中逐一核对第三方 `.asar` 附件的文件类型和 SHA-256。旧还原点如果已将附件展开，预检会提示对应的路径。[原生回归](local/review-nine-20261204/suite/01-test-project-files-native.log) · [旧还原点](local/review-nine-20261204/suite/03-test-desktop.log) |
| 对白替换预览为空但仍能提交 | 单独的 `{`、`}` 及 `{2}` 都按字面高亮；预览绘制失败会清除本次选择和提交凭据。[工作台回归](local/review-nine-20261204/suite/03-test-desktop.log) |
| 路线用例漏掉局部变量 | 真实剧本在同一选择处停下，票价从 1 改为 99 即显示局部变量差异。旧用例可继续复跑，作者采用新结果后才补记局部变量。[路线执行](local/review-nine-20261204/suite/07-test-story-runner.log) · [旧记录升级](local/review-nine-20261204/suite/03-test-desktop.log) |
| 旧作品无法生成配音版 | 缺少 `Game_key` 的原作能生成有独立玩家标识的配音副本，原作配置字节保持一致。[配音副本回归](local/review-nine-20261204/suite/04-test-voiced-edition.log) |
| 新录音覆盖共用音效 | 对白和 `playEffect` 指向同一音频时，按原路径交付会列出冲突；生成配音版会给对白分配独立文件，原音效继续引用原文件。[返录核对](local/review-nine-20261204/suite/05-test-voice-production.log) · [配音副本](local/review-nine-20261204/suite/04-test-voiced-edition.log) |
| Ctrl+C 触发玩家操作 | 左右 Ctrl 分别改绑推进或全屏后，组合键不会触发游戏操作。单独松开 Ctrl 触发一次，长按和窗口失焦有独立断言。[玩家键位回归](local/review-nine-20261204/suite/02-test-player-hotkey.log) |
| 立绘对齐后颜色改变 | Chromium 生成的 Display-P3 PNG 经原尺寸、同锚点对齐后，两个副本保留完整 ICC 配置和原像素值。[立绘回归](local/review-nine-20261204/suite/03-test-desktop.log) |
