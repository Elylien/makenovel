# 测试入口与证据

更新于 2026-12-15，开发版本 `0.0.32`。本页维护测试入口、构建顺序和证据解释。逐轮完整结果见[历史证据索引](evidence/README.md)，当前产物见[交接](HANDOFF.md)。

## 调度与证据规则

- 批量测试默认由 [`makenovel_test_runner`](../.codex/agents/makenovel_test_runner.toml) 使用 **gpt-6.1-sol / high** 执行；通常一个代理串行跑相关批次，只有资源确实独立时才同时两路。短小单项可直接执行，具体配置、缓存冲突和报告格式见[测试代理工作流](TEST_AGENT_WORKFLOW.md)。
- 按改动选择测试，先冻结受测源码；同一测试或包含关系不重复累计。类型检查、构建、补丁重放、文件审计和 GUI 各自记账，失败尝试及旧收据保留。
- 每批使用新的日志/证据目录，不覆盖历史基线。每条原生命令立即检查 `$LASTEXITCODE`，失败则停止依赖步骤。测试期间不并发修改受测文件、不清共享缓存来制造“干净运行”。
- 主代理协调构建、共享服务、导出与 Computer Use；桌面只有一个操作者。编辑、预览和独立游戏以程序窗口验收；HTTP/浏览器仅用于开发验证。
- 组件事件替身不等于真实 IME，媒体状态/数字峰值不等于听感，静态检查/有界路线不等于画面播放，文件完整性不等于功能通过，稳定点强退不等于写入中强杀或物理断电。

## 第三十一轮验证基线（0.0.31）

| 证据层 | 已记录结果 | 范围与来源 |
| --- | --- | --- |
| 自动回归 | 17 个入口、63 个独立测试文件，902 通过、0 失败、0 跳过 | [唯一汇总](evidence/local/round31/automated-test-summary.json)；后续 K 批替换对应早期入口，重复/失败尝试不累加，执行时间看分批收据 |
| 类型与补丁 | 前端/运行时类型检查退出 0；Terre 23 / runtime 13 最终独立重放各 18 项通过 | [Terre 最终链](evidence/local/round31/terre-independent-replay-final.json)、[runtime 最终链](evidence/local/round31/runtime-independent-replay-final.json)，旧 22/12 不代表最终来源 |
| 构建与 Studio | runtime → editor → Studio v2 通过，该轮修订包为 `20261106-204032-414761` | 36,335 物理文件、36,494 来源映射；[首次启动基线](evidence/local/round31/studio-integrity-baseline-v2.json)及[运行后 6/6](evidence/local/round31/studio-final-2026-11-06T13-28-40-980Z-final.json) |
| 作者界面 | 冷模板文本框首次选择/重载、GUI 预设应用/撤销/重做/保存、CLI 精确读回及配置冲突副本 | [原生详细记录](evidence/ROUND31_TEMPLATE_PRESETS_AND_DELIVERY.md)；不覆盖所有模板组件、预设参数、配置非法输入或退出恢复 |
| 原生预览和游戏 | F6 与 Studio/3011 关闭后的解压 EXE 各走完 8 句、两场景、无选择并 end 回标题；代表性入场/动作/转场有中帧和终态 | 原生游玩与 GUI 封存/导出实际完成，不代替本批存读档、音频或复杂分支验收 |
| ZIP/源/数据保全 | 修订解压审计 11 项通过；Studio 6/6、游戏/作者 2/2及 ZIP/副本终检保持，6,356 项旧资料保持 | [解压审计](evidence/local/round31/zip-unpack-audit-v2.json)、[最终复核](evidence/local/round31/native-final-audit/final-summary.json)、[保全收据](evidence/local/round31/native-preservation-final/summary.json)；审计项不加入 902 |

原导出及交付目录副本均为 81 文件/319,445,684 字节，ZIP 仅额外加入启动说明，解压为 82 文件/319,446,185 字节。首个解压辅助审计因 Windows ctime 比较失败、终检助手误要求目录副本含 ZIP 启动说明的失败均保留，修正检查后复核通过；没有为审计修改游戏或掩盖失败。

