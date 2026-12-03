# 交接与恢复

更新于 2026-12-03，开发版本为 0.0.31。本工作树 `codex/visual-ai-branch` 提供游戏内自由表达的图形作者入口。Windows 程序位于 `.local/desktop-packages/MakeNovel Studio 自由表达 20261203-142140/MakeNovel.exe`，请保留完整目录。打开作品的场景图形编辑器，展开一条选择，点击「添加自由表达」或「编辑自由表达」。[使用说明](RUNTIME_AI_BRANCH.md) · [构建与验收记录](evidence/VISUAL_AI_BRANCH.md)

本工作树从主目录第 36 轮的本地源码建立了独立快照。以下第 36 轮及更早的作品、程序和原始日志路径均以原工作目录 `E:\kaifas\game\makenovel` 为起点。并行的素材替换与删除开发在该目录推进。

本次交付包已实测图形配置、保存重开和 F6 固定及自由输入路线，隔离样片位于本工作树 `.scratch/visual-branch/studio-eAS04b/`。从 Studio 导出样片时，Windows 拒绝复制播放器模板的一项 DLL，独立玩家复验尚待完成。[最终窗口记录](evidence/local/visual-ai-branch/studio-eAS04b/result.json) · [导出现场](evidence/VISUAL_AI_BRANCH.md)

## 按任务选择入口

| 要做什么 | 从哪里开始 | 已有记录 |
| --- | --- | --- |
| 在 Studio 编辑《雾线以北》 | 用“作品 → 导入作品文件夹”选择封存工程 `.local/round35-author/games/mistline-complete/`。需要改稿时导入到单独的作者库。 | 七章双结局。完整版原稿在 `.local/round35-mistline/draft-long/`，美术在 `.local/round35-mistline/assets/`。[作品记录](evidence/ROUND35_MISTLINE.md) |
| 在编辑时预览当前作品 | 从源码仓库用 `npm.cmd run desktop:start` 启动开发版 Studio，打开作品后按 F6，在独立预览窗口游玩。此入口读取已经构建的编辑器。 | 《雾线以北》的开发预览走到第二章旧邮站。[桌面指南](DESKTOP_GUIDE.md) · [预览记录](evidence/ROUND35_MISTLINE.md) |
| 脱离 Studio 玩《雾线以北》 | 保留整个 `.local/exports/雾线以北 完整版 20261203-125452-7df552/`，双击其中的 `WebGAL.exe`。 | 独立播放器走完两个固定选项结局、读回第三章普通槽，并核对三段配乐的解码和播放进度。四种固定选项组合另有路线检查。[独立玩家记录](evidence/ROUND35_MISTLINE.md) |
| 在 Studio 查看素材的使用位置 | 保留完整目录，双击 `.local/desktop-packages/MakeNovel Studio 20261203-133218-37c41a/MakeNovel.exe`。打开作品，在编辑窗口按 Ctrl+Shift+K，选择「素材引用」。 | 本包实测了共用背景、缺失配音定位和过期行号刷新。用于复查的作者库在 `.scratch/round36-asset-references/author/`，独立 profile 在同级 `profile/`，本次端口 3096。[验收记录](evidence/ROUND36_ASSET_REFERENCES.md) |
| 单独复查游戏内自由表达 | 《渡口的最后一盏灯》作者工程在 `.local/round34-author/games/ai-ferry/`，玩家入口为 `.local/exports/MakeNovel AI 分支样片 20261123-134625-1542e2/WebGAL.exe`。 | 独立玩家用本机模拟服务验证匹配、澄清、取消和读档。真实服务对作者案例的选路表现仍待验证。[样片记录](evidence/ROUND34_RUNTIME_AI_BRANCH.md) · [模拟服务用法](../integrations/runtime-ai-demo/README.md) |

## 下一次接手

