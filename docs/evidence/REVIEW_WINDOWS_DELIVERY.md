# Windows 交付与素材路径复核

2026-12-15，在 Windows 上使用隔离的作者作品、导出目录和玩家资料库。

## Studio 界面导出对照

用[上次复核](PRE_MERGE_WINDOWS_REVIEW.md)的同一份 12 月 11 日目录包再次从界面导出《潮汐》副本，Windows 拒绝复制 `d3dcompiler_47.dll`，返回 `EPERM`。用户退出 360 后，无需更换程序或模板，共享引擎和自带引擎两种样片分别通过 87 和 88 项归档文件校验。共享引擎样片的 EXE 可启动、改键、收藏和重开。自带引擎包保留公开署名，未包含内部登记和立绘方案。具体拦截规则未确认，也未验证签名发行包。

[拒绝回执](local/review-20261215/export-before-exit.json) · [共享引擎](local/review-20261215/export-after-exit.json) · [独立玩家](local/review-20261215/player-after-exit.json) · [自带引擎](local/review-20261215/custom-after-exit.json) · [自带引擎归档检查](local/review-20261215/custom-archive-after-exit.json)

## 本轮修复

- 署名和立绘对齐使用素材目录的文件名规则。磁盘上的 `%20` 和空格可分别登记，含百分号的立绘可以生成对齐副本。恢复名和交付名截短时保留完整字符。
- 图形选图和转场预设把文件名中的井号写成 `%23`。提案按解码一次后的磁盘文件名校验和提交，保留原语句。用 `scene#night;100%.png` 在浏览器验证选图、保存、重开和应用转场，预览尺寸为 13×3。把已保存语句放进独立运行时测试作品，用同名纯色图核验，游戏请求返回 200，画面采样 RGBA 为 218、31、58、255。[编辑器记录](local/review-20261215/preset-after.json) · [播放记录](local/review-20261215/player-result.json)
- 导出和独立核验会记录名为 `__proto__` 的文件。复制被拒时展示文件名、错误码和排查建议，失败目录没有成功收据。交付目录和 ZIP 不再复制含作者本机绝对路径的原始收据。原目录仍核对所有文件，交付副本逐个校验游戏文件。

[修复前桌面回归](local/review-20261215/desktop-before.log) · [导出复现](local/review-20261215/export-before.log) · [提案复现](local/review-20261215/proposal-before.log) · [选图复现](local/review-20261215/author-input-before.log) · [预设复现](local/review-20261215/performance-presets-before.log)

## 全量回归与程序包

63 个自动入口一次通过，共 2,090 项。Node 1,773 项，Jest 243 项，Vitest 34 项，Studio 和玩家各 20 项隔离 Electron 存储测试。测试前后受测源码摘要一致。修复前复现、定向测试、补丁审计与程序窗口操作均未重复计入。[命令与结果](local/review-20261215/suite/summary.json)

重新构建运行时、编辑器和 Studio。程序包 `MakeNovel Studio 20261215-134918-d08f3c` 构建时核对 36,582 个文件。用随包 Node、作者工具和后端操作隔离作品 `制作100%`，插入 `夜%23景%2520%3B终.png`，提交后读回 `夜#景%20;终.png`。删除预览命中 `start.txt` 第 7 行的直接引用，禁止提交删除。[运行时](local/review-20261215/baseline-build.log) · [编辑器](local/review-20261215/editor-build-final.log) · [Studio](local/review-20261215/desktop-build.log) · [随包提案](local/review-20261215/packaged-proposal.json)

5 个补丁审计入口通过。夹具 11 项，WebGAL 22 份、Terre 45 份补丁均通过反向核对和各 18 项独立重放检查。重放树与开发树相同，逆序还原至上游版本，实际索引前后字节一致。[补丁审计](local/review-20261215/audit/summary.json)

## Windows 窗口验证

新版 Studio 的作品恢复、剧本搜索、分支导航、路线用例、对白替换、配音、署名、立绘对齐、图形自由表达和界面导出共 10 个流程通过。用 `街景100%.png` 进行署名登记、重开和替换复核。用 `poseA100%.png` 保存校准方案、重开、生成对齐图，并在 F6 窗口核对差分站位。两种引擎均通过 Studio 导出，核对了自带引擎归档中的署名与内部资料边界。共享引擎导出的独立 EXE 已完成播放、改键、收藏与重启。[Studio 流程](local/review-20261215/native-studio.json) · [署名记录](local/review-20261215/credits-window.json) · [立绘结果](local/review-20261215/figure-window.json) · [共享引擎](local/review-20261215/export-window.json) · [独立玩家](local/review-20261215/player-window.json) · [自带引擎](local/review-20261215/studio-custom-export.json) · [归档检查](local/review-20261215/studio-custom-archive.json)

从 Studio 菜单生成游戏 ZIP，自动化提供目标目录并确认对话框。核对 80 个游戏文件和 1 份启动说明。原始收据保留，交付目录和压缩包中均无收据。用 PowerShell 解压，打开解压后的 EXE，验证对白推进、收藏移除、改键和重启。Studio 包独立终检通过。[交付结果](local/review-20261215/zip.json) · [解压后运行](local/review-20261215/unpacked-player.json) · [程序包终检](local/review-20261215/studio-verify.log)

另用新版随包导出服务和播放器模板生成 3 份隔离样片。第一份在 A 快存，推进到 B 后退出。同一 EXE 重开和同一封存版本重新导出后均能续玩 B。快速读档回到 A 后关闭原生窗口，重开继续读到 A。推进至 C 后约 898 毫秒退出，重开继续读到 C。改稿重新封存后，新版停在标题页，旧版仍读到 C。[续玩记录](local/review-20261215/native-resume.json)