本批未重做真实中文 IME、数字音频或完整故障恢复。历史有限证据分别见[第二十二轮](evidence/ROUND22_NATIVE_RECOVERY.md)、[第二十四轮](evidence/ROUND24_MULTILINE_AND_PLAYER.md)、[第二十五轮](evidence/ROUND25_PLAYER_HOTKEY.md)和[第二十七轮](evidence/ROUND27_AUTHOR_WORKBENCH.md)。干净机器、普通用户、全机断网、全部 DPI/预设组合和完整 G1/G2 尚未验收。

第三十一轮记录的环境为 Windows 11 x64、PowerShell 7.6.5、Node 22.17.0、Yarn 1.22.22，Studio Electron 45.1.0、独立玩家 Electron 29.3.3；后续批次须重新记录实际环境，不照抄旧版本。

后续增量涵盖配置输入、窄窗预设、自由表达样片与《雾线以北》独立玩家。第 32 至 35 轮分别记录对应构建、作品和验证条件。[历史证据索引](evidence/README.md)

## 安装、补丁与构建

Windows 使用 PowerShell 7、`login=false` 和明确工作目录。首次克隆使用 `git clone --recurse-submodules`。在干净或已核对的工作树先应用补丁，再安装冻结依赖。Terre 第 35 份补丁为标题页解析引入了两个依赖，安装、测试和构建均检查应用后的 `yarn.lock` 摘要，原始摘要保存在 `upstream.lock.json` 的 `baseLockSha256`。已有工作树先核对 Git、子模块和进程，保留其他未提交改动。

```powershell
npm.cmd run patch:runtime:apply
if ($LASTEXITCODE -ne 0) { throw 'Runtime patch application failed' }
npm.cmd run patch:apply
if ($LASTEXITCODE -ne 0) { throw 'Editor patch application failed' }
pwsh -NoLogo -NoProfile -File scripts/Invoke-Upstream.ps1 -Target WebGAL -Action Install
if ($LASTEXITCODE -ne 0) { throw 'Runtime dependency install failed' }
pwsh -NoLogo -NoProfile -File scripts/Invoke-Upstream.ps1 -Target WebGAL_Terre -Action Install
if ($LASTEXITCODE -ne 0) { throw 'Editor dependency install failed' }
```

`npm.cmd run patch:check` / `patch:runtime:check` 检查 Terre / WebGAL；确认是允许的 base 或补丁前缀后，分别用 `patch:apply` / `patch:runtime:apply` 补齐。Check 成功不表示所有补丁已应用。检查工具拒绝未知 tracked/untracked/staged 变更，不自动清理；详见[Terre 补丁](integrations/TERRE_PATCHES.md)。

已有独立开发服务先通过 `npm.cmd run editor:stop` 停止，Studio 则正常关闭所属窗口。然后按依赖顺序运行：

```powershell
npm.cmd run baseline:build
if ($LASTEXITCODE -ne 0) { throw 'Runtime build failed' }
npm.cmd run editor:build
if ($LASTEXITCODE -ne 0) { throw 'Editor build failed' }
npm.cmd run desktop:build
if ($LASTEXITCODE -ne 0) { throw 'Studio build failed' }
```

- Runtime 构建核验锁定来源、补丁及非 game 产物摘要，写入 `.local/runtime-sync/runtime-build.json`。Editor 构建检查收据，串行构建前后端，再同步已核验 runtime；缺失、过期或产物变动的收据拒绝同步。
- 模板同步保留 game 与非管理文件，不遍历或改写作者作品。普通作品若无自带 index.html，会使用共享模板；更新因此影响其实际引擎。自带入口/衍生引擎需单独验证。
- 不并发运行 Terre 两个 workspace build。若直接运行上游构建刷新了 npm 引擎模板，必须再执行 `pwsh -NoLogo -NoProfile -File scripts/Sync-Runtime.ps1 -Action Sync`。仅核查用 `-Action Check`；源码/产物改变时先重建 runtime。
- 封存、样片和依赖 `packages/parser/build` 的测试与 runtime 重建串行；构建会删除并重建 parser，已发生过真实 `PARSER_UNAVAILABLE` 竞态。作者/路线冷编译共享缓存、导出共享壳目录也不得抢写。

具体同步、备份与失败边界见[运行时补丁](integrations/RUNTIME_PATCHES.md)。

### 作品包与 MakeNovel Player

