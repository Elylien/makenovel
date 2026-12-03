# 交接与恢复

更新于 2026-12-03，开发版本为 0.0.31。主工作树的新 Windows Studio 目录包为 `.local/desktop-packages/MakeNovel Studio 20261203-141709-59515b/`。保留整个目录，双击其中的 `MakeNovel.exe`，可使用配置草稿恢复、素材影响预览、替换和删除。[联合验收记录](evidence/ROUND38_CONFIG_AND_MEDIA.md)

## 按任务选择入口

主工作树的 N-04B 已接入玩家自定义键位，入口为游戏「设置 → 键位」。下次与收藏批量管理一起运行 `test:player-hotkey`、`test:save-import` 并重建独立玩家。实机重点核对旧数据默认值、主键和备用键、冲突提示、长按后切窗、中文输入、重启保持及同版本备份恢复。本次未运行验证，现有第 38 轮目录包早于该改动。[玩家键位说明](DESKTOP_GUIDE.md#自定义玩家键位)

主工作树在第 38 轮包之后接入了 N3 玩家收藏批量管理，已登记 WebGAL 补丁 `0015-favorites-batch-management.patch`。本次按要求推迟验证。后续一起运行 `test:favorites` 和 `test:favorites-ui`，重建运行时与播放器后，在隔离玩家数据中复查跨页全选、返回选择、确认移除与重启保持。[玩家操作](PLAYER_FAVORITES.md#批量整理)

并行工作树 `E:\kaifas\game\makenovel-ai-branch` 的 `codex/studio-story-search` 分支已整合第 38 轮、图形自由表达和全作品剧本查找。在「创作工具 → 在作品中查找剧本」可定位已保存的台词。该工作树提供独立 Windows Studio 目录包，基线截止第 38 轮。本目录此后新增的玩家功能另行验证。[并行工作树交接](../../makenovel-ai-branch/docs/HANDOFF.md) · [查找验收](../../makenovel-ai-branch/docs/evidence/STORY_SEARCH.md)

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

第 38 轮的素材测试作品在 `.scratch/round38-author-workflow/asset-studio-aiYKY3/author/games/tide-717c1374/`。Studio 内导出两次在复制 `d3dcompiler_47.dll` 时收到 Windows 的 `EPERM`。可用同一封存作品复查此问题。本轮已通过 `game:export` 导出并实际游玩的目录是 `.local/exports/素材替换联合验收 20261203-144445-c66713/`。测试结束时已释放本轮四个端口。[素材与导出记录](evidence/ROUND38_CONFIG_AND_MEDIA.md)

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
