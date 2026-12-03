# 路线回归用例库

2026-12-03，分支 `codex/route-regression-library`，基于分支导航 `69c27d2`。本轮推进 E-12 的作者路线初态与重播，以及 N5 的路线复查。

## Windows 窗口验证

使用工作树下的 `.local/MakeNovel Studio 路线用例/MakeNovel.exe`，在独立作者库、Studio 配置和端口 3243 打开测试作品。通过作品编辑器的「创作工具」菜单进入工作台。

1. 在同一起点分别选择留下和登船，保存两个结局，再将未作选择的位置保存为第三个用例。
2. 关闭工作台，从编辑器重新打开。三个命名用例仍可用。
3. 仅修改测试作品的守灯人结局，将“灯亮了。”改为“灯熄了。”，同时把剧情变量 `trust` 从 1 改为 2。重跑全部得到两条符合预期、一条有差异。差异行同时显示两版末句和变量值。
4. 明确采用该条的复跑结果，再次执行三条全部符合预期。

本地记录与截图保存在 `docs/evidence/local/route-library/studio-6QsJbX/`，隔离作者库和配置位于 `.scratch/route-library/studio-6QsJbX/`。增量包继承分支导航预览包中的运行时与编辑器，收据记录本轮替换文件与 SHA-256。

## 定向自动化

| 范围 | 最终结果 | 核对内容 |
| --- | --- | --- |
| `desktop/route-cases.test.cjs` | 8 通过 | 持久化与隔离、显式更新、路径与选择差异、行号偏移、变量、长对白差异定位、过期或不可写的存储 |
| `desktop/workbench-ui.test.cjs` 路线筛选 | 8 通过 | 初态与待选复跑、过期请求、提案保留、用例重开与删除、执行失败后继续、停止排队、切换作品 |

最终日志在 `docs/evidence/local/route-library/tests/final-state/`。测试筛选串为 `route case|route execution|pending route choice|invalid route inputs|route stop|route context`。

每条用例只核对它保存的路线初态和剧情结果。跨机器同步、玩家存档和 F6 的画面声音不在本次验证范围内。全量回归和干净机器打包验收留待集成阶段。
