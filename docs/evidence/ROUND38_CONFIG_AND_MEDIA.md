# 配置草稿恢复与素材变更联合验收

2026-12-03，MakeNovel 0.0.31。本次在主工作树实现配置草稿跨重启恢复，并验证上一轮的素材替换与删除。两个功能使用同一份 Studio 构建。另一工作树 `codex/visual-ai-branch` 的改动独立于本次验收。

## 构建来源

运行时基线生成 25 个引擎文件。受控编辑器构建记录 426 个输入和 273 个产物。Terre 的 28 份补丁与 WebGAL 的 14 份补丁均通过源码树与反向检查。第 28 份补丁复用上游锁中已有的 sax 1.4.4 条目，使本机构建和导出共用原有依赖校验。[运行时](local/round38/baseline.log) · [编辑器](local/round38/editor.log) · [补丁范围](local/round38/patch.json) · [Studio](local/round38/studio.log)

Windows 包 `.local/desktop-packages/MakeNovel Studio 20261203-141709-59515b/` 的 36,348 个文件通过独立完整性复核，使用 Electron 45.1.0 和 Node 22.17.0。[包校验收据](local/round38/desktop-verify.log)

## 回归记录

去重后共 483 项通过，含配置编辑器 16 项、作者工具 107 项、桌面 155 项、Terre 后端 205 项。桌面套件首次运行有 1 项失败。并发草稿夹具允许一个线程提前退出，另一个线程会在发布后等待超时。修订同步时序后，复跑该文件的 20 项全部通过，替换首次运行中该文件的结果。[分项日志及去重汇总](local/round38/regression/summary.json) · [桌面首次运行](local/round38/regression/desktop.json)

## Studio 中恢复配置

在 Windows Studio 目录包中打开两个配置字节相同的作品副本。第一个作品输入含分号的作品名后，模拟编辑窗口渲染进程异常终止，退出整个 Studio 并用原 profile 重启。第二个作品仍显示原名。重新打开第一个作品，非法原文可见，配置文件逐字节保持初始内容。显式丢弃后再次打开，旧输入已清除。[操作、进程与文件摘要](local/round38/config-native.json)

再次编辑作品名，同时用包内 CLI 在磁盘上更改作品名和简介。旧窗口的保存被拒绝。重开后，作者可以对照初始名称、磁盘名称和待恢复名称。选择恢复后磁盘文件仍保留外部版本，点击「保存恢复的配置」后只有作品名发生变化，外部更新的简介及其他字节均保留。首次运行的测试夹具读取资料库状态时缺少本地 Origin，修正请求头后完整流程通过。[冲突对照画面](local/round38/stale-draft-comparison.png) · [完整运行日志](local/round38/config-native-v2.log)

## 素材替换写入中断

分别在包内 Terre 即将替换目标文件、刚完成替换这两个时刻终止测试服务。前者保留完整旧文件，服务重启后同一计划提交成功。后者保留完整新文件，重试旧计划返回 409。改名前已写好的暂存副本留在测试资料库根目录，作品目录内只有完整目标文件。此处覆盖进程终止和响应丢失，物理断电和回收站写入中断仍待验证。[改名前](local/round38/asset-interrupt-before.json) · [改名后](local/round38/asset-interrupt-after.json)