运行时第 24 份补丁引入适配严格脚本策略的 Pixi 着色器实现。首次更新到该补丁时，先完成上面的 WebGAL 冻结依赖安装和 `baseline:build`。播放器使用同一份受控运行时，不依赖 Studio 目录、作者资料库或独立游戏导出模板。

```powershell
npm.cmd run player:build
if ($LASTEXITCODE -ne 0) { throw 'Player build failed' }
# 将下行替换成上一步打印的 Player package 目录
$player = 'E:\路径\MakeNovel Player 构建号'
npm.cmd run player:verify -- "$player"
if ($LASTEXITCODE -ne 0) { throw 'Player verification failed' }
npm.cmd run player:installer -- -PackagePath "$player"
if ($LASTEXITCODE -ne 0) { throw 'Player installer build failed' }
pwsh -NoLogo -NoProfile -File integrations/game-pack-tests/Verify-Installer.ps1 -PackagePath "$player"
```

MSI 构建首次下载固定摘要的 WiX 工具，也可用 `-WixArchive '<本地 WiX 归档>'`。需 Windows 自带的 tar 和可用的 Windows Installer 校验服务。输出文件位于播放器目录旁，已有文件不会被覆盖。`Verify-Installer.ps1` 只用于刚构建的本地 MSI，读取安装表并在 `.scratch/player-installer` 下展开内嵌 CAB，逐项核对路径与文件摘要。生成和校验不执行安装。安装、文件关联、升级、卸载和卸载后重装续玩需另行验证。

作者可以直接使用菜单，或对已封存作品运行 `npm.cmd run game:pack -- '<作品目录>' '<新文件.mnpkg>'` 和 `npm.cmd run game:verify-pack -- '<文件.mnpkg>'`。输出请选择作品库外、支持硬链接的本地文件系统。命令行不会自动封存或覆盖文件。格式与兼容性见[作品包记录](evidence/GAME_PACKAGE_PLAYER.md)。

原生测试使用已有的 `playwright-core`，如不能从项目直接解析，将环境变量 `MAKENOVEL_PLAYWRIGHT_CORE` 指向其绝对目录。在空闲桌面运行 `npm.cmd run test:game-pack-native -- '<播放器目录>' '<Studio目录>'`。默认使用本机 4868 端口，可用 `MAKENOVEL_TEST_PORT` 改写。省略 Studio 目录只测播放器。测试在 `.scratch/game-pack-windows` 下独立建档，使用真实窗口，自动回答目录与封存对话框，未触碰注册表。最后将完整备份导入空白资料目录，验证恢复后重启、继续游戏、快速读档和对非入口页面的跳转限制。

## 自动化入口

下表名称按 `npm.cmd run <入口>` 执行；根源码往返实验使用 `npm.cmd test`。它们是选测目录，不要求每轮全跑，当前命令定义以 [package.json](../package.json) 为准。

| 范围 | 入口 |
| --- | --- |
| 作品包与书架 | `test:game-pack` 测试内容、损坏拒绝、范围读取和书架。Studio 菜单位于 `test:desktop`，播放器收据和安装定义位于 `test:desktop-packaging`。实际程序另跑 `test:game-pack-native`。 |
| 桌面、打包、会话和模板 | `test:desktop`、`test:desktop-packaging`、`test:multiwindow-preview`、`test:template-preview`、`test:player-shell`。本机装有锁定的 Studio Electron 时，用 `test:project-files-native` 核对导入、恢复和配音版的归档附件。 |
| 编辑器与输入 | `test:editor`、`test:documents`、`test:source-input`、`test:graph-input`、`test:author-input`、`test:identity`、`test:branch-authoring` |
| 作者工具、检查与控制流 | `test:author-tools`、`test:story-runner`、`test:short-story`、`test:integrated-story` |
| 游戏内 AI 自由分支 | `test:runtime-ai`，使用本机模拟接口验证协议、拒绝、条件和取消 |
| 演出编辑与配置 | `test:director`、`test:performance-presets`、`test:config-editor` |
| 存档与恢复 | `test:manifest`、`test:save-backup`、`test:save-compatibility`、`test:save-storage`、`test:save-initialization`、`test:runtime-restore`、`test:save-ui`、`test:save-import`、`test:save-import-ui`、`test:fault-recovery` |
| 玩家交互与资源生命周期 | `test:preview-notice`、`test:menu-lifecycle`、`test:perform-lifecycle`、`test:audio-lifecycle`、`test:stage-exit`、`test:resource-lifecycle`、`test:playback-modes`、`test:player-hotkey`、`test:flowchart-readiness`、`test:favorites`、`test:favorites-ui` |
| 导出/补丁夹具 | `test:export-integrity`、`test:patches`（夹具测试，不替代产品补丁独立重放） |
| 开发样片 | `test:stage-demo`、`test:director-demo`、`test:director-insertion-demo`、`test:director-navigation-demo`、`test:director-structure-demo`、`test:director-timing-demo`、`test:background-transition-demo`、`test:figure-transition-demo`、`test:animation-demo`、`test:playback-demo`、`test:player-library-demo`、`test:audio-acceptance` |

