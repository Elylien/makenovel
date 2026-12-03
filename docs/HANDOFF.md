# 交接与恢复

更新于 2026-12-03，开发版本为 0.0.31。主工作树的新 Windows Studio 目录包为 `.local/desktop-packages/MakeNovel Studio 20261203-141709-59515b/`。保留整个目录，双击其中的 `MakeNovel.exe`，可使用配置草稿恢复、素材影响预览、替换和删除。[联合验收记录](evidence/ROUND38_CONFIG_AND_MEDIA.md)

## 按任务选择入口

当前工作树 `codex/figure-alignment` 基于素材署名提交 `60f0535`。在作品编辑器中打开「创作工具 → 立绘差分对齐…」可生成校准后的 PNG。现有 Windows 目录包早于此功能。并入集成分支后再跑完整回归和出包。[创作步骤](DESKTOP_GUIDE.md#对齐同一角色的立绘差分) · [局部验证](evidence/FIGURE_ALIGNMENT.md)

素材署名工作树基于恢复仓提交 `dadb3b8`。它完成了署名登记与两个导出格式，已有局部测试和开发版桌面操作记录。[操作指南](DESKTOP_GUIDE.md#准备素材署名与发行清单) · [验证记录](evidence/ASSET_CREDITS.md)

图形自由表达分支的源码和 Windows Studio 目录包位于并行工作树 `E:\kaifas\game\makenovel-ai-branch`（`codex/visual-ai-branch`）。该分支以第 36 轮为基础，已单独验证表单编辑、保存重开和 F6 选路。接续或整合此功能时参阅[该工作树的交接](../../makenovel-ai-branch/docs/HANDOFF.md)。本目录的素材替换与删除有独立的实现和验证状态。

| 要做什么 | 从哪里开始 | 已有记录 |
| --- | --- | --- |
| 为整部作品建立还原点或找回旧稿 | 主工作树中运行 `.local/desktop-packages/MakeNovel Studio Recovery 20261203T070922Z/MakeNovel.exe`，选择「作品 → 作品恢复仓…」。原作已移走时从作品库窗口进入。 | 源码分支 `codex/studio-project-recovery` 基于公共快照 `ddec4a5`，独立工作树与主工作树同级。[操作](DESKTOP_GUIDE.md#给整个作品建立还原点) · [构建与验收](evidence/PROJECT_RECOVERY.md) |
| 在 Studio 编辑《雾线以北》 | 用“作品 → 导入作品文件夹”选择封存工程 `.local/round35-author/games/mistline-complete/`。需要改稿时导入到单独的作者库。 | 七章双结局。完整版原稿在 `.local/round35-mistline/draft-long/`，美术在 `.local/round35-mistline/assets/`。[作品记录](evidence/ROUND35_MISTLINE.md) |
| 在编辑时预览当前作品 | 从源码仓库用 `npm.cmd run desktop:start` 启动开发版 Studio，打开作品后按 F6，在独立预览窗口游玩。此入口读取已经构建的编辑器。 | 《雾线以北》的开发预览走到第二章旧邮站。[桌面指南](DESKTOP_GUIDE.md) · [预览记录](evidence/ROUND35_MISTLINE.md) |
| 脱离 Studio 玩《雾线以北》 | 保留整个 `.local/exports/雾线以北 完整版 20261203-125452-7df552/`，双击其中的 `WebGAL.exe`。 | 独立播放器走完两个固定选项结局、读回第三章普通槽，并核对三段配乐的解码和播放进度。四种固定选项组合另有路线检查。[独立玩家记录](evidence/ROUND35_MISTLINE.md) |
| 管理作品素材 | 在当前包打开作品，按 Ctrl+Shift+K，选择「素材引用 → 管理素材文件」。先查看具体场景及其他可能引用，再决定替换或删除。 | [操作说明](DESKTOP_GUIDE.md#原位替换或删除一个素材) · [引用查询](evidence/ROUND36_ASSET_REFERENCES.md) · [素材变更](evidence/ROUND38_CONFIG_AND_MEDIA.md) |
| 恢复未保存的配置 | 用同一 Studio 用户配置和资料库重新打开作品。若磁盘也有更改，在「配置 → 查看恢复草稿」中对照。 | 测试作品和 profile 位于 `.scratch/round38-author-workflow/config-native-Wu8jqA/`。[恢复操作](DESKTOP_GUIDE.md#重新打开作品后恢复配置草稿) |
| 单独复查游戏内自由表达 | 《渡口的最后一盏灯》作者工程在 `.local/round34-author/games/ai-ferry/`，玩家入口为 `.local/exports/MakeNovel AI 分支样片 20261123-134625-1542e2/WebGAL.exe`。 | 独立玩家用本机模拟服务验证匹配、澄清、取消和读档。真实服务对作者案例的选路表现仍待验证。[样片记录](evidence/ROUND34_RUNTIME_AI_BRANCH.md) · [模拟服务用法](../integrations/runtime-ai-demo/README.md) |

## 下一次接手

后续可用冻结作品副本做干净 Windows、普通用户与整机断网的独立玩家验收。图形自由表达分支继续由另一工作树推进，整合时以双方的 Terre 源码及各自登记的补丁为准。[近期工作](PROJECT_REVIEW_AND_ROADMAP.md#近期工作)

本轮在主工作树 `main`（基础提交 `c141994`）开发。配置实测使用 3138/3137，素材实测使用 3148/3147。各次新建的作者库、profile 和中断夹具位于 `.scratch/round38-author-workflow/`，正式运行的摘要归档于 `docs/evidence/local/round38/`。恢复开发前核对工作树、进程和端口，CLI 连接时使用对应资料库的实际 origin。[AI 作者说明](AI_AUTHORING.md)

```powershell
git status --short --branch
git submodule status
git worktree list
Get-NetTCPConnection -State Listen -LocalPort 3011,3012,3137,3138,3147,3148 -ErrorAction SilentlyContinue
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
