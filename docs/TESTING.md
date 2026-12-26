# 测试入口与证据

更新于 2026-12-23，开发版本 `0.0.35`。本页维护测试入口、构建顺序和证据解释。逐轮完整结果见[历史证据索引](evidence/README.md)，当前产物见[交接](HANDOFF.md)。

## 如何选测

日常回归用 `npm.cmd run test:quick`，跨模块变化用 `npm.cmd run test:full`，候选交付用 [`test:windows`](#统一回归入口)。也可按风险选择[单项入口](#自动化入口)与原生场景。复用结果时核对受测版本和覆盖范围。

- 判断脚本结果时检查退出码和实际输出，区分通过、失败、跳过和未执行。补测替换原结果，同一用例只计一次。
- 构建和文件校验说明产物的来源与完整性。编辑、预览和游玩体验看实际程序窗口。输入法、听感和异常恢复分别说明使用的输入、设备与故障场景。

近期记录见 [模板、资源与玩家菜单](evidence/TEMPLATES_0035.md)、[0.0.35 创作、发布与恢复](evidence/STUDIO_PLAYER_0035.md)、[双作品交接](evidence/AUTHOR_HANDOFF_0035.md)、[0.0.34 舞台、素材与交付](evidence/STUDIO_PLAYER_0034.md)、[0.0.33 创作、帮助与退出存档](evidence/STUDIO_PLAYER_0033.md)、[0.0.32 作品包与独立播放器](evidence/GAME_PACKAGE_PLAYER.md)、[Windows 导出与交付](evidence/REVIEW_WINDOWS_DELIVERY.md)。早期的模板、预设和 ZIP 验证见[第三十一轮报告](evidence/ROUND31_TEMPLATE_PRESETS_AND_DELIVERY.md)。

### 并行测试的共享资源

| 共享资源 | 处理方式 |
| --- | --- |
| `.scratch/author-tools` 和 `.scratch/story-runner` | 冷编译可能抢写缓存。遇到冲突时可用 `node --test --test-concurrency=1 integrations/author-tools/*.test.mjs`，路线测试对应 `integrations/story-runner/*.test.mjs`。 |
| `.scratch/scene-document-tests` | `test:documents` 已按顺序调用两个共用目录的入口。 |
| `packages/parser/build`、Terre 共享协议产物 | 重建期间文件会被替换。将依赖它们的测试放到独立工作树或等构建完成。 |
| `.scratch/windows-export/upstream-shell`、服务端口、玩家和作者资料目录、桌面焦点 | 给并行任务分配独立资源，无法隔离的操作错开执行。 |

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

完整构建时，关闭占用这份构建输出的 Studio 窗口，用 `npm.cmd run editor:stop` 停止对应的开发服务。构建链如下。

```powershell
npm.cmd run baseline:build
if ($LASTEXITCODE -ne 0) { throw 'Runtime build failed' }
npm.cmd run editor:build
if ($LASTEXITCODE -ne 0) { throw 'Editor build failed' }
npm.cmd run desktop:build
if ($LASTEXITCODE -ne 0) { throw 'Studio build failed' }
```

- Runtime 构建核验锁定来源、补丁及非 game 产物摘要，写入 `.local/runtime-sync/runtime-build.json`。编辑器先核对收据，再串行构建前后端。后端保留上游 `prebuild` 清理编译目录的步骤，避免过期 JS、类型声明和增量缓存进入成品。跳过上游重装引擎的命令，仅由 `Sync-Runtime` 同步已核实的引擎。收据缺失、过期或产物有变时停止同步。
- 模板同步保留 game 与非管理文件，不遍历或改写作者作品。普通作品若无自带 index.html，会使用共享模板；更新因此影响其实际引擎。自带入口/衍生引擎需单独验证。
- Terre 前后端共用构建目录。`npm.cmd run editor:build` 编译协议和编辑器服务，使用已核对的本机 WebGAL 产物。同步前逐项比较，内容与回执都相同时不会重写共享模板。运行时源码或产物改变时先执行 `npm.cmd run baseline:build`。只核查同步状态可运行 `pwsh -NoLogo -NoProfile -File scripts/Sync-Runtime.ps1 -Action Check`。
- Runtime 重建会删除并重新生成 `packages/parser/build`。这时在同一目录封存、生成样片或运行依赖解析器的测试，可能触发 `PARSER_UNAVAILABLE`。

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

安装包用 NSIS 3.13 构建，首次下载固定摘要的工具，也可用 `-NsisArchive '<本地归档>'`。不需要 GCC。压缩约需数分钟。输出为播放器目录旁的同名 `-setup.exe`，已有文件不会被覆盖。`Verify-Installer.ps1` 用 `/EXTRACT="<目录>"` 让安装包只解压到 `.scratch/player-installer`，再逐文件核对，不安装、不改注册表。

`npm.cmd run player:test-install` 用两个小型测试播放器真实安装到当前账户，约需 15 秒。覆盖自选目录、程序占用、替换失败还原、中途被结束后续装、降级、同版修复、换目录、免安装目录和卸载，结束后清除登记。已安装 Player 时拒绝运行。可传入另一个磁盘上的目录。它会改动安装状态，因此不在 `test:windows` 内。静默安装用 `/S`，指定目录用 `/D=路径`，须放在最后且不加引号。退出码 0 为成功，2 为失败，3 为拒绝。

作者可以直接使用菜单，或对已封存作品运行 `npm.cmd run game:pack -- '<作品目录>' '<新文件.mnpkg>'` 和 `npm.cmd run game:verify-pack -- '<文件.mnpkg>'`。输出请选择作品库外、支持硬链接的本地文件系统。命令行不会自动封存或覆盖文件。格式与兼容性见[作品包记录](evidence/GAME_PACKAGE_PLAYER.md)。

原生测试使用已有的 `playwright-core`，如不能从项目直接解析，将环境变量 `MAKENOVEL_PLAYWRIGHT_CORE` 指向其绝对目录。1.56.1 可用。1.66.1 读不到导出游戏（Electron 29）的主进程，会误报失败。在空闲桌面运行 `npm.cmd run test:game-pack-native -- '<播放器目录>' '<Studio目录>'`。默认使用本机 4868 端口，可用 `MAKENOVEL_TEST_PORT` 改写。省略 Studio 目录只测播放器。测试在 `.scratch/game-pack-windows` 下独立建档，使用真实窗口，自动回答目录与封存对话框，未触碰注册表。最后将完整备份导入空白资料目录，验证恢复后重启、继续游戏、快速读档和对非入口页面的跳转限制。

### 校验并生成免安装交付包

传入 Studio 或 Player 的完整构建目录。以下操作先核对源目录，生成 ZIP，解压至全新的 `.scratch/delivery` 目录，重新核对收据和逐文件摘要。只有全部通过才将 ZIP、使用说明、`核对文件.html` 和 `SHA256SUMS.txt` 放入独立的 `.local/studio-delivery/` 或 `.local/player-delivery/` 子目录。命令输出的 `extracted` 指向可直接进行实机复验的解压副本。

```powershell
npm.cmd run delivery:build -- -PackagePath "$studio" -CheckGuides
if ($LASTEXITCODE -ne 0) { throw 'Studio ZIP verification failed' }
npm.cmd run delivery:build -- -PackagePath "$player" -CheckGuides -IncludeInstaller
if ($LASTEXITCODE -ne 0) { throw 'Player delivery verification failed' }
npm.cmd run delivery:build -- -PackagePath "$studio" -WithPlayerPath "$player" -CheckGuides
if ($LASTEXITCODE -ne 0) { throw 'Suite ZIP verification failed' }
```

最后一条命令在 `.local/suite-delivery/` 下生成一份配套 ZIP。解压出的 `MakeNovel-版本号` 内含 Studio、Player 两个程序目录和`MakeNovel 套件说明.txt`。程序与资料分开保存，移动套件不迁移作品和玩家数据。套件不含安装器。

收件人可用本地浏览器打开同批的 `核对文件.html`，选择或拖入一份 ZIP 或安装程序。核对页只读本机文件，按大小和每 8 MiB 的 SHA-256 核对，包括末尾不足一块的部分。改名副本显示匹配的原文件名。完整摘要可从页面展开或用 `Get-FileHash -LiteralPath '文件路径' -Algorithm SHA256` 与 `SHA256SUMS.txt` 对照。结果只适用于这份清单，无法证明发布者身份。

`npm.cmd run test:desktop-packaging` 从不可压缩的测试文件构造跨块 ZIP，用 Node.js 独立比对生成的清单。`npm.cmd run test:delivery-check` 已接入 `test:windows`，在离线浏览器验证同大小且前缀相同的两份文件、内容损坏、取消与替换、改名、名称与内容冲突、键盘操作、窄窗及不支持摘要计算时的提示。还会选择游戏目录，检查缺少 DLL、归档被改动、多出文件、选错层级和空文件。禁用脚本后仍可展开完整摘要。验收实际交付时还应分别选择本批次 ZIP 和安装程序，确认结果与完整摘要一致。

该组还在离线浏览器中模拟发布接口。Windows 目录返回 `EPERM` 或 ZIP 的试玩目录返回 `EACCES` 时，检查默认隐藏路径、键盘焦点和重新检查。诊断摘要用两种时区核对本地时间，测试复制成功和剪贴板不可用两种情况。不得复制作品名、任意素材名或原始路径。只有错误文案、单独生成 ZIP 和普通写入错误都不能触发目录复制的恢复操作。检查成功后需重新选择署名和试玩目录并再次确认发布。

先逐文件验证两个程序，再[比对](../scripts/desktop/check-pair.mjs)产品版本、Electron 主程序、引擎源码与补丁摘要、实际引擎文件、解析器、作品包读取器和帮助。Player 省略浏览器使用的 Service Worker。Studio 在构建时记录同批 Player 文件路径和内容的总摘要。生成套件时检查该摘要，发布页试开时再从实际程序目录计算一次。解压时重新验证两份收据、全部文件和说明。用 `extracted` 下的两个子目录执行 `studio-blank-native`，串联新建、发布和收件试玩。测试给配套程序附加隔离的玩家目录和断网代理，验证已经打开的书架能收到同一作品包。单独版测试只截获系统关联请求，避免写入个人资料。Studio 的收据用 `@node/node.exe` 和 `@node/LICENSE` 表示本机构建用的 Node.js 发行文件，保留版本与 SHA-256。

`-CheckGuides` 在打包前和解压后核对当前源码中的帮助。Studio 同时检查游戏模板中的帮助、两份工具说明和两处离线指南。仅在仓库中显示的段落不参与比较。复核历史版本时省略该开关，仍会校验原包收据。

可省略 `-IncludeInstaller` 单独制作免安装版。该开关仅适用于 Player，需要相邻的同名 `-setup.exe`。命令会先解压核对内嵌文件，复制后再次核对安装程序摘要。此过程不安装软件。

### 可选专项 · 大素材与快存

使用本版已验证的 Player 和完成引擎同步的 Studio 构建，按[性能记录](PERFORMANCE.md#交付版素材规模对照)在空闲 Windows 桌面执行。小样本和大样本使用相同的四句对白，分别生成隔离工程、作品包和独立游戏。测量会创建临时资料目录和独立游戏导出目录，不进入用户资料库。每次重启都检查快档与自动继续对应的不同位置。与构建和其他原生窗口测试错开执行。

```powershell
npm.cmd run benchmark:game-volume -- small "$player"
if ($LASTEXITCODE -ne 0) { throw 'Small game test failed' }
npm.cmd run benchmark:game-volume -- large "$player"
if ($LASTEXITCODE -ne 0) { throw 'Large game test failed' }
```

给任一条命令加 `--rapid` 可在相同素材规模下连读 25 句。每次手动快存后逐句核对八次推进，前两轮等待作品请求稳定，第三轮到达目标句后立即关窗。第四次从标题继续，自动进度应为 `VOLUME_024`，手动快档应为 `VOLUME_016`。以 `result.json` 中的实际点击数、推进耗时、`closeImmediately` 和重开位置为准。请求量按清单计数，包括重复读取，不等于物理磁盘流量。

独立游戏分开记录页面请求与主进程实际读取的归档条目。每次快存均比对文件列表，不能只看请求数。大样本普通模式在三轮计时后，临时替换隔离进程读到的一字节音频，检查报错路径和旧快档摘要。恢复读取后重试，结果记入 `integrity`。不改动归档或原始音频。

### 可选专项 · 双播放器退出存档与离线选项

AT-35、AT-36 使用[独立夹具](../integrations/game-pack-tests/progress-native.mjs)在真实 MakeNovel Player 和独立游戏中复验。先完成上述构建与模板同步，确认收据有效、磁盘支持硬链接、Windows 桌面空闲。使用本次 Player 完整目录和本地 `playwright-core` 的实际路径。脚本会在 `.scratch/close-windows` 新建作品、作品包和独立玩家资料，不使用作者工程或已有存档。`test:windows` 已自动导出并测试专用作品。单独复验可执行下列命令。

```powershell
$player = 'E:\路径\MakeNovel Player 构建号'
$env:MAKENOVEL_PLAYWRIGHT_CORE = 'E:\路径\node_modules\playwright-core'
npm.cmd run test:windows -- --only player-progress-native --player "$player"
if ($LASTEXITCODE -ne 0) { throw 'Inspect the run directory and retain the failure' }
```

核对打印的 `run-…/result.json` 中 `verified` 为真、`requests` 与 `errors` 为空，步骤同时含 `player` 和 `standalone`。分别检查以下场景。

1. **关闭与重试**　在 A 留下普通档与快档，在 B 注入自动存档配额失败。重复关窗只出一次提示。放弃本次进度应仍从 A 继续，恢复写入后重试应从 B 继续。
2. **离线选项**　核对隐藏和禁用条件，确认轻量包不显示模型输入，走固定路线到 C。重开后标题继续到 C，手动快档和普通档仍回到 A。
3. **恢复期间关窗**　在 A 导出备份，玩到 B 后恢复 A。确认后暂停最后一次版本核对，在标题页关窗应提示正在恢复。返回后能完成恢复。重启再从「本机副本」找回 B，核对取消、下载和重开继续。
4. **旧副本损坏**　在隔离资料中加入损坏的历史副本。完整导出应停止。仅导出当前版本后，核对本版数据与损坏前一致，文件不含历史副本。用这个文件恢复到 B，损坏副本仍在原处。
5. **独立进程退出**　重新打开游戏选项，读完上述副本立即关窗，用同一份测试资料连续执行四次。查看 `closes` 记录中的窗口关闭时间、进程退出时间和退出码，再核对续玩点 B。普通 Windows 导出应保留图形加速选项并解除强制进程内 GPU，实际设备状态见 `graphics`。[Steam 适用范围](../integrations/player-shell/README.md#关闭游戏窗口)
6. **返回标题时关窗**　在 A 记录快档与普通档。延迟真实清单请求，推进到 B 并返回标题，连续关窗两次。应只收到一次保存请求，窗口在写入期间不可操作。放开清单读取再启动，应从 B 继续，手动两档仍为 A。另测 B 写入失败时返回、再次关窗并重试，核对同一结果。

只测 Player 可执行 `npm.cmd run test:player-progress-native -- "$player"`。注入配额失败和限制测试进程联网的结果不能代替真实磁盘满、断电或整机断网验收。

### 可选专项 · 两层调用与多槽覆盖

单独复验 [K-56](KNOWN_ISSUES.md) 时，执行 `npm.cmd run test:windows -- --only player-calls-native --player "$player"`。只测免安装版可执行 `npm.cmd run test:player-progress-native -- "$player" --calls`。

[测试剧本](../integrations/game-pack-tests/nested-progress.mjs)在主场景、外层和内层使用同名变量。普通槽 1 保留外层 21，快档保留内层 31，普通槽 2 保留内层更新后的 32。只对第二个普通槽注入一次写入失败，确认旧档和其他手动槽的完整记录摘要没有变化。模拟故障不改动个人存档或实际磁盘配额。

在两层调用内的自由表达分支，外层同名变量不能影响选项。检查隐藏、禁用和可选项，离线时不提供自由输入。普通槽 1 重走原路线，结果为 53。读回内层快档，在选择时关窗并点「返回游戏」，改走另一条路线。返回值变为 33，重启后从内层继续，两层返回结果为 54。普通槽 2 仍为 32，读回后结果为 53。每次复查手动槽和快档摘要。

用同一作品导出完整备份，再增加第 3 档。在恢复确认页用额外的共享锁模拟另一窗口占用。第二次尝试在备份、删档和自动进度写入请求已成功、整个事务还未提交时主动中止。两次均需明确说明原因。逐次比对本版记录与本机副本摘要，确认没有部分写入。随后重试，检查第 3 档已移除，再从操作前副本找回并读档，核对两层返回。此处没有同时启动两个游戏进程。

### 可选专项 · 收藏批量整理和恢复

执行 `npm.cmd run test:windows -- --only player-favorites-native --player "$player"`，或用 `npm.cmd run test:player-progress-native -- "$player" --favorites` 单独测试 Player。新建的[专用作品](../integrations/game-pack-tests/favorite-progress.mjs)有 2001 句和一段测试音。先用界面收藏第一句，再按场景行号和当前版本标识在本次隔离资料中填入 1999 条，预留第二句用于测试超限保护。

核对满库时拒绝新增、键盘打开整理、历史翻页与排序、试听时切换筛选、取消移除、跨页移除 500 条及重启后保留的 1500 条。使用先前从菜单导出的完整备份恢复，再次重启后比对 2000 条内容，播放原始语音。在两种播放器中用写锁延迟收藏和取消收藏，分别在完成前后重开历史界面，核对操作与显示。在第 24 句取消收藏，保持写锁并关窗。观察到自动存档事务完成时窗口仍应等待。释放锁，重开回到第 24 句，逐条核对剩下的 1999 条收藏。音频测试观察真实播放器的解码、播放进度与停止状态，进程静音，听感需要另行验证。

同一套测试会在恢复后让测试语音返回 404 或改变一个字节，核对提示、原收藏和恢复正常后的重试。推进到第 25 句，先确认自动存档写入，观察摘要连续 1.5 秒保持不变，覆盖一次节流间隔。随后取消该句收藏，分别在等待写锁和数据库已提交时用 Electron `app.exit` 直接退出隔离的测试进程。重开后在标题页比对全部收藏和自动档摘要，再继续到第 25 句。正常关窗应等待写完，直接退出只检查已完成的写入。此处未模拟操作系统终止进程或机器断电。

### 可选专项 · 更新播放器后续玩同一部作品

使用两套已校验的 Player 目录和上一版 Studio，传入目录而非 EXE。设置 `MAKENOVEL_PLAYWRIGHT_CORE`。脚本在 `.scratch/game-pack-windows` 创建独立测试资料。

```powershell
npm.cmd run test:game-pack-native -- "$newPlayer" "$previousStudio" --upgrade-from "$previousPlayer"
if ($LASTEXITCODE -ne 0) { throw '请检查本次 result.json 中的失败位置' }
```

上一版 Studio 封存两份同版作品包，旧 Player 建立普通档、快档、自动继续与完整备份。新 Player 打开原书架，读取两个副本，随后在独立的全新资料目录恢复旧备份。最后复核备份字节和两个原包。版本号见 `result.json` 的 `upgrade`。只验证同一封存版本的数据兼容，不安装或卸载 Player，也不把旧进度迁往新稿。

### 可选专项 · 更新 Studio 后保留原作品

使用已校验的两版 Studio 和本机 `playwright-core`，传入完整目录路径。在新建的 `.scratch/studio-experience/run-…` 内依次启动两个版本，共用一份临时资料库和桌面配置。

```powershell
npm.cmd run test:studio-experience-native -- "$newStudio" --upgrade-from "$previousStudio"
if ($LASTEXITCODE -ne 0) { throw '请检查本次 Studio 跨版本测试的 result.json' }
```

[升级测试](../integrations/game-pack-tests/studio-upgrade.mjs)让旧版保存五个自定义分支字段。新版逐项回读，核对取消不写入，再从同一资料库新建另一作品，检查空白起点、独立作品识别码、素材和表单。另用新版随包的 Node 和作者工具，对照同一份临时资料库里的普通新作。在新作保存并重开后，复核原工程内每个文件的 SHA-256。报告的 `upgrade` 记录程序版本，`savedBefore` 与 `savedAfter` 记录原作品摘要。旧版 0.0.32 会尝试查询上游版本，测试使用不可达代理，单列旧版的 `previousUpdateChecks`。新版窗口若尝试外发请求则测试失败。

### 帮助页面布局与搜索

此项已接入 `test:windows`。可单独执行 `npm.cmd run test:help-layout`。如果 Node 无法直接解析 `playwright-core`，将 `MAKENOVEL_PLAYWRIGHT_CORE` 指向它的已安装目录。`MAKENOVEL_CHROMIUM` 可指定本地 Chromium 可执行文件的绝对路径。未指定时先查 Playwright 的浏览器，再查系统安装的 Edge。脚本不会下载浏览器。

[布局脚本](../integrations/game-pack-tests/help-layout.cjs)直接离线打开本机手册，覆盖 Studio、Player 和独立游戏的目录及全部主题（29、10、10）。检查六种窗口尺寸、主题、历史、搜索、快捷键、目录键盘交互、搜索组件故障、合成输入法事件和模拟剪贴板。截图、文件摘要与 `summary.json` 在 `docs/evidence/local/help-at41/run-…`。刻意阻断 `search.js` 时会有一次资源加载错误，目录应保持可用。真实输入法、实际剪贴板与 F1 桌面集成另行验证。

## 自动化入口

下表名称按 `npm.cmd run <入口>` 执行；根源码往返实验使用 `npm.cmd test`。命令定义以 [package.json](../package.json) 为准。

| 范围 | 入口 |
| --- | --- |
| 界面与离线帮助 | `test:desktop` 已含 `node --test desktop/help.test.cjs`，核对三种宿主的目录、快捷键、搜索、错误码、资源与离线边界。自动扫描应用源码与翻译中的已知示范剧情词，核对默认工程、空白输入和明暗主题下文字、按钮、焦点与控件边界的对比度。另用真实窗口核对各入口、中文输入、目录回退和关闭后返回原任务。 |
| 作品包与书架 | `test:game-pack` 测试内容、损坏拒绝、范围读取和书架。Studio 菜单位于 `test:desktop`，播放器收据和安装定义位于 `test:desktop-packaging`。实际程序另跑 `test:game-pack-native`。 |
| 桌面、打包、会话和模板 | `test:desktop`、`test:desktop-packaging`、`test:multiwindow-preview`、`test:template-preview`、`test:player-shell`。本机装有锁定的 Studio Electron 时，用 `test:project-files-native` 核对导入、恢复和配音版的归档附件。 |
| 编辑器与输入 | `test:editor`、`test:editor-e2e`、`test:documents`、`test:source-input`、`test:graph-input`、`test:author-input`、`test:identity`、`test:branch-authoring` |
| 作者工具、检查与控制流 | `test:author-tools`、`test:story-runner`、`test:short-story`、`test:integrated-story` |
| 互动分支与短对话 | `test:runtime-ai`、`test:branch-authoring` 检查作者配置、确认、拒绝、过期请求及取消。`test:runtime-ai-native` 走真实游戏窗口。可选的[本机模型评估](evidence/RUNTIME_AI_0035.md)另记模型、输入集、延迟和误判 |
| 演出编辑与配置 | `test:director`、`test:performance-presets`、`test:config-editor`、`test:voice-production`、`test:voiced-edition` |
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

后两条在 Electron 中验证存储层。产品界面导入另见[播放器原生测试](#作品包与-makenovel-player)。`test:runtime-restore` 中存储/网络/渲染替身、真实 IndexedDB/Web Locks 测试和独立游戏重启是不同证据层。单独 `transaction-recovery.test.mjs` 已由 `test:fault-recovery` 覆盖，数字音频样片断言已由 `test:audio-acceptance` 覆盖。

需要机器可读的后端结果时，可将报告写入独立目录。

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

<a id="计划中的统一回归入口"></a>

## 统一回归入口

**AT-38。** 根目录的 `npm.cmd test` 仍只跑 `experiments/source-roundtrip`。三个批量入口共用[套件清单](../scripts/regression/suites.mjs)。先用 `--list` 看覆盖范围或 `--check` 检查本机前提，两者均不启动测试、不写报告。预检只核对环境与文件是否就绪，构建来源和包内容要在实跑中核验。

| 命令 | 什么时候用 | 覆盖范围 |
| --- | --- | --- |
| `npm.cmd run test:quick` | 日常修改 | 入口自测、源码往返、身份与写回、基础分支、路线、封存、存档兼容与恢复、退出存档、离线选项、作品包、桌面命令和玩家外壳 |
| `npm.cmd run test:full` | 跨模块集成、迁移前后对照 | 包含 quick，加测前后端、作者工具、保存预览、演出、模拟服务、打包与故障恢复、补丁重放、构建收据、素材数量与容量上限和 Windows 输出格式。真实窗口另跑 windows |
| `npm.cmd run test:windows -- …` | 交付候选版 | 21 组。核验 Studio、Player、安装程序、作品包和独立游戏。检查两套 Electron 存储、练习与帮助、从空白工程创作和发布、图形编辑、模板切换与修复、JSON 和动画、流程图和鉴赏、存档并发与重置、网页试玩和静态站点存取、共享及自带引擎的 Windows 目录与 ZIP 互读、离线核对页、双播放器关窗、恢复、多层调用与收藏整理、互动分支及短对话。另列六类[人工验收](#计划中的-windows-验收) |

```powershell
npm.cmd run test:quick -- --list
npm.cmd run test:full -- --check
# 仅补测这三项，记录本次原因。逗号分隔的 ID 请放进同一对引号
npm.cmd run test:quick -- --only 'runtime-restore,player-shell,runtime-ai' --reason '修复退出存档与离线选项后复核'
```

准备好[依赖与构建](#安装补丁与构建)再实跑。各入口内部串行，避免同时改写解析器、共享协议、缓存、模板和构建目录。批量回归期间不要在同一工作树另开构建、回归或操作受测窗口。默认继续检查独立项，`--bail` 遇到首个未通过项停下。`--only` 按 ID 选测，可省略 `test:` 前缀，重复选项只执行一次。选测报告标为 `partial`。

Windows 使用刚构建的完整目录和文件。令 `$studio`、`$player` 分别指向两份程序目录，`$pack` 指向作品 `.mnpkg`，`$game` 指向 `.local/exports` 下的独立游戏目录。安装程序自动取 `$player` 旁同名的 `-setup.exe`，校验包含 `player:verify`，不会执行安装。若无法直接解析 `playwright-core`，请先设置 `MAKENOVEL_PLAYWRIGHT_CORE`。[帮助版面检查](#帮助页面布局与搜索)需本地 Chromium 或 Edge。预检有阻塞时整组不启动窗口。

```powershell
$candidates = @('--studio', $studio, '--player', $player, '--pack', $pack, '--game', $game)
npm.cmd run test:windows -- --check @candidates
if ($LASTEXITCODE -ne 0) { throw 'Windows prerequisites missing' }
npm.cmd run test:windows -- @candidates
if ($LASTEXITCODE -ne 0) { throw 'Windows automation incomplete or failed' }
```

仅验证 Player 目录可用 `--only player:verify --player "$player"`。只跑双端作品包流程可用 `--only game-pack-native --studio "$studio" --player "$player"`，会先核对两个程序目录，任一失败都不会启动该流程。真实安装、离线机器、中文输入与听感等人工项分别记录结果。

使用 `--only` 可单独核对下列流程。三者各自新建测试资料库。`studio-templates-native` 传入 `--studio`，后两组同时传入 `--studio` 和 `--player`。

| 选择器 | 验证内容 |
| --- | --- |
| `studio-templates-native` | 源码与属性编辑、字体和背景、差异审阅。移动源文件、单独编辑或写入中断后保护原件。从配置页选择更早的备份，查看 F1，恢复再撤回，逐文件核对 |
| `studio-json-native` | 动画和 JSON 文件、外部冲突、草稿、预览和封存。独立 Player 核对字体和动画路径 |
| `studio-flowchart-native` | 流程图编辑、节点显示策略、历史与语音、玩家菜单、存档冲突与重置。鉴赏语句在 Studio 编辑后封装，Player 和独立游戏核对音视频暂停、连续按方向键定位、恢复标题音乐、立即继续、重启及保存失败后重试 |

`test:studio-experience-native` 在隔离资料库从练习和空白项目开始。检查首次引导、F1、切换主题、键盘插入与删除、模拟输入法、命令素材导入、短对话空白字段和保存重开、配置与脚本草稿冲突、F6、带前文预览、路线定位和素材撤销。用 Tab 经过未编辑的输入框，保存和撤销应保持禁用。只改等待时长后逐字核对变量开关、注释和原换行。

- [窄窗功能区](../integrations/game-pack-tests/studio-ribbon.mjs)。`studio-blank-native` 先在十种窗口尺寸核对 33 个中文命令和按钮边界。按 Tab 走到最后，空格插入，撤销后检查文件未变。设置和配置页检查左右翻页，模拟深浅两种系统对比色。切到英文后，依次按 Tab 和 Shift+Tab 检查长标签与焦点框是否完整可见。切回中文再创作和发布。可在独立资料目录运行 `npm.cmd run test:studio-experience-native -- "$studio" --blank "$player"`。
- 轻量包和网页。实际取消和确认快捷导出、发布页的离线提示。展开交付说明，核对固定选项。两种入口对同一封存版本生成的包应逐字节一致。网页从编辑器功能区进入，核对清单后在隔离窗口试玩。
- [正式网页](../integrations/game-pack-tests/web-published.mjs)。用回环地址从带中文和特殊字符的子目录发布同一份文件。四次打开独立浏览器进程，共用测试数据目录。带完整预览参数进入时正常保存，使用 gzip 和原始文件。只在响应中改动一个字节，核对禁用续玩、自动档和快档的键与内容保持原样。恢复文件后分别用两份存档进入两个结局。检查无编辑器连接、外部请求和资源错误。
- 打包的 Studio 还需从发布页生成 Windows 目录和 ZIP，实际解压、核对文件、走到不同结局并重启。交换两份测试资料目录，确认双方都能继续对方的结局。比对轻量包、目录版和解压版的封存清单和作品文件，将结果写入 `delivery`。开发模式缺少成品外壳时不覆盖这个流程。
- [读者核对](../integrations/game-pack-tests/reader-handoff.mjs)。分别为轻量包、Windows 目录和 ZIP 生成独立核对页，检查交付说明不含本机路径。退出 Studio 后，用离线浏览器选择作品包、署名、ZIP、实际游戏目录和解压目录。文件的分块结果应与本机独立计算的完整摘要相符，ZIP 解压目录还要包含 `开始游戏.txt`。测试重复生成、清单异常、目录变化和同名文件保护时，原文件均应保留。
- `npm.cmd run test:runtime-ai-native -- --fixture "$player"` 为互动分支、短对话和第二部短篇生成新工程。独立游戏连接本机模拟服务，检查建议、修改、确认与取消，离线包在 Player 中使用固定选项。脚本不需要在线服务或个人密钥。见[样片命令](../integrations/runtime-ai-demo/README.md)。

`test:studio-custom-native` 给临时作品的引擎入口加唯一标记。从快捷制包进入不兼容提示，再切换到 Windows ZIP。选定交付位置前，检查没有生成清单或成品。分别发布 ZIP 和 Windows 目录，核对两个归档内的引擎入口、所有作品文件和作者资料排除情况。逐项比较播放器文件、归档内容及原生模块的加载标记。两条打包路径的归档顺序可能不同，整包摘要单独记录。用目录版保存，再从 ZIP 解压版续玩。单独运行用 `npm.cmd run test:windows -- --only studio-custom-native --studio "$studio"`。

如果系统实际拒绝了 Studio 复制 Windows 文件，保留失败日志和目录。用 `npm.cmd run test:studio-experience-native -- "$studio" "$player" --check-copy-denial` 单独复核失败处理。此项要求从界面实际收到 `EPERM` 或 `EACCES`，检查提示与诊断，再从检查页单独生成 ZIP。在两个新目录解压、逐文件比对、分别走完两个结局并交换资料目录续玩。此项通过不能计为直接目录发布通过。默认 Windows 回归仍要求直接发布目录和勾选试玩目录的 ZIP 都成功。

若需独立核验 ZIP，可在上文的 `@candidates` 前加 `--studio-zip-only`。例如在 PowerShell 中运行下列命令。

```powershell
npm.cmd run test:windows -- --studio-zip-only --check @candidates
if ($LASTEXITCODE -ne 0) { throw 'Windows prerequisites missing' }
npm.cmd run test:windows -- --studio-zip-only @candidates
if ($LASTEXITCODE -ne 0) { throw 'ZIP checks incomplete or failed' }
```

这个选项保留原有前置条件。共享引擎和自带引擎分别只发 ZIP，独立解压两次，核对内容并跨目录续玩。流程图和鉴赏场景修复缺失文件后也从 ZIP 解压运行。其他入口不变。只复核这三组可加 `--only studio-experience-native,studio-flowchart-native,studio-custom-native`。三组原生脚本也可在末尾添加 `--zip-only`，共享引擎和流程图须传入配套 Player。

即使 21 组均通过，带 `--studio-zip-only` 的汇总仍标为 `selection: partial`、`studioZipOnly: true`，列出未核验的目录发布。三个场景名以 `-zip-only` 结尾，普通 Windows 回归不接受这些报告。两种入口均不更改防护或权限。

要稳定复现两次拒绝，可在 Windows 运行 `npm.cmd run test:studio-experience-native -- "$studio" "$player" --simulate-copy-denial`。需为一份 Studio 副本和测试产物预留空间。[测试工具](../integrations/game-pack-tests/copy-denial.mjs)复制完整 Studio，在校验后仅改动测试副本的发布入口。首次发布目录时模拟 `EPERM`，附带试玩目录时模拟 `EACCES`。核对作品内容、出错文件、诊断和未完成标识，再只生成 ZIP，解压两次并启动。结果中的 `scenario` 为 `simulated-copy-denial`。没有更改系统权限或防护设置，该结果单列。

`test:studio-blank-native` 关闭教程，从常规新建入口开始，经文件选择器导入三张素材，写对白、布置舞台、添加分支和预览两个结局。重启后核对发布页素材分组、定位、草稿保护与保存后的刷新。选中模拟 Player 子目录时应拦截写入，保留检查结果。重新选址后分别生成轻量包和仅 ZIP，在两个不同路径解压并交叉续玩。单独运行用 `npm.cmd run test:windows -- --only studio-blank-native --studio "$studio" --player "$player"`。这是自动回归。真人试用另按[计时任务卡](evidence/AT50_TRIAL.md)记录。

`test:studio-production-native` 复核校准、动作排序、等待衔接、时间轴回放、重新打开后追加动作、脏稿与过期方案保护、批量改名、目录移动、素材标签和撤销。用同一段演出在两处对白采样，对照局部回放、F6、独立游戏及轻量包。打包版从发布页单独生成 ZIP，核对没有附加目录或导出副本。验证独立解压、取消选目录、拒绝内容更改、恢复原文后核验并试玩。重启后在隔离项目中放入一个超限文件，检查仅凭移动记录能否撤销目录移动。移除测试文件并刷新后继续撤销前一批改名。

单独运行用 `npm.cmd run test:windows -- --only studio-production-native --studio "$studio" --player "$player"`。编辑器开发构建可运行 `npm.cmd run test:studio-experience-native -- --development --production`，省去成品导出与启动。

在空闲桌面可指定单次进程缩放，例如 `npm.cmd run test:studio-experience-native -- "$studio" --production "$player" --scale=1.75`。支持 `1`、`1.25`、`1.5`、`1.75` 和 `2`。逐档启动独立的 Electron 进程，记录截图时的设备像素比、内容区和所在显示器的工作区。仅限制脚本主动设置的编辑器和工作台尺寸。预览、独立游戏和 Player 按默认尺寸打开，检查两处对白，并用游戏内按钮进入和退出全屏，确认回到原窗口、对白没有推进。在测试用 F6 配置中写入旧版全屏偏好，重新打开预览后核对窗口模式和原值。Player 另在全屏下返回书架，重开并读回上一次对白，再切回窗口。每档重新生成作品和导出目录。结果见 `.scratch/studio-experience/run-…/result.json` 中的 `displays` 和 `fullscreen`。系统显示设置保持原样，真实跨屏仍需另测。

`npm.cmd run test:asset-volume` 单独核对[素材批量上限](../integrations/terre-tests/asset-volume.test.mjs)。需先构建编辑器，使用支持硬链接的本地文件系统，并为 512 MiB 素材和移动前备份留出空间。在隔离目录内用进程内 JSON 连接作者工具和已编译的服务端，不启动监听端口。

- 256 个 PNG 在同一场景中被引用 4,096 次，多一处即拒绝预览。
- 5 个 WAV 合计 512 MiB，其中 3 个各 128 MiB。分别给 128 MiB 和 64 MiB 的文件追加 1 字节，检查单文件和整批超限。目录和剧本未变，去掉测试字节后再继续。
- 两组都要能在上限提交，从新客户端取回记录并撤销。对照剧本字节、文件身份、目录和素材摘要。

`npm.cmd run test:release-formats` 调用已编译的 Terre 导出服务和 Studio 发布逻辑，用[小型测试模板](../integrations/terre-tests/release-formats.test.mjs)检查单独 ZIP、目录与附带试玩目录的 ZIP。覆盖旧检查失效、共享模板、自带引擎、原生库文件、ASAR 内容和私有记录排除。运行前需构建编辑器。模板中的启动文件只有测试文字，本组不启动程序。真实 DLL、启动与保护策略另由 Windows 回归验证。

在 Windows 测试成品时，只为受测程序保留系统目录的搜索路径，去掉开发机的 Node、包管理器及仓库定位变量。核对程序确实从传入目录启动。普通成品流程的临时作者库和独立游戏解压目录含中文、空格、`#`、`%` 和字面量 `%20`。随包作者工具先用 `doctor` 核对测试资料目录，确认 `workspace` 与已保存源码返回同一个工作区，再创建新的命令行工程。核对单独的标识、空白剧本、媒体目录、初始配置与通用动画。结果见 `cliCreation`。外部测试驱动仍需 Node.js、PowerShell 7 和 Playwright。此项无法替代干净 Windows 实机验收。

复核搬迁时，把两份免安装 ZIP 完整解压到新的同类路径，将解压后的完整程序目录分别赋给 `$studio` 和 `$player`。执行以下命令，查看 `.scratch/studio-experience/run-…/result.json` 的 `locations`、`steps`、`errors` 与 `external`。

```powershell
npm.cmd run test:studio-experience-native -- "$studio" "$player"
```

保存与互动测试都只导出新建的测试工程。`--game` 供独立游戏启动检查使用。保存故障验证需同时拿到 Player 和独立游戏的成功记录，且无外发请求。[退出与恢复](#可选专项--双播放器退出存档与离线选项)、[多层调用](#可选专项--两层调用与多槽覆盖)和[收藏](#可选专项--收藏批量整理和恢复)可以分别复验。互动测试需有独立游戏分支、独立游戏短对话、离线 Player 短对话和第二部作品四份报告，见结果中的 `evidenceFiles`。中途失败时保留已生成的报告位置，任一缺失、失败或场景不符均不能通过。

**读报告。** 每次实跑在 `docs/evidence/local/regression/<运行编号>/` 留下 `summary.json` 和分项日志。记录提交与改动状态、环境、输入摘要、命令、耗时和证据路径。日志会替换工作区、用户目录、临时目录和常见密钥字段，分享前仍需人工审查。保留首次失败，重跑时用 `--reason` 说明原因，同一项只计一次。用例数与包校验、重放及界面步骤分开统计。

拍摄 Studio 或玩家进度的测试窗口前，遇到最小化或内容区为零时，先等窗口还原，核对原生尺寸与页面尺寸。`result.json` 的 `restoredWindows` 记录还原过程。截图超时可在原页面可见且字体加载完后重试一次。`result.json` 的 `screenshotRetries` 列出重试的文件名。再次超时、页面已关闭或地址改变时，检查失败。断言、发布、写入和关窗动作均不随截图重试。

- 实跑退出码 `1` 表示失败，含用例未发现或缺少成功证据。`2` 表示条件不足、跳过或未执行、清单或参数异常。失败与阻塞同时发生时以失败为准。
- 退出码 `0` 表示所选自动项通过。Windows 报告仍标为 `manual-pending`，待人工项不计入通过数。清单或预检的 `0` 只表示该命令成功。
- 新增 npm 测试命令后把 ID、分组、前置条件和结果格式登记在[套件清单](../scripts/regression/suites.mjs)。清单检查会拒绝漏登、重复命令和直接重叠的 Node 测试文件。`npm.cmd run test:regression` 单独验证故意失败、缺条件、跳过、未发现用例和重复登记等路径。[迁移](PROJECT_REVIEW_AND_ROADMAP.md#引擎与编辑器分支维护)后需补充锁定提交与独立克隆校验，保留补丁版复现方式。

## 计划中的 Windows 验收

**AT-49，待执行。** 准备可还原的干净 Windows 环境和普通用户，记录系统版本、架构、屏幕、缩放、显卡、音频设备、安装方式、包摘要与防护状态。保持正常系统防护。作者机和接收方分开，接收方不装 Studio 或开发工具。全机断网和只限制一个进程的结果分开记录。

将[Windows 验收记录页](evidence/AT49_WINDOWS.html)单独复制到测试机。每个环境用一份新记录。先填版本和测试条件，展开对应的检查项，记录结果、证据编号或无法执行的原因。选择「记录异常」可单独保留每次报错的本地时间、文件名、错误码、实际观察到的防护记录和复测结果。区分未看见提示和查过日志仍未找到记录。时间可以修改。

页面只在当前标签内保留内容。选择「保存记录」下载 JSON，用「打开记录」续填。第 1 版的 21 项结果和异常记录可原样导入。新增的「独立游戏快速退出」默认为未测，重新保存的第 2 版 JSON 请用新版记录页打开。关页前请确认下载完成。「导出文本」供人工复核。请去除私人路径和身份信息，原始记录保留在本地。表格不读取系统状态，填写结果不会改变自动测试报告。

| 验收任务 | 操作 | 必须看见的结果 |
| --- | --- | --- |
| 首装与升级 | Player 当前用户安装程序首装，从开始菜单、双击 `.mnpkg`、拖放与 Ctrl+O 打开。再升级、卸载、重装。免安装版另验 | 记录文件关联与其他默认应用的变化。不同用户配置隔离，卸载保留作品与资料，重装打开原版可续玩 |
| 作者交付 | 从 Studio 在中文、空格、`#` 和 `%` 路径制作轻量包、完整目录及 ZIP，包含共享引擎与适用的自带引擎 | 按实际支持范围检查。遇到 DLL 复制失败时保留错误、包版本与防护记录，不能交付半成品。全程开启防护的成功记录单列 |
| 独立游戏快速退出 | 在标题页打开游戏选项并立即关窗，检查进程，连续重开四次 | 每次 `WebGAL.exe` 均退出，可再次启动并读取原进度。若有残留，记录时间、显卡和等待时长。另行核对普通槽、快档和继续 |
| 离线接收 | 关闭 Studio 与服务，另机断网，直接读包或完整解压后启动。改名、移动、重新定位、换版再回旧版 | 双结局可达，固定选项不请求网络，标题继续、普通槽、手动快档各自读回，旧版进度保留。不得把不同宿主的数据视作共享 |
| 写入异常 | 分别在 Player 与独立游戏注入受控写入失败、无回执和关闭竞态。用测试资料检查只读、空间不足、恢复副本及重开 | 逐项执行[退出结果表](DEVELOPMENT_PLAN.md#退出时确认进度)，注明模拟故障或真实环境。验证重试、返回、安全放弃、同版导入、旧请求失效 |
| 视觉与输入 | 首次教程关闭和重开、离线帮助、多作品、键盘和读屏、中文输入法、跨屏、100%–200% 缩放、全屏、音频切换 | 主操作可见，焦点与点击位置正确，无误推进。按[窗口尺寸](DESIGN_SYSTEM.md#实现顺序与验收)留图。数字音频进度和实际听感分别记录 |
| 大作品与来源 | 同设备对比冷启动、初次校验、重复打开、稳定点快存、场景重播和内存趋势 | 记录文件数、总量、最大素材、读取量与耗时。分别测 Player 的开包校验与独立游戏的文件核验。核对图标、版本、许可、签名状态和来源收据 |

首批用短篇定位失败，再用《雾线以北》副本覆盖四种固定选项组合、双结局与第三章读档。重开时核对实际位置、对白、变量和后续操作。大作品按[性能测量方案](PERFORMANCE.md#后续测量方案)单独比较。新增界面和教程需完成[新人任务](ONBOARDING_AND_HELP.md#半小时创作验证)。真实模型使用独立的[联网评估](RUNTIME_AI_DESIGN.md#自由表达实测计划)，不计入离线通过数。

[新人试用](evidence/AT50_TRIAL.md)可用独立的[观察页](evidence/AT50_OBSERVER.html)。测试页面时使用虚构编号，分别核对两个计时器、手工更正、超时继续、取消错误的结束操作、独立导出的文本与新页面空白状态。自动化只验证记录工具，不计入参与者结果。

## 尚需扩展的验证

- 保存预览的源码模式与断线竞态、更多模板组件、全部预设与站位。配置草稿已在同一 profile 下验证编辑窗口异常结束、Studio 重启和冲突恢复，物理断电与存储故障另需覆盖。[配置恢复记录](evidence/ROUND38_CONFIG_AND_MEDIA.md)
- 嵌套 `callScene` 已覆盖两层调用、同名局部变量、条件分支改选、两个普通槽、手动快档 `saves0`、自动继续 `saves-fast`、覆盖失败、逐层返回、恢复时锁冲突及事务中止。继续扩展更深调用、多进程并发导入和跨版本组合。
- 更多真实 IME 与焦点/快捷键组合，真实音频设备和听感，复杂演出/历史/收藏/流程图及资源故障。
- 干净机器、普通用户、全机断网、DPI/全屏、存储权限/容量、写入中强杀、大素材 hash 成本及正式许可/签名/安装交付。
- [自由分支样片](evidence/ROUND34_RUNTIME_AI_BRANCH.md)已补充[本机真实模型结果](evidence/RUNTIME_AI_0035.md)。独立复标、其他作者的样本和不同服务的语义表现仍待验证。

当前缺口见[已知问题](KNOWN_ISSUES.md)，执行顺序见[路线图](PROJECT_REVIEW_AND_ROADMAP.md)。历史结果和失败诊断统一由[证据索引](evidence/README.md)进入，不在本页重复累计。