从[近期工作](PROJECT_REVIEW_AND_ROADMAP.md#近期工作)开始。优先补编辑窗口关闭后的配置草稿恢复。素材管理下一步是将引用查询用于替换预览和跨文件修订保护。独立玩家的干净 Windows、普通用户、整机断网与重启读档验证可用现有候选包并行安排。详细验收条件和先后关系写在路线图中。

第 36 轮开发与验收位于 `main`（`c141994`）。两套子模块的 HEAD 与锁定提交一致，工作树中保留跨轮的源码、补丁和未跟踪目录。验收结束后已正常退出本轮 Studio 并释放 3096 端口。恢复开发前重新核对本机工作树、进程和监听端口。选择新的隔离作品库和 profile，避免覆盖封存作品、玩家数据、既有开发稿与历史收据。已有 CLI 客户端要确认当前资料库和实际 origin。[AI 作者说明](AI_AUTHORING.md)

```powershell
git status --short --branch
git submodule status
Get-NetTCPConnection -State Listen -LocalPort 3000,3001,3011,3012,3077,3078,3080,3095,3096 -ErrorAction SilentlyContinue
```

需要新 Studio 包时，先关闭本项目所属的 Studio 和开发服务，再依次执行 `baseline:build`、`editor:build`、`desktop:build`，对新输出目录执行 `desktop:verify`。批量回归使用项目测试代理，构建、导出与桌面操作由主代理协调。[构建与测试入口](TESTING.md) · [测试代理工作流](TEST_AGENT_WORKFLOW.md)

## 历史复查与保全

- **分支、预设与配置。** 第 34 轮隔离 Studio 资料在 `.scratch/round34-ai-branch/studio-DRNINd/`，玩家 profile 在 `.scratch/round34-ai-branch/native-udea1P/profile/`，使用端口 3080。第 33 轮预设使用 `.scratch/round33-presets/new-taub1I/` 与 3078，首包 `20261123-131118-1e747d` 留作裁切问题对照。第 32 轮配置输入使用 Studio `20261122-152357-282228`、`.scratch/round32-config/studio-hmqvN2/` 和 3077。[配置回归记录](evidence/ROUND32_CONFIG_INPUT.md)
- **第 31 轮目录、ZIP 与解压玩家。** 《春风来信·演出工坊》对应 Studio `20261106-204032-414761`、`.local/round31-author/`、`.local/round31-desktop-v2/` 和端口 3011。旧启动脚本 `.scratch/round31-launch-studio-v2.ps1` 可供复查启动参数。ZIP、独立游玩目录、包摘要和原生操作记录见[第 31 轮报告](evidence/ROUND31_TEMPLATE_PRESETS_AND_DELIVERY.md)。
- **一次性工件。** 第 31 轮的 `.scratch/round31-native-author.py`、配置 CAS 变更助手和 `.scratch/round31-unpack-audit.py` 已留下输出。保留其旧失败与后续复核结果，需要复验时使用新副本和新输出路径。保全基线 `preservation-before.json` 含 6,356 项，只用 `.scratch/round31-preserve.py check` 对照；保留原基线、冻结包、旧作品与私有原件。[保全收据](evidence/local/round31/native-preservation-final/summary.json)

各轮的详细过程、失败和验证边界可从[证据索引](evidence/README.md)查找。下方保留外部毕业设计交接原文。

## 2026-10-26 文档任务交接

已交付 `docs/deliverables/MakeNovel毕业设计功能与模块设计说明书.docx`，共 28 页；结构与 109 项功能编号核对、最终 Word 渲染、全部页图检查通过。仅新增文档并追加状态记录；未修改产品代码，未提交 Git。生成脚本、图和 QA 中间文件位于忽略目录 `.scratch/graduation-design/`。

现场无 3000/3001 监听；历史 PID 42952 不作为当前运行依据。渲染使用的 Word 自动化实例已退出。已存在的 0.0.15 动画开发稿及 vendor 修改保留；Terre 补丁检查因额外修改拒绝，WebGAL 5/5 已登记补丁反向检查通过。该拒绝不表示动画实现错误，只表示尚不能将当前树视为完整已审核补丁状态。

如继续产品开发，先核对未提交动画工作，下一具体命令为 `git diff --stat`，随后分别检查 `git -C vendor/WebGAL_Terre diff --stat` 与 `git -C vendor/WebGAL diff --stat`，不要覆盖或重置。产品测试、完整动画验收及原交接中的待办仍未由本次文档任务完成。
