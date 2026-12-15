# 轻量作品包与 MakeNovel Player

2026-12-15 · 0.0.32 · Windows x64。操作见[桌面指南](../DESKTOP_GUIDE.md#制作轻量作品包)，复现命令见[测试入口](../TESTING.md#作品包与-makenovel-player)。下文的本地证据位于 `docs/evidence/local/game-pack/`，未上传程序包、作品和测试资料。

## 两种交付方式

| 用途 | 作者交付 | 玩家操作 |
| --- | --- | --- |
| 离线共享引擎作品、频繁更新的试玩版 | 从已保存的版本直接制作一个 `.mnpkg`，无需先导出 Windows 游戏 | 准备一次 MakeNovel Player，用同一书架打开多部作品 |
| 定制引擎、需要额外插件或希望每部作品独立运行 | 导出完整 Windows 目录或交付 ZIP | 解压完整目录后启动 `WebGAL.exe` |

制作作品包时，Studio 会先核对已有封存。缺少清单或已保存内容有变化时，作者可以取消或确认封存。打包器使用临时文件，核对原工程和成品，最后在支持硬链接的文件系统上发布新文件，保留已有包。作者应另行交付公开署名和许可。未引用但仍在 `game/` 下的封存文件也会包含在包内。

## 格式与运行

- v1 的前 16 字节依次为 8 字节 `MNPACK\r\n`、小端 32 位版本和小端 32 位清单字节数。后接 UTF-8 规范化封存清单，以及按清单顺序连续存放的原始内容。清单最多 16 MiB，配置最多 2 MiB，须有非空 `game/scene/start.txt`。不压缩、不加密。
- 打开时检查路径、封存身份、引擎兼容标识、文件类型、大小和逐文件 SHA-256。拒绝缺字节、多余字节和清单外内容。摘要能检查内容一致性，无法证明作者身份。书架仅记录打开成功的版本。
- 播放器采用单独的 Electron 45.1.0 程序和已核对的 WebGAL 运行时。作品内容直接从已打开的文件按范围读取，不解包到磁盘。`mnplay:` 按封存摘要分隔来源，游玩窗口禁用 Node 集成且不暴露书架接口。只提供内置引擎和当前作品的数据，不加载外部网页、联网模型、Steam 或 Live2D SDK。
- 同版改名、搬迁或重复制作保留进度。重新封存且内容变化时单独保存，原进度仍可从原版打开。原有 Studio 和独立 EXE 的本地资料目录不变。正常离开时等待已有进度写入，写入失败时允许返回游戏。

## 修复与回归

| 复现场景 | 修复和验证 |
| --- | --- |
| 将目录或 ZIP 交付目标选在另一部作品内，写入的运行库破坏原封存 | Studio 在创建任何交付副本前核对真实路径，拒绝写入整个作者作品库。两种交付分别有回归 |
| 命令行打包未指定资料库，将作品包写入另一部的 `game/scene` | 识别目标上级的作品配置，CLI 与 Studio 共用检查，覆盖另一资料库。核对另一部作品的原始封存仍然有效。[复现](local/game-pack/cli-other-before.log) · [复验](local/game-pack/cli-other-after.log) |
| 调整合法清单的 JSON 属性顺序后提示需要重新封存 | 使用规范化内容摘要比较，真实文件变化仍拒绝 |
| 标题素材 `海#岸100%.png` 加载失败，字面 `%20` 与空格路径混淆 | 优先匹配真实文件名，保留编码引用。原生窗口解码并检查实际图片地址 |
| 精简作品没有动画表、模板样式时无法存读档 | 仅在已核对的清单确认资源可选且不存在时跳过，保留损坏资源的失败路径 |
| 连续移除书架记录和打开新版本时，已移除的记录回来 | 将变更串行应用到最新记录，重启后检查结果 |
| 新版占用旧文件路径，书架仍提示可直接进入旧版 | 文件大小、已知路径替换与打开时的版本核验共同判断是否需要重新定位 |
| 小作品显示为 0.00 MiB | 小于 1 MiB 的包按 KiB 显示，1,405 字节的实测包显示为 2 KiB |
| 导入备份后，点“重新启动游戏”停在完成弹窗，存档写入一直暂停 | 原生窗口误拦了引擎的原址重载。仅允许从当前作品入口重新加载该入口，保留对其他页面和书架跳转的限制。[复现](local/game-pack/backup-nav.log) · [恢复后读档](local/game-pack/backup-restart.log) |

修复前的日志见 [交付和清单](local/game-pack/before.log)、[标题](local/game-pack/title-before.log)、[精简启动](local/game-pack/bootstrap-before.log)、[书架](local/game-pack/before-library.log)。精简启动早期日志也包含测试环境缺少地址对象的问题，未将这些失败当成独立产品缺陷。

## 实测证据

- [自动回归](local/game-pack/suite/summary.json)首轮 64 个入口全部退出 0，报告 2,115 项通过。跨资料库修复后[替换两个受影响入口的结果](local/game-pack/output-fix/summary.json)，去重后共 2,117 项通过。Node 1,800 项，Jest 243 项，Vitest 34 项，Studio 和独立游戏各 20 项隔离存储测试。未报告失败或跳过，早期定向 86 项未重复计数。批次开始后修改了 MSI 安装定义，打包测试在修改后执行，14 项通过。[输入说明](local/game-pack/suite/installer-source-update.json)
- [补丁审计](local/game-pack/audit/summary.json)的 5 条命令全部通过。夹具通过 11 项检查。Terre 的 45 份补丁和 WebGAL 的 26 份补丁分别独立重放，各通过 18 项检查。重放结果与开发树一致，逆序移除后与上游基线一致，两份子模块的真实索引均未变化。
- [Studio](local/game-pack/after-fix-verify-studio.log)构建核对 36,587 个文件。[Player](local/game-pack/player-build-reload.log)核对 115 个收据内文件，其中 24 个引擎文件。免安装 ZIP 包含收据在内共 116 个文件，逐一解压比对通过。[交付检查](local/game-pack/local-delivery-reload.log)
- [安装包](local/game-pack/installer-reload.log)已通过 WiX 编译及 Windows Installer 校验。ICE91 提醒文件只安装到当前用户，另有 3 个内置字体使用中性语言的提示。字体随引擎分发，不注册为系统字体。[安装表及内容](local/game-pack/installer-payload-reload.log)核对当前用户范围、开始菜单、打开命令和已有文件类型保护，并逐文件比对两个内嵌 CAB 的 116 个文件。
- [原生制作和续玩](local/game-pack/native-restore-3.log)使用已打包的 Studio 与 MakeNovel Player，测试程序提供目录选择与封存回答。验证跨资料库保护、取消首次封存、同版重复制作、F10、改名重定位、版本隔离、损坏包、第二实例转交和文件拖放。A 处快速存档、B 处退出，重开同一封存的另一个包能继续 B 并读回 A。到达 C 后立即退出，再次启动继续 C。新版无法读取旧版的 C，移出旧版记录后重新打开仍能续玩。导入到新资料目录并重启后继续 C、快读 A，跳转到配置文件仍会被拦截。
- [作者流程](local/game-pack/native-studio.json)在 0.0.32 补充跨资料库目录检查前验证了恢复仓、查找、分支导航、路线复跑、批量替换、配音、署名、立绘、自由表达编辑和 Windows 导出。另用[自带引擎样片](local/game-pack/studio-custom-archive.json)核对 ASAR 中的 120 项，公开署名存在，内部审核和校准记录未进入游戏。
- [最终版 Studio 复验](local/game-pack/after-fix.log)重新导出 Windows 游戏。[目录和 ZIP 交付](local/game-pack/zip-final.json)都拒绝向其他作品的剧本目录写入。另选交付位置后核对了 80 个游戏文件，ZIP 另含操作说明，作者内部收据保留在原导出目录。解压启动独立游戏，重新打开后按键和收藏仍在。

### 《雾线以北》长篇试玩

[试玩作品包](local/game-pack/local-delivery.log)共 23 个文件、43,286,476 字节，SHA-256 为 `452f034dbf848d9e75faaa0f0420093846e1862476ad32bab17b17ef82a5ea4a`。完整原作、独立 EXE 与玩家原始数据均保留。[原独立游戏验收](ROUND35_MISTLINE.md)

[新播放器实测](local/game-pack/mistline/result.json)通过键盘快进与界面选择推进剧情，走完《有声的证词》并返回标题。从标题读回第三章《退潮前的名单》的普通存档，再走完《留白的地址》并返回标题。三首配乐均已验证解码和播放时间推进。切换曲目时有已取消的旧 WAV 请求，无其他素材请求失败、脚本异常或 HTTP(S) 请求。另测了 [WAV 定位和字节范围](local/game-pack/mistline-final.log)、[窄窗口书架](local/game-pack/shelf-small.png)。未评价听感。

[跨资料目录恢复](local/game-pack/backup-restart.log)在同一台 Windows 电脑上用两份独立播放器资料模拟换机。由原生游戏选项导出 5,598,126 字节的备份，含 3 项记录和 1 个普通存档。在空白资料中校验、预览、取消、再次确认并恢复，下载原有 1 项记录的恢复前副本，点“重新启动游戏”回到标题，再从存档界面读回第三章《退潮前的名单》。

[最终免安装 ZIP](local/game-pack/portable-verify.log)解压至含中文、空格、`#` 和 `%` 的新目录，重新按收据核对并直接启动解压得到的程序。[复跑双结局](local/game-pack/portable-results.json)通过，含第三章普通存读档、两次片尾返回标题和三首配乐的播放进度检查。切换曲目时取消 14 次旧音频请求，未记录其他素材请求失败、脚本错误或对外联网。

第一次长篇试跑在第三章存档并关闭菜单后，快进没有推进，等待 95 秒超时。[首次日志](local/game-pack/long-play.log)保留。加按键与焦点记录后完整跑通，[16 次单独复测](local/game-pack/hot-close.log)从关闭菜单到按键相隔约 5 至 9 毫秒，均正常推进。未复现最初停顿的具体原因，未将其计入已修复问题。

## 未验证边界

本批为未签名的本地开发产物。未在用户电脑执行 MSI 安装、升级、卸载或实际改变默认应用。干净 Windows 环境、开启安全防护时的兼容性和签名发行验收仍待完成。每次制作作品包均无需复制播放器 DLL，玩家首次获取播放器仍需正常的系统检查。未改变系统防护设置，既有 DLL 拒绝的具体拦截规则尚无证据。
