# 交接与恢复

2026-12-26，开发版本 **0.0.35**。本机主工作树为 `E:\kaifas\game\makenovel`，主分支 `main`。Terre 已登记 81 份补丁，WebGAL 已登记 56 份。[本版验收](evidence/TEMPLATES_0035.md) · [离线重建](integrations/MAINTENANCE_REHEARSAL.md)

**本机交付 · 0.0.35 RC26**　打开 `.local/releases-0035/开始使用.html`。完整回归 70 组、2,653 项通过。Windows 自动检查 21 组、46 项可计数用例通过。另有六类人工验证。测试使用独立资料库。[本轮验收](evidence/TEMPLATES_0035.md#本机结果) · [前期记录](evidence/STUDIO_PLAYER_0035.md)

**RC26 之后的修复**　源码已修复桌面实操发现的五个问题，尚未重新打包，RC26 不含这些修复。[验收与修复](evidence/DESKTOP_ACCEPTANCE_20261226.md)

**Player 安装程序**　已由 MSI 改为 EXE。错误 1926 来自 Windows Installer，新安装程序不经过它，可在非系统盘直接升级，也能接管旧 MSI。ZIP 与安装程序在 `.local/player-delivery/0.0.35-20261227-000351-7675b519/`，沿用 RC26 播放器内容，RC26 归档仍是 MSI，未替换。[原因与结果](evidence/PLAYER_SETUP_20261227.md)

**公开发布**　[v0.0.35](https://github.com/Elylien/makenovel/releases/tag/v0.0.35) 含 Player 安装程序和 Studio、Player 套件 ZIP。Player 由标签处源码构建，Studio 由 `bc5df82` 构建，只多出许可文件的改动。两者随附引擎、编辑器依赖、字体和音效的许可，均未签名。解压后的套件已用 `studio-blank-native` 走通新建、发布、导出和续玩。

**模板兼容性**　RC18 及更早版本在替换模板或编辑样式前请备份工程。新版可核对文件差异、选择旧版本并撤回恢复。历史备份保存在资料库，迁移前请一并备份。[已知风险](KNOWN_ISSUES.md#模板替换与样式编辑)

本机程序目录如下。请保留完整目录，首次打开可新建空白作品，也可单独创建练习工程。

| 工具 | 本机启动 | ZIP、使用说明及 SHA-256 |
| --- | --- | --- |
| 免安装套件 | 解压后运行 `Studio/MakeNovel.exe`，保留同级 `Player` | `.local/suite-delivery/0.0.35-20261223-013705-0c8722a5/` |
| Studio | `.local/desktop-packages/MakeNovel Studio 0.0.35 RC26 20261223-012815-9b0fc8/MakeNovel.exe` | `.local/studio-delivery/0.0.35-20261223-013248-7544a27c/` |
| Player | `.local/player-packages/MakeNovel Player 20261223-012158-2db694/MakeNovel Player.exe` | `.local/player-delivery/0.0.35-20261223-012605-c9c5f34d/` |

推荐完整解压免安装套件。发布后点击「打开作品包」，Studio 会核对配套播放器并打开新作品。单独的 Player 下载目录另有当前用户 MSI。开发包未经签名，内附构建来源和第三方声明。每个交付目录的 `核对文件.html` 可离线核对同批 ZIP 或 MSI。总览页的「核对文件」可离线核对十项交付文件。`.local/releases-0035/第八次日出-Windows/0.0.35-RC26/核对游戏演示.mp4` 用约 25 秒展示如何核对 ZIP、查看缺少的 DLL 和复查完整的解压目录。

## 本机演示

用浏览器打开 `.local/releases-0035/开始使用.html`。在 Player 中直接选择 `.local/releases-0035/第八次日出/第八次日出.mnpkg`。要编辑，请解压旁边的 `第八次日出-可编辑工程.zip`，从 Studio 的「作品 → 导入作品文件夹…」选择内含 `game` 的文件夹。[跨目录实测](evidence/AUTHOR_HANDOFF_0035.md)

独立试玩包为 `.local/releases-0035/第八次日出-Windows/0.0.35-RC26/第八次日出-离线试玩.zip`。打开旁边的 `核对游戏.html` 可先检查 ZIP，再选择直接包含 `WebGAL.exe` 的解压目录，核对全部 84 个文件。试玩包与 `第八次日出-作品包与说明.zip` 都附带使用说明、署名和许可。独立游戏与 Player 的进度各自保存。

170 张截图（含两张复制被拒的模拟结果）与两段本版早期静音录屏位于 `docs/evidence/local/delivery-0035/preview-rc26/`。在 `界面预览.html` 中可按主题或操作搜索，按左右方向键切换，点击图片查看原尺寸。上版预览保留在 `docs/evidence/local/production-0034/preview/`。早期作品包仍在 `.local/player-delivery/0.0.32/雾线以北/雾线以北.mnpkg`，可用原版续玩。

[试用说明](evidence/AT50_TRIAL.md)与[离线计时页](evidence/AT50_OBSERVER.html)可单独使用。本机 `.local/releases-0035/MakeNovel-新人试用材料-0.0.35.zip` 含两张任务卡、练习图和空白记录表。观察员按角色拆分材料，不向参与者展示记录表。

第 38 轮及更早的历史包、样片和原始日志位于主工作目录。各功能首次实测所用的忽略目录仍在各自的工作树中，可从对应的历史报告查找。[证据索引](evidence/README.md)

## 待验证的发行场景

2026-12-26，项目所有者决定不安排干净 Windows 的 MSI 安装升级卸载、整机断网、跨显示器、实际听感和真人新手 30 分钟计时。这几项保持未验证，不作为当前待办。安装程序随后改为 EXE 并在本机实测，干净系统仍未验证。以下材料留作日后需要时使用。

干净 Windows 仍需验证普通用户安装 MSI、双击作品包、升级、卸载和重装续玩。本机曾安装测试版 MSI，已卸载并核对文件关联恢复，未更改防护设置。12 月 22 日，RC23 在三次目录发布中遇到 DLL 复制被拒，RC24、RC25 和 RC26 随后通过了共享引擎和自带引擎的目录、ZIP 及续玩检查。拦截原因未确定。遇到拒绝可复制诊断摘要，单独检查 ZIP 后再决定是否发布。[复测记录](evidence/TEMPLATES_0035.md#实际-windows-导出) · [备用办法](KNOWN_ISSUES.md#windows-导出的安全软件兼容性)

可单独解压 `.local/releases-0035/接收机验收/0.0.35-RC26/MakeNovel-接收机验收-0.0.35.zip`，先用同级 `核对接收机材料.html` 核对压缩包。材料不含 Studio，含免安装 Player、当前 MSI、单独放置的升级对照 MSI、试玩作品和[Windows 验收记录页](evidence/AT49_WINDOWS.html)。记录页可离线填写、保存为 JSON 并导出文本。体验作品无需安装。

## 按任务选择入口

| 要做什么 | 从哪里开始 | 已有记录 |
| --- | --- | --- |
| 首次使用与查阅帮助 | 在作品库选择练习或新建。编辑、检查和游玩时可按 F1。 | [初次打开](ONBOARDING_AND_HELP.md#初次打开-studio) · [外观](DESIGN_SYSTEM.md) |
| 应用模板或找回旧版 | 在作品「配置」中检查模板改动。要回退时从「更多 → 恢复模板」选择时间与编号，展开差异后确认。 | [模板备份](DESKTOP_GUIDE.md#给作品应用或恢复模板) · [样式和字体](DESKTOP_GUIDE.md#编辑模板样式和字体) |
| 编辑动画和 JSON | 在「资源 → animation」或对应文件夹打开文件。遇到外部修改先对照版本。 | [动画与 JSON](DESKTOP_GUIDE.md#编辑动画与-json-文件) |
| 让玩家回看场景或鉴赏素材 | 在「配置」启用流程图或鉴赏。将节点关联到场景，在对应剧本位置插入解锁语句。 | [流程图](DESKTOP_GUIDE.md#编辑流程图) · [鉴赏](DESKTOP_GUIDE.md#设置与浏览鉴赏内容) |
| 核对玩家存档与设置 | 从菜单进入存档或选项。覆盖、清除或恢复前先核对范围和备份。 | [存档与选项](DESKTOP_GUIDE.md#存读档与玩家选项) · [恢复](DESKTOP_GUIDE.md#从玩家备份恢复相同版本) |
| [发布作品](DESKTOP_GUIDE.md#发布作品) | 「创作工具 → 发布作品…」检查剧本、路线记录和交付清单，生成轻量包、Windows 目录、ZIP 或静态网页。确认后可定位、试开并复制交付说明。 | [发布与复测](evidence/TEMPLATES_0035.md#实际-windows-导出) |
| 制作离线作品包 | 在编辑器保存后，选「创作工具 → 制作当前作品的轻量作品包…」。玩家安装或解压一次播放器后，即可从书架打开多个作品。 | [打包和续玩](DESKTOP_GUIDE.md#制作轻量作品包) · [构建和复验](TESTING.md#作品包与-makenovel-player) |
| 从整个作品的旧稿继续创作 | 在作品编辑器进入「作品 → 作品恢复仓…」创建还原点；从作品库窗口可以找回已经移走的作品。 | [恢复操作](DESKTOP_GUIDE.md#给整个作品建立还原点) |
| 给立绘差分对齐或为发行整理署名 | 打开作品，从「创作工具」选择「立绘差分对齐…」生成同画布 PNG，或进入「素材署名与发行清单…」整理来源并导出片尾文字。 | [立绘操作](DESKTOP_GUIDE.md#对齐同一角色的立绘差分) · [署名操作](DESKTOP_GUIDE.md#准备素材署名与发行清单) |
| 制作可直接试玩的配音版 | 「创作工具 → 配音交接…」可发出台本，按稳定台词编号检查返录，勾选后为作品副本批量绑定音频，再打开副本按 F6。 | [配音交接](VOICE_PRODUCTION.md) · [副本验证](evidence/VOICED_EDITION.md) |
| 跨场景统一称呼或地名 | 在编辑窗口按 Ctrl+Shift+F，展开「批量替换对白」，预览后勾选要修改的句子。可在同一处查看和撤销最近的批次。 | [操作说明](DESKTOP_GUIDE.md#跨场景批量替换对白) |
| 改稿后核对多个结局与分支 | 在作品编辑器按 Ctrl+Shift+K，打开「路线测试」。试走到结局或选择点后保存命名用例，按需增加场景、对白或变量检查点，改稿后重跑。可选定对白带前文预览。 | [检查点](ROUTE_CHECKPOINTS.md) · [操作说明](DESKTOP_GUIDE.md#保存和复跑路线用例) |
| 查找一句台词、角色名或命令 | 在作品编辑器按 Ctrl+Shift+F。结果可打开工作台中的场景源码，选中匹配行对应的节点并准备修改。 | [操作说明](DESKTOP_GUIDE.md#在作品中查找剧本) · [验收记录](evidence/STORY_SEARCH.md) |
| 在 Studio 编辑《雾线以北》 | 用“作品 → 导入作品文件夹”选择封存工程 `.local/round35-author/games/mistline-complete/`。需要改稿时导入到单独的作者库。 | 七章双结局。完整版原稿在 `.local/round35-mistline/draft-long/`，美术在 `.local/round35-mistline/assets/`。[作品记录](evidence/ROUND35_MISTLINE.md) |
| 在编辑时预览当前作品 | Studio 打开作品后按 F6 从标题试玩，或在路线记录里选择「带前文预览」。 | [桌面指南](DESKTOP_GUIDE.md) · [本版改稿、预览和独立成品](evidence/AUTHOR_HANDOFF_0035.md) |
| 脱离 Studio 玩《雾线以北》 | 保留整个 `.local/exports/雾线以北 完整版 20261203-125452-7df552/`，双击其中的 `WebGAL.exe`。 | 独立播放器走完两个固定选项结局、读回第三章普通槽，并核对三段配乐的解码和播放进度。四种固定选项组合另有路线检查。[独立玩家记录](evidence/ROUND35_MISTLINE.md) |
| 编排立绘动作 | 选中对白，打开「舞台 → 动作编排」。调整移动、表情、时长与衔接。局部重播后应用到草稿，保存并按 F6 检查。 | [时间轴与演出](DESKTOP_GUIDE.md#在时间轴上编排动作) · [适用范围](DIRECTOR_EDITING.md#静态舞台和局部时间轴) |
| 管理作品素材 | 打开「创作工具 → 素材管理…」，或在资源列表点击文件或目录旁的管理按钮。选择单文件、批量整理或移动目录，先核对引用和逐行差异，再确认。撤销从原类别的「移动记录」进入。 | [单文件](DESKTOP_GUIDE.md#移动或改名一个素材) · [批量与恢复](DESKTOP_GUIDE.md#批量改名和移动目录) · [命令行](AI_AUTHORING.md) |
| 恢复未保存的配置 | 用同一 Studio 用户配置和资料库重新打开作品。若磁盘也有更改，在「配置 → 查看恢复草稿」中对照。 | 测试作品和 profile 位于 `.scratch/round38-author-workflow/config-native-Wu8jqA/`。[恢复操作](DESKTOP_GUIDE.md#重新打开作品后恢复配置草稿) |
| 单独复查游戏内自由表达 | 按[生成命令](../integrations/runtime-ai-demo/README.md)在新目录制作分支或短对话样片。旧导出仍使用旧引擎。 | [模拟服务与本机模型实测](evidence/RUNTIME_AI_0035.md) · [玩家确认和固定选择](RUNTIME_AI_BRANCH.md) |

## 开发入口

- 见[进度与待办](PROJECT_REVIEW_AND_ROADMAP.md#近期工作)。[K-59、K-60](KNOWN_ISSUES.md#退出保存与离线选项)已随新版程序修复，旧版独立游戏需要重新导出。运行时和编辑器仍从上游锁定版本加补丁构建。
- [构建与测试](TESTING.md)列出 Studio 和 Player 各自的依赖，以及并行测试时可能冲突的缓存与端口。已移除项目特定的测试代理规则，按默认行为执行。
- [AI 作者接口](AI_AUTHORING.md)使用目标资料库的实际 origin。Studio 通常是 `http://127.0.0.1:3011`，开发服务默认使用 3001。

## 历史复查与保全

- **配置与素材。** 第 38 轮使用的资料库、profile 和中断夹具在 `.scratch/round38-author-workflow/`，摘要在 `docs/evidence/local/round38/`。[配置恢复与素材变更](evidence/ROUND38_CONFIG_AND_MEDIA.md)
- **分支、预设与配置。** 第 34 轮隔离 Studio 资料在 `.scratch/round34-ai-branch/studio-DRNINd/`，玩家 profile 在 `.scratch/round34-ai-branch/native-udea1P/profile/`，使用端口 3080。第 33 轮预设使用 `.scratch/round33-presets/new-taub1I/` 与 3078，首包 `20261123-131118-1e747d` 留作裁切问题对照。第 32 轮配置输入使用 Studio `20261122-152357-282228`、`.scratch/round32-config/studio-hmqvN2/` 和 3077。[配置回归记录](evidence/ROUND32_CONFIG_INPUT.md)
- **第 31 轮目录、ZIP 与解压玩家。** 《春风来信·演出工坊》对应 Studio `20261106-204032-414761`、`.local/round31-author/`、`.local/round31-desktop-v2/` 和端口 3011。旧启动脚本 `.scratch/round31-launch-studio-v2.ps1` 可供复查启动参数。ZIP、独立游玩目录、包摘要和原生操作记录见[第 31 轮报告](evidence/ROUND31_TEMPLATE_PRESETS_AND_DELIVERY.md)。
- **一次性工件。** 第 31 轮的 `.scratch/round31-native-author.py`、配置 CAS 变更助手和 `.scratch/round31-unpack-audit.py` 已留下输出。保留其旧失败与后续复核结果，需要复验时使用新副本和新输出路径。保全基线 `preservation-before.json` 含 6,356 项，只用 `.scratch/round31-preserve.py check` 对照；保留原基线、冻结包、旧作品与私有原件。[保全收据](evidence/local/round31/native-preservation-final/summary.json)

<details>
<summary>2026-10-26 毕业设计交接原文（旧现场，所列命令仅供回溯）</summary>

```text
## 2026-10-26 文档任务交接

已交付 `docs/deliverables/MakeNovel毕业设计功能与模块设计说明书.docx`，共 28 页；结构与 109 项功能编号核对、最终 Word 渲染、全部页图检查通过。仅新增文档并追加状态记录；未修改产品代码，未提交 Git。生成脚本、图和 QA 中间文件位于忽略目录 `.scratch/graduation-design/`。

现场无 3000/3001 监听；历史 PID 42952 不作为当前运行依据。渲染使用的 Word 自动化实例已退出。已存在的 0.0.15 动画开发稿及 vendor 修改保留；Terre 补丁检查因额外修改拒绝，WebGAL 5/5 已登记补丁反向检查通过。该拒绝不表示动画实现错误，只表示尚不能将当前树视为完整已审核补丁状态。

如继续产品开发，先核对未提交动画工作，下一具体命令为 `git diff --stat`，随后分别检查 `git -C vendor/WebGAL_Terre diff --stat` 与 `git -C vendor/WebGAL diff --stat`，不要覆盖或重置。产品测试、完整动画验收及原交接中的待办仍未由本次文档任务完成。
```

</details>
