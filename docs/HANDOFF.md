# 交接与恢复

更新于 2026-12-15，开发版本为 0.0.32。主工作树为 `E:\kaifas\game\makenovel`，主分支 `main`。Terre 已登记 45 份补丁，WebGAL 已登记 26 份。[作品包、自动回归与原生验收](evidence/GAME_PACKAGE_PLAYER.md) · [上版 Windows 交付复核](evidence/REVIEW_WINDOWS_DELIVERY.md)

本机 Studio 入口为 `.local/desktop-packages/MakeNovel Studio 20261215-155140-0b6183/MakeNovel.exe`。播放器入口为 `.local/player-packages/MakeNovel Player 20261215-160921-58578f/MakeNovel Player.exe`。两者均需保留完整目录。

本地交付目录 `.local/player-delivery/0.0.32/` 包含当前用户 MSI、免安装 ZIP、`SHA256SUMS.txt` 和《雾线以北》试玩目录。直接用播放器打开 `雾线以北/雾线以北.mnpkg`。作者工程与已有独立游戏均保留原位置，三个入口的玩家数据分开保存。

第 38 轮及更早的历史包、样片和原始日志位于主工作目录。各功能首次实测所用的忽略目录仍在各自的工作树中，可从对应的历史报告查找。[证据索引](evidence/README.md)

## 接下来处理

在干净 Windows 环境检查 MSI 安装、双击作品包、升级、卸载和重装续玩。发行前继续验证开启安全防护时的 Windows 导出兼容性及签名发行包。本机未安装 MSI，未变更文件关联或防护设置。[已知问题](KNOWN_ISSUES.md)

## 按任务选择入口

| 要做什么 | 从哪里开始 | 已有记录 |
| --- | --- | --- |
| 制作离线作品包 | 在编辑器保存后，选「创作工具 → 制作当前作品的轻量作品包…」。玩家安装或解压一次播放器后，即可从书架打开多个作品。 | [打包和续玩](DESKTOP_GUIDE.md#制作轻量作品包) · [构建和复验](TESTING.md#作品包与-makenovel-player) |
| 从整个作品的旧稿继续创作 | 在作品编辑器进入「作品 → 作品恢复仓…」创建还原点；从作品库窗口可以找回已经移走的作品。 | [恢复操作](DESKTOP_GUIDE.md#给整个作品建立还原点) |
| 给立绘差分对齐或为发行整理署名 | 打开作品，从「创作工具」选择「立绘差分对齐…」生成同画布 PNG，或进入「素材署名与发行清单…」整理来源并导出片尾文字。 | [立绘操作](DESKTOP_GUIDE.md#对齐同一角色的立绘差分) · [署名操作](DESKTOP_GUIDE.md#准备素材署名与发行清单) |
| 制作可直接试玩的配音版 | 「创作工具 → 配音交接…」可发出台本，按稳定台词编号检查返录，勾选后为作品副本批量绑定音频，再打开副本按 F6。 | [配音交接](VOICE_PRODUCTION.md) · [副本验证](evidence/VOICED_EDITION.md) |
| 跨场景统一称呼或地名 | 在编辑窗口按 Ctrl+Shift+F，展开「批量替换对白」，预览后勾选要修改的句子。可在同一处查看和撤销最近的批次。 | [操作说明](DESKTOP_GUIDE.md#跨场景批量替换对白) |
| 改稿后核对多个结局与分支 | 在作品编辑器按 Ctrl+Shift+K，打开「作品检查」。试走到结局或选择点后保存命名用例，后续只需重跑。 | [操作说明](DESKTOP_GUIDE.md#保存和复跑路线用例) |
| 查找一句台词、角色名或命令 | 在作品编辑器按 Ctrl+Shift+F。结果可打开工作台中的场景源码，选中匹配行对应的节点并准备修改。 | [操作说明](DESKTOP_GUIDE.md#在作品中查找剧本) · [验收记录](evidence/STORY_SEARCH.md) |
| 在 Studio 编辑《雾线以北》 | 用“作品 → 导入作品文件夹”选择封存工程 `.local/round35-author/games/mistline-complete/`。需要改稿时导入到单独的作者库。 | 七章双结局。完整版原稿在 `.local/round35-mistline/draft-long/`，美术在 `.local/round35-mistline/assets/`。[作品记录](evidence/ROUND35_MISTLINE.md) |
| 在编辑时预览当前作品 | 从源码仓库用 `npm.cmd run desktop:start` 启动开发版 Studio，打开作品后按 F6，在独立预览窗口游玩。此入口读取已经构建的编辑器。 | 《雾线以北》的开发预览走到第二章旧邮站。[桌面指南](DESKTOP_GUIDE.md) · [预览记录](evidence/ROUND35_MISTLINE.md) |
| 脱离 Studio 玩《雾线以北》 | 保留整个 `.local/exports/雾线以北 完整版 20261203-125452-7df552/`，双击其中的 `WebGAL.exe`。 | 独立播放器走完两个固定选项结局、读回第三章普通槽，并核对三段配乐的解码和播放进度。四种固定选项组合另有路线检查。[独立玩家记录](evidence/ROUND35_MISTLINE.md) |
| 管理作品素材 | 在当前包打开作品，按 Ctrl+Shift+K，选择「素材引用 → 管理素材文件」。先查看具体场景及其他可能引用，再决定替换或删除。 | [操作说明](DESKTOP_GUIDE.md#原位替换或删除一个素材) · [引用查询](evidence/ROUND36_ASSET_REFERENCES.md) · [素材变更](evidence/ROUND38_CONFIG_AND_MEDIA.md) |
| 恢复未保存的配置 | 用同一 Studio 用户配置和资料库重新打开作品。若磁盘也有更改，在「配置 → 查看恢复草稿」中对照。 | 测试作品和 profile 位于 `.scratch/round38-author-workflow/config-native-Wu8jqA/`。[恢复操作](DESKTOP_GUIDE.md#重新打开作品后恢复配置草稿) |
| 单独复查游戏内自由表达 | 《渡口的最后一盏灯》作者工程在 `.local/round34-author/games/ai-ferry/`，玩家入口为 `.local/exports/MakeNovel AI 分支样片 20261123-134625-1542e2/WebGAL.exe`。 | 独立玩家用本机模拟服务验证匹配、澄清、取消和读档。真实服务对作者案例的选路表现仍待验证。[样片记录](evidence/ROUND34_RUNTIME_AI_BRANCH.md) · [模拟服务用法](../integrations/runtime-ai-demo/README.md) |

## 下一次接手

从合并后的 `main` 和本次验证记录继续开发。后续可用冻结作品副本做干净 Windows、普通用户与整机断网的独立玩家验收。[近期工作](PROJECT_REVIEW_AND_ROADMAP.md#近期工作)

第 38 轮在主工作树 `main`（基础提交 `c141994`）开发。配置实测使用 3138/3137，素材实测使用 3148/3147。各次新建的作者库、profile 和中断夹具位于 `.scratch/round38-author-workflow/`，正式运行的摘要归档于 `docs/evidence/local/round38/`。恢复开发前核对工作树、进程和端口，CLI 连接时使用对应资料库的实际 origin。[AI 作者说明](AI_AUTHORING.md)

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
