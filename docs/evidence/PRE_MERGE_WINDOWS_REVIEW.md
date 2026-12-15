# 主线合并前 Windows 复核

2026-12-11，复核从本地 `4f1c44f` 延续的修复及已整合的功能分支。源码、临时作品、玩家资料库与 Windows 构建产物分别核对。运行时、编辑器和 Studio 依次构建成功，打包审计核对 36,582 个文件。[运行时构建](local/review-before-merge-20261211/baseline-build.log) · [编辑器构建](local/review-before-merge-20261211/editor-build.log) · [Studio 构建](local/review-before-merge-20261211/desktop-build.log)

## 自动回归

63 个自动入口通过。Node 1,764 项、Jest 241 项、Vitest 34 项，另有 Studio 和玩家 Electron 的隔离存储用例各 20 项，共 2,079 项。首轮启动和资源生命周期测试的替身缺少退出保存引入的接口，补齐后定向重跑 20 项和 38 项。去重统计使用这两组复验，其他入口沿用首轮结果。[首轮日志](local/review-before-merge-20261211/suite/summary.json) · [复验记录](local/review-before-merge-20261211/suite-retry/summary.json)

5 个补丁审计入口通过。夹具 11 项，WebGAL 22 份补丁与 Terre 43 份补丁的独立重放各 18 项。两条补丁链均核对了重放树、逆序回到上游和 Git 索引保持。[审计汇总](local/review-before-merge-20261211/audit/summary.json)

## 原生窗口

新版 Studio 的作品恢复、搜索、分支导航、路线用例、对白替换、配音、素材署名、立绘对齐和图形自由表达共 9 个原生窗口流程通过。首轮从 Studio 导出共享引擎作品时，Windows 拒绝复制 `d3dcompiler_47.dll`，返回 `EPERM`。本机当时有 `360tray` 与 `ZhuDongFangYu` 进程，拒绝的具体系统规则尚未确认。[原生首轮日志](local/review-before-merge-20261211/native-studio.log) · [首轮导出回执](../../.scratch/review-before-merge-20261211/release-studio/export/fixture/result.json)

从同一目录包的随包 Node 直接运行已编译的导出服务，用同一封存作品和同一 Windows 播放器模板完成导出。包内 87 项归档文件和 ASAR 摘要通过核对。随后启动该 EXE 验证播放、改键、收藏与重开。新版与上次界面导出成功的 Studio 包内，该 DLL 的 SHA-256 一致。[导出回执](local/review-before-merge-20261211/direct-export-final.json) · [独立播放器记录](local/review-before-merge-20261211/direct-player.json)

用原包和另一个隔离资料库重试 Studio 界面导出，仍在复制同一 DLL 时失败。新版 Studio 的 36,582 个文件通过独立终检。合并前仍需在本机重新验证 Studio 界面导出。[界面复验回执](local/review-before-merge-20261211/native-export-retry.json) · [Studio 文件终检](local/review-before-merge-20261211/studio-verify.log)
