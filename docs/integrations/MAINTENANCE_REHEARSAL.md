# 两个维护分支的离线演练

用于 [AT-37 的源码迁移准备](../PROJECT_REVIEW_AND_ROADMAP.md#引擎与编辑器分支维护)。[演练脚本](../../scripts/maintenance/rehearse-forks.mjs)从本机已有的两个上游锁定点生成独立仓库、一补丁一提交的映射和回退证据。整个过程只允许 Git 使用本机文件传输，不连接 GitHub，不推送，不修改主仓指针、子模块或工作文件。

## 重放补丁与回退

在主仓根目录使用 Node.js 22 和 Git。两个 `vendor` 检出需保留锁定的 HEAD 和干净的暂存区，工作目录应已应用完整补丁链。演练期间暂停对这两个目录和补丁清单的写入。无需安装前端依赖。

```powershell
node scripts/maintenance/rehearse-forks.mjs
if ($LASTEXITCODE -ne 0) { throw '离线演练未通过，请检查本次报告。' }
```

脚本每次在 `.scratch/fork-rehearsal-*/` 新建独立目录，输出 `rehearsal.json` 的位置。目录内 `webgal.git` 和 `terre.git` 保留演练分支。脚本先用 `git pack-objects` 从本机提取锁定提交及它使用的树和文件，核对对象集合，再只将该分支写入本地 Git bundle。Git bundle 不记录浅克隆的起点，新克隆的空模板只含锁定提交的 `shallow` 文件。`webgal-clone` 和 `terre-clone` 从对应 bundle 全新克隆，检查对象连通性、分支历史和末端工作树后，以分离 HEAD 回到原始锁定点。各自的对象库独立，不依赖 `vendor` 提供对象。保留需要复核的报告和目录，重复运行会占用额外磁盘。

## 核对结果

- 仅采用 `status` 为 `passed` 的完整报告。核对主仓提交、`upstream.lock.json` 与 `.gitmodules` 的 SHA-256、两个上游 URL、子模块指针、补丁清单摘要、原始与最终 `yarn.lock` 字节摘要及 `bundleSha256`。构建时使用本轮 bundle。早期无 bundle 的报告需按当前脚本重新生成。
- 每个 `sources[].patches[]` 条目列出文件名、SHA-256、父提交、本次本地提交和源码树。提交使用固定的演练身份和从上游基准时间递增的时间戳。`untracked` 表示清单内补丁还没有纳入主仓 Git 跟踪，正式迁移前需要另行保存、审阅和登记这些文件。
- `sourceBefore` 和 `sourceAfter` 表示重放后与演练结束前两次核对通过的工作树。先比较所有非忽略新增文件与已登记新增路径，再按清单核对删除项、文件类型、模式和 Git 规范化内容。不会执行 `git add` 将本地未知内容写入演练对象库。遇到额外修改时保留原文件，检查差异，重新生成或修正相应清单后再重跑。
- `cloned.tree` 应等于末个补丁的 `tree`。按倒序逐条撤销补丁时，每步必须回到对应的上一个树。最终 `reversedTree`、`rollback.tree` 均应等于 `baseTree`。演练前后还会复查真实子模块索引、锁、补丁原始字节和兼容标识。演练提交号不会取代 `runtimeCompatibilityId`。

有别的 Git 进程刷新子模块索引，即使工作树内容没变，最终字节复核也会停止。确认无写入后重新执行。仅查看状态时可用 `git --no-optional-locks -C vendor/WebGAL status --short`。

## 在新克隆中离线构建

这一步需要 Windows、与已安装依赖 ABI 一致的 Node.js 22、Corepack 本地缓存中的 Yarn 1.22.22，以及两个工作区已有的完整依赖。预算至少数 GB 的临时空间。在 PowerShell 7 中依次运行下列命令。两个路径中的 `XXXXXX` 分别替换为上一阶段实际输出的目录后缀。

```powershell
$replay = '.scratch/fork-rehearsal-XXXXXX/rehearsal.json'
node scripts/maintenance/prepare-fork-build.mjs $replay
if ($LASTEXITCODE -ne 0) { throw '构建副本准备失败。' }

$inputs = '.scratch/clone-build-XXXXXX/clone-inputs.json'
node scripts/maintenance/link-fork-workspaces.mjs $inputs
if ($LASTEXITCODE -ne 0) { throw '未完成 Yarn 工作区联接。' }

node scripts/maintenance/rebuild-forks.mjs $inputs
if ($LASTEXITCODE -ne 0) { throw '查看本次 attempt 目录的日志和 build.json。' }
```

1. [准备脚本](../../scripts/maintenance/prepare-fork-build.mjs)复查补丁、锁、来源和兼容标识，再从 bundle 克隆到另一对新目录。它从已安装的 `node_modules` 按字节复制普通文件，排除常用编译缓存、任何外部链接和未知工作区，记录依赖清单及文件摘要。脚本不会从原检出复制 `dist`、模板、作品或用户配置。要沿用上轮独立依赖，在准备命令后加 `--dependencies-from .scratch/clone-build-上轮后缀/clone-inputs.json`。此时还会验证锁、所有工作区 `package.json`、工具版本和依赖摘要，一旦不符即停止。
2. [联接脚本](../../scripts/maintenance/link-fork-workspaces.mjs)只建立七个同一克隆内的 Yarn 工作区目录联接。Windows 若拒绝创建目录联接，准备好的普通文件仍保留。检查权限后可单独重试此步骤。脚本拒绝覆盖现有文件或把工作区连回原检出。
3. [构建脚本](../../scripts/maintenance/rebuild-forks.mjs)重新计算独立副本的文件摘要，检查工作区联接、Git 末端和构建目录为空，再用本地 Yarn 的离线模式构建解析器、引擎、翻译目录、预览协议、前端和后端。它只把新引擎写入克隆内的模板，保留同步前产物，验证模板 `game/` 字节与受管引擎文件。每轮日志、对照收据和 `build.json` 位于 `clone-build-*/attempt-*/`。如果已有输出，应另建一对克隆再跑。

脚本将本轮用户目录、缓存和临时目录设在 `.scratch`。子进程只收到构建需要的环境变量。[Node 防护脚本](../../scripts/maintenance/offline-build-guard.cjs)拦截常见的联网调用和工作目录外的写入，允许 `tsx` 使用本次临时目录对应的本地进程管道。它不能替代对原生工具的操作系统级隔离。只对已经审阅的源码和依赖执行构建。

## 如何读构建记录

- `clone-inputs.json` 记录本次重放收据 SHA-256、两份提交和树、工具版本、依赖内容摘要与联接目标。`build.json` 记录输入收据摘要、每个子命令的时间和退出码、输出逐文件摘要、模板前后核对与本机已有收据的对照。
- `status: passed` 表示两个克隆独立编译成功，模板核对通过，克隆内 Git 工作树干净。逐字节相同性由 `reference.runtime.outputs.exact` 和 `reference.editor.outputs.exact` 单独表示。本机缺少 `.local/runtime-sync/*-build.json` 时对应的对照项会缺席。
- `inputs.lineEndingsOnly` 只列出核对过两侧 UTF-8 文件、除 CRLF 与 LF 外逐字相同的源文件。`outputs.buildTimeOnly` 只在差异恰好涉及入口脚本、其 gzip 及 HTML 引用，两个 gzip 均解压为对应原件，且两个脚本只差一次构建期间生成的时间戳时才会出现。没有这个字段的差异要单独复核。原始 SHA-256 和文件名单始终保留。

### 按已有构建清单严格核对

若本机已有当前版本的运行时和编辑器构建清单，可在上面最后一步改用 `node scripts/maintenance/rebuild-forks.mjs $inputs --require-match`。需在两份新克隆还未构建时选择这个选项。两份清单缺一、运行时补丁摘要不符、引擎文件不同或编辑器出现未经验证的差异，命令均返回非零退出码。编译完成后拒绝的差异留在 `build.json` 中，报告含 `requireMatch: true`。只允许已核实的输入换行差异、入口脚本内的一处构建时间及其对应的压缩副本与 HTML 引用变化。原始文件与摘要保留。省略选项时仍可在没有对照清单的机器上验证独立构建。

需要单独验证工具时运行 `node --test scripts/maintenance/*.test.mjs`。合成夹具在 `.scratch` 构造两个小仓库，覆盖二进制、中文路径、重叠修改、未跟踪补丁、忽略文件、来源异常、独立克隆、回退、目录联接边界、构建隔离和对照规则。

## 0.0.35 的本机记录

### 2026-12-23 · RC26

第 55 份引擎补丁修复了[音视频定位](../evidence/TEMPLATES_0035.md#暂停后定位与连续按键)。`1940-rehearse` 从上游重放 WebGAL 55 份、Terre 80 份补丁，核对独立克隆，反向撤销后均回到上游基线。WebGAL 末端源码树为 `d2ff9ee6460739d7cead4ced857e3f52bc844ab2`，Terre 仍是 `7d212d539390c706fea004454771a2dececbc685`。存档兼容标识未变。

`1941-clone` 和 `1942-link` 复用本机的 201,283 份依赖文件，重建 7 个工作区链接。`1943-strict` 使用 `--require-match` 离线构建。解析器输出 51 份，引擎 26 份全部逐字节一致。共享模板的作品文件未变。编辑器 512 项输入中 15 项仅差换行，其余完全一致。345 份输出中 342 份完全一致，差异仅涉及构建时间、引用和归档。

`1944-compare` 核对打包版 Studio 的 337 个前后端文件，均与开发目录构建一致。独立重建的主脚本比较 3,661,093 个词法单元，仅构建时间不同。归一化后的 SHA-256 为 `d85294104cc4931bf914c9f1aeae5706043b60eec052f05e88b8d2a57e77c8e9`。

本机报告为 `.scratch/fork-rehearsal-AMrm3o/rehearsal.json`、`.scratch/clone-build-6L8PUx/clone-inputs.json`、`.scratch/clone-build-6L8PUx/attempt-DhtnQE/build.json`。日志在 `docs/evidence/local/delivery-0035/`。

### 2026-12-23 · RC25

补丁 `0080` 更新编辑器功能区、键盘导航、系统对比色和多语言文案。`1838-rehearse` 用锁定的上游提交重新应用全部补丁，核对开发目录、最后提交与独立克隆，再逐份倒序撤销。两边均回到上游原始树。没有修改子模块指针或存档兼容标识。

| 对象 | 补丁 | 末端源码树 | 离线依赖文件 | 受管产物逐字节一致 |
| --- | ---: | --- | ---: | ---: |
| WebGAL | 54 | `3e0ed2435c4fa46783e87c4ab0ae1a6f3e272734` | 47,251 | 26 / 26 |
| WebGAL_Terre | 80 | `7d212d539390c706fea004454771a2dececbc685` | 154,032 | 342 / 345 |

在 Windows x64 上使用 Node.js 22.17.0、Yarn 1.22.22。`1839-clone` 和 `1840-link` 核对并复用本机依赖副本，随后执行 `1841-strict` 的 `--require-match`。引擎模板中的 `game/` 保持原样。解析器另有 51 个文件。编辑器输入中 497 个逐字节一致，另 15 个只差换行。输出差异限于构建时间及其关联的压缩包与首页引用。

`1842-compare` 核对 Studio 内的收据和 337 个前后端文件，均与开发目录构建一致。独立构建的主脚本经 Acorn 8.15.0 比对 3,661,093 个词法单元，唯一差异为构建时间。归一化后的 SHA-256 为 `d85294104cc4931bf914c9f1aeae5706043b60eec052f05e88b8d2a57e77c8e9`。完整桌面打包和实机验证使用开发目录的构建。

本机报告为 `.scratch/fork-rehearsal-TpgUJl/rehearsal.json`、`.scratch/clone-build-FyxcsL/clone-inputs.json`、`.scratch/clone-build-FyxcsL/attempt-A6XghU/build.json`。日志在 `docs/evidence/local/delivery-0035/`。

### 2026-12-22 · RC24

Windows x64，Node.js 22.17.0，Yarn 1.22.22。两次独立克隆都回到预期源码树。倒序撤销时，每一步均还原到上一个树，最终回到锁定的上游版本。项目中的子模块指针和存档兼容标识未变。

| 对象 | 补丁 | 末端源码树 | 复制的依赖文件 | 受管产物逐字节一致 |
| --- | ---: | --- | ---: | ---: |
| WebGAL | 54 | `3e0ed2435c4fa46783e87c4ab0ae1a6f3e272734` | 47,251 | 26 / 26 |
| WebGAL_Terre | 79 | `7ec442604c63bd37d260bcfa5d68303eb466a7c8` | 154,032 | 342 / 345 |

先前的 `1711-clone` 检出旧依赖副本与本版工作区清单不一致。重新复制依赖后，`1716-strict` 拒绝了前端构建时间以外的差异。直接运行 Nest 时跳过了上游 `prebuild`，旧的增量缓存改变了五份类型声明中联合类型的顺序和一份编译缓存。受控构建现先运行后端 `prebuild`，再同步预览协议并编译，仍由 `Sync-Runtime` 负责引擎模板。没有放宽对比规则。修复后 `1723-strict` 通过。

加入第 79 份编辑器补丁后，`1731-rehearse` 至 `1734-strict` 重做重放、准备、联接和 `--require-match`。复用经核对的本版离线依赖副本，共 7 个工作区联接。引擎 26 个文件全部匹配，解析器另有 51 个文件，模板中的 `game/` 不变。编辑器 512 个输入中，497 个逐字节一致，15 个只有换行差异。输出只有脚本内构建时间、相应 gzip 和首页引用不同。归一化时间后，主脚本 SHA-256 为 `c76de7a77a5fe63abc14e4d6c60bd7fd48694a2789b40df2247ddf5e755663f2`。

`1742-compare` 对照 Studio 内的构建收据和 337 个前后端文件，均与主工作树的构建一致。Acorn 8.15.0 比较两次构建的主脚本，共 3,660,067 个词法单元，只有时间数值不同。未在独立克隆中制作桌面包。

本机报告为 `.scratch/fork-rehearsal-rtNZfc/rehearsal.json`、`.scratch/clone-build-x6ore5/clone-inputs.json` 和 `.scratch/clone-build-x6ore5/attempt-DVXs3h/build.json`。原始日志在 `docs/evidence/local/delivery-0035/`。

### 2026-12-19 · 早期构建

2026-12-19 在 Windows x64、Node.js 22.17.0 和 Yarn 1.22.22 下，分别在两个临时仓库逐条应用补丁，再逐条倒序回退。新克隆的树与补丁链末端一致，两个回退结果均回到锁定的起始树。实际工程的子模块指针和存档兼容标识未变。

| 对象 | 份数 | 末端源码树 | 依赖副本文件数 | 受管产物逐字节一致 |
| --- | ---: | --- | ---: | ---: |
| WebGAL | 46 | `2a6e168e8e762ad1ea1e2fe964d1efdc887e6b58` | 47,251 | 26 / 26 |
| WebGAL_Terre | 72 | `e8c1b83da8300ad3b5891b0e0cb5dc88b9458a78` | 154,032 | 315 / 318 |

本次从本地 Git bundle 建立新克隆，核对依赖副本的字节和 7 处工作区联接。执行 `--require-match` 通过，模板里的 `game/` 保持不变，解析器构建另有 51 个文件。编辑器 480 个输入中，464 个相同，16 个只有换行差异。输出仅主脚本的构建时间、对应的 gzip 和 HTML 引用变化。解压并只归一化时间和派生文件名后，主脚本 SHA-256 同为 `71c65e83e639422e0a7f8e7eee58e1a2e750ca8f5863eaa53f19e6a69c4e9937`。

本机报告为 `.scratch/fork-rehearsal-6RfJsP/rehearsal.json` 和 `.scratch/clone-build-KIzuQI/attempt-cPQABT/build.json`。原始日志见 `docs/evidence/local/delivery-0035/` 的 686–689。克隆中只构建引擎和编辑器。[Studio 和 Player 的交付验收](../evidence/STUDIO_PLAYER_0035.md)使用主工作树的构建。

## 2026-12-17 的本机记录

0.0.34 使用 Windows x64、Node.js 22.17.0 和 Yarn 1.22.22。WebGAL 的 35 份补丁和 Terre 的 60 份补丁均已在独立仓库重放。两次倒序回退分别回到各自的起始树。本次没有改动远程仓库和子模块指针。

| 对象 | 最后一个补丁应用后的树 | 独立依赖副本 | 产物逐字节一致 |
| --- | --- | ---: | ---: |
| WebGAL | `5ce526fcb76f882ab8d459fdadf50a01952ddf0d` | 47,251 个文件 | 26 / 26 |
| WebGAL_Terre | `dcad1715c9e5f75d59364a3d33ec309264bbd611` | 154,032 个文件 | 306 / 309 |

第一次对照定位到语言服务依赖的 CommonJS 包装差异。在编辑器生产构建采用固定的首次加载规则后，用一对全新的克隆执行 `--require-match`，通过严格核对。编辑器共 467 个输入，451 个完全一致，16 个只差换行。输出中主脚本携带的构建时刻、gzip 副本和 HTML 引用不同。逐一解压核对并归一化这一处构建时间与文件名后，主脚本 SHA-256 同为 `7d7eb895796831a804913c805641f7e02224bb30df0b6522fc159dc7ab13235b`。

本机原始记录为 `.scratch/fork-rehearsal-LzePTL/rehearsal.json`、`.scratch/clone-build-Xvu9OP/clone-inputs.json` 和 `.scratch/clone-build-Xvu9OP/attempt-V5WPpU/build.json`。执行日志为 `docs/evidence/local/production-0034/` 下的 `207-rehearse`、`208-prepare`、`209-link` 和 `210-strict-build`。[本版完整核对](../evidence/STUDIO_PLAYER_0034.md)

## 2026-12-16 的本机记录

本机从锁定的上游版本顺序重放补丁并独立克隆。复核某个版本时，以该次报告中的 SHA-256 和树为准。

| 验证项 | WebGAL | WebGAL_Terre |
| --- | --- | --- |
| 0.0.33 重放补丁数 | 33 | 57 |
| 该次 Git 树 | `75d538e9729bfb1cc668bfec41f061b3d97573ff` | `6c502b4610ae03afa2bcc50f335322e892169c02` |
| 独立依赖副本 | 47,251 个普通文件，3 个工作区 | 154,032 个普通文件，4 个工作区 |
| 受管产物逐字节相同 | 26 / 26 | 291 / 294 |

在 Windows x64、Node.js 22.17.0、Yarn 1.22.22 下复制 1,411,032,250 字节已安装依赖，连接两个独立克隆各自的工作区。完成五步构建，解析器另产出 51 个文件。模板同步前后 `game/` 一致。

编辑器的 452 个输入中，436 项原样一致，16 项只有换行差异。3 个输出差异来自构建时刻。主脚本内嵌时间从 `2026-12-16T12:48:20.757Z` 变为 `2026-12-16T12:58:52.995Z`，连带改变脚本文件名、gzip 副本和首页引用。对照程序解压核对并仅归一化时间及其派生引用后，脚本与首页均一致。用 Acorn 8.15.0 比对两次主脚本的 3,635,565 个词法单元，仅发现这个时间戳的数值不同。同时复核打包版 Studio 中的主脚本与原始构建逐字节相同。保留原文件与差异报告，不将原始输出计作完全相同。

本机记录为 `.scratch/fork-rehearsal-tOp1oo/rehearsal.json`、`.scratch/clone-build-PKhcYK/clone-inputs.json` 和该目录下 `attempt-fCBW7k/build.json` 及其 `references/` 目录。在 `docs/evidence/local/author-upgrade-20261216/` 中，`210`、`211`、`212`、`213` 分别记录重放、准备依赖、联接及构建。`214-compare.log` 记录额外比对。[本版其他核对项](../evidence/STUDIO_PLAYER_0033.md)

## 仍需完成的验收

这次构建复用了安装完毕的依赖副本。当前缓存不足以执行空目录离线安装，仍需在依赖完整的干净环境验证安装流程。公开 Fork、切换远程与子模块指针、全新递归克隆和产品构建仍待独立验收。须另测 Studio 编辑、F6 预览、Windows 独立导出、Player 打包与重启续玩，并用隔离副本复核旧作品包、同版备份和旧独立游戏资料。迁移前继续保留原锁与补丁链。