没有 npm 别名的保存预览入口是 `node integrations/scene-preview-tests/run-tests.mjs`。`test:documents` 已串行包含 `node integrations/scene-document-tests/run-tests.mjs` 与 `run-message-tests.mjs`，不要再重复计数。`test:author-tools` 的 API/CLI 文件与全量后端创建 spec 可能重叠，按实际测试文件核对唯一集合。

后端使用 `node integrations/terre-tests/run.cjs --no-cache`（等同 `test:editor`）；它转换真实 ESM 依赖并保留原断言，不 mock 文件系统/业务模块或升级锁文件。前提是 Terre 依赖及共享协议已构建。上游 `Invoke-Upstream.ps1 -Target WebGAL_Terre -Action Test` 保留作 CJS/ESM 失败复现，不作为当前兼容回归入口，见[测试适配](../integrations/terre-tests/README.md)。

针对保存事务的精确后端子集与真实 Electron 存储测试：

```powershell
node integrations/terre-tests/run.cjs --no-cache --runTestsByPath src/Modules/webgal-fs/text-file-transaction.spec.ts src/Modules/webgal-fs/text-snapshot-api.spec.ts src/Modules/scene-document/scene-write-validation.spec.ts
npm.cmd run test:save-import-native -- --runtime=studio
npm.cmd run test:save-import-native -- --runtime=player
```

三条分别留日志并检查退出码，不把后两条当作产品 GUI 导入测试。`test:runtime-restore` 中存储/网络/渲染替身、真实 IndexedDB/Web Locks 测试和独立游戏重启是不同证据层。单独 `transaction-recovery.test.mjs` 已由 `test:fault-recovery` 覆盖，数字音频样片断言已由 `test:audio-acceptance` 覆盖。

需要机器可读后端结果时，使用本批新路径而非覆盖旧轮次：

```powershell
$testReportDir = Join-Path (Get-Location).Path ('docs/evidence/local/check-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
$null = New-Item -ItemType Directory -Path $testReportDir
$testReportPath = Join-Path $testReportDir 'terre-backend.json'
node integrations/terre-tests/run.cjs --no-cache --json --outputFile $testReportPath
if ($LASTEXITCODE -ne 0) { throw 'Terre tests failed; retain the report' }
```

输入与图形 runner 加载生产模块，但 React/Monaco/网络边界使用替身，须另做真实候选输入、焦点、撤销和渲染验收。`runStory` 是生产控制流的有界执行，检查报告的 status/reason/省略项；CLI exit 0 也可能是 blocked 或 limit-reached，详见[路线契约](../integrations/story-runner/README.md)。

## 补丁独立重放与包核验

产品补丁独立重放使用实际 manifest 数量和新的输出名；以下示例目标为 WebGAL，Terre 改用 `WebGAL_Terre` 与 `patches/terre/manifest.json`：

```powershell
$replayManifest = Get-Content -LiteralPath 'patches/webgal/manifest.json' -Raw | ConvertFrom-Json
$replayCount = @($replayManifest.patches).Count
$replayEvidence = 'docs/evidence/local/patch-replay/runtime-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff') + '.json'
pwsh -NoLogo -NoProfile -File integrations/patch-tests/Test-RuntimePatchReplay.ps1 -Target WebGAL -ExpectedPatchCount $replayCount -EvidencePath $replayEvidence
if ($LASTEXITCODE -ne 0) { throw 'Independent replay failed' }
```

脚本在新的 `.scratch` clone 核验锁定来源、完整树一致、逆序恢复和 index 保持；不修改开发 vendor。历史命令中的补丁数与输出目录只属于当轮，不能照搬为当前通过证明。

对本次新包执行 `npm.cmd run desktop:verify -- -PackagePath '<本次Studio完整目录>'`。游戏使用 `pwsh -NoLogo -NoProfile -File integrations/windows-export/Verify-Package.ps1 -PackagePath '<本次游戏完整目录>'`；封存可用 `npm.cmd run game:seal -- -GamePath '<作品目录>' -Action Verify`，等价底层入口为 `node integrations/game-manifest/cli.mjs verify --game '<作品目录>'`。

首次启动前记录包/来源/作者基线，退出后比较文件集合、大小和摘要。Studio 和游戏的完整目录都须保留；GUI 导出、`npm.cmd run game:export -- -GamePath '<作品目录>' -OutputName '<新的输出名>'`、ZIP 及解压副本分别核对契约，不把 ZIP 独有的启动说明误要求到原导出目录。输出已存在或回执不明时先只读核实，不重放一次性创建/提交/解压助手。

## 启动、服务与原生验证

开发服务的启动/验证/停止入口为：

```powershell
pwsh -NoLogo -NoProfile -File scripts/Start-Editor.ps1 -Background
node integrations/terre-launcher/verify-editor.mjs
pwsh -NoLogo -NoProfile -File scripts/Start-Editor.ps1 -Stop
```

逐步检查退出码。默认 `http://127.0.0.1:3001`，`-Port 3011` 可选择空闲端口；作者数据在 `.local/editor-profile/`，状态与日志在 `.local/editor-runtime/`。停止时核对 PID、启动时间、进程名和入口，不依赖旧 PID。Studio 的资料库/profile/origin 按[交接](HANDOFF.md)确认，不把默认资料库当作历史作品丢失。

HTTP 与两个 WebSocket gateway 共用 loopback listener 并检查 Host、Origin/Referer、Fetch Metadata；CLI 请求使用实际 Origin，PowerShell 请求同时用 `-NoProxy`。这防止网页驱动本机接口，不认证可伪造请求头的本地进程。具体规则见[启动器](../integrations/terre-launcher/README.md)。上游 runtime 的 build/test/preview 可分别通过 `baseline:build`、`baseline:test`、`baseline:preview` 复现；浏览器预览不是最终交付。

新样片只创建不存在的输出目录。例如 `npm.cmd run demo:director -- --output .local/editor-profile/games/<新的目录>` 或 `demo:director-insertion`；其余生成器见 package.json 与各 integrations README。原稿、旧玩家数据、失败包和保全基线均不覆盖。

原生验收按本次修改选取真实任务：图形/源码保存与人机接力、多作品归属、模板首次响应、代表性演出、封存/导出/解压后独立运行。独立性检查须记录 Studio/服务关闭、实际启动入口与 profile；不能只靠发现窗口或文件存在。

## 尚需扩展的验证

- 保存预览的源码模式与断线竞态、更多模板组件、全部预设与站位。配置草稿已在同一 profile 下验证编辑窗口异常结束、Studio 重启和冲突恢复，物理断电与存储故障另需覆盖。[配置恢复记录](evidence/ROUND38_CONFIG_AND_MEDIA.md)
- 嵌套 callScene/return、局部变量、普通槽/手动快档/自动继续、多槽与并发导入；底部 `saves0` 和标题 `saves-fast` 分开验证。
- 更多真实 IME 与焦点/快捷键组合，真实音频设备和听感，复杂演出/历史/收藏/流程图及资源故障。
- 干净机器、普通用户、全机断网、DPI/全屏、存储权限/容量、写入中强杀、大素材 hash 成本及正式许可/签名/安装交付。
- 已验证首个[自由分支样片](evidence/ROUND34_RUNTIME_AI_BRANCH.md)的两层职责、歧义出口、非法或过期响应、输入保留、存档恢复和调试。真实模型服务与作者语义案例待测。

当前缺口见[已知问题](KNOWN_ISSUES.md)，执行顺序见[路线图](PROJECT_REVIEW_AND_ROADMAP.md)。历史结果和失败诊断统一由[证据索引](evidence/README.md)进入，不在本页重复累计。
