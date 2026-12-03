# 第二十五轮：剧情结束后的键盘推进恢复

日期：2026-11-04（Asia/Shanghai）。MakeNovel **0.0.25** 的本次修复与有限原生验收已完成。问题来自第二十四轮独立 EXE 实测；代码、补丁、构建来源、Space/Enter 首键复验、稳定点强退后继续/快读及运行后包保持分别留证。

## 问题与最小修复

主代理在 0.0.24 独立分支游戏中两次观察到：用空格推进到 `end` 返回标题后，再用鼠标开始游戏，第一下空格没有推进。第二十四轮路线内容、作者操作和独立窗口证据仍按其实际范围保留，不把路线能到结尾扩大为所有键盘交互通过。

[`useSpaceAndEnter`](../../vendor/WebGAL/packages/webgal/src/hooks/useHotkey.tsx) 原先只在 `isGameActive()` 为真时处理 Space/Enter 的 `keyup` 解锁。结束剧情或打开覆盖界面后，松键时游戏可能已不活跃，重复键保护锁因此保留；通过鼠标返回剧情不会重新挂载 hook 或主动释放该锁，下一次按键被吞掉。

修复仅让 Space/Enter 的松键始终解除它们的重复键锁；按下时仍检查剧情活跃状态、重复锁和文本框显示状态。保持原有 blur 行为、监听清理、执行器、存档格式及作品版本身份，不根据该缺陷重写按键系统。条件分支、IME、其他快捷键或全部焦点状态不因此获得验收。

## 针对性回归

[`integrations/player-hotkey-tests/`](../../integrations/player-hotkey-tests/) 编译实际生产 hook 并调用其注册的事件处理函数，框架生命周期、GUI 状态和剧情推进使用边界替身。共 8 项：Space/Enter 各自验证结束回标题后重新开始的第一次推进和按住重复 keydown；另有覆盖界面期间松键、无关键松键、先显示隐藏文本框、卸载移除监听。

旧源码实际结果 **5 通过 / 3 失败**：Space、Enter 的结束后首键和覆盖界面松键三项复现；修复后同一组 **8/8 通过、零跳过**。[旧源码日志](local/round25/player-hotkey-before.log)与[修复先行日志](local/round25/player-hotkey-agent-after.log)保留失败对照；根入口[复核日志](local/round25/test-player-hotkey.log)再次 8/8，不重复累计。它是生产事件回归，不能代替新 EXE 的物理按键和真实窗口切换。第二十四轮的 383 项保留原轮次，不加成本轮 391 项。

```powershell
node integrations/player-hotkey-tests/run-tests.mjs
```

[自动汇总](local/round25/automated-summary.json)与四份日志对应，本轮共 **4 个唯一代码入口、44/44**，所有 TAP 零失败、零跳过；这不是整套历史用例重跑。

| 入口 | 本轮通过 | 日志 |
| --- | --- | --- |
| player-hotkey | 8 | [根入口](local/round25/test-player-hotkey.log)；先行复跑不再加一次 |
| playback-modes | 12 | [播放模式](local/round25/test-playback-modes.log) |
| menu-lifecycle | 15 | [菜单生命周期](local/round25/test-menu-lifecycle.log) |
| stage-exit | 9 | [退场](local/round25/test-stage-exit.log) |

## 补丁与构建来源

本轮已追加 runtime `0009-player-hotkey-release.patch`，628 字节、1 个 hook 文件，SHA256 `a03356a6e15a3611c722c6684b1cbefa9c3f39f2323dd987c4572123e60c495d`。前八份补丁和 Terre 18 份链保持；[独立重放](local/round25/WebGAL-patch-replay.json)确认九份正序应用、逆序干净恢复、真实 index 字节不变，开发树和重放树均为 `62468f7a843978e03e67c1d795b23d588e171d97`。

## 构建来源与最终程序包

runtime 第九补丁已由受控 [runtime 构建](local/round25/baseline-build.log)产生 25 项引擎文件，engine SHA256 为 `99ceef732766a53e9881ad82b2c1d693c8f3a9ca8fe3c1ac83fdeda727d1873d`。[editor 构建](local/round25/editor-build.log)登记 407 项源码、255 项输出，并将新引擎同步到模板，原 template game 保持。[Studio 构建](local/round25/desktop-build.log)完成，Terre18/runtime9 检查通过；[CLI 导出](local/round25/export-branch.log)独立生成本轮分支包。此次没有重复操作 Studio 的 GUI 导出按钮，原生菜单导出能力仍引用第二十四轮证据。

[包与来源基线](local/round25/package-integrity-baseline.json)九项检查通过，精确采样时间为 UTC `2026-11-04T04:47:32.283Z` 至 `04:48:41.023Z`，与部分 GUI 操作并行，不能描述为“所有原生操作之前”。

| 产物 | 本轮精确结果 |
| --- | --- |
| Studio 0.0.25 | `.local/desktop-packages/MakeNovel Studio 20261104-124310-a20ba3`；36,291 内容文件＋收据，共 36,292 物理文件、1,139,375,429 字节 |
| Studio 来源 | 36,293 条来源映射、8 项生成文件；Electron 45.1.0 / 内置 Node 22.17.0 |
| Studio 收据 SHA256 | `6ac56cbf540d1f73ab892150b92298d6066c48f74c2a0e47dc890628e37e45fc` |
| 独立分支玩家 | `.local/exports/MakeNovel Round25 Branch 20261104-124702-1d5992`；81 个物理文件、312,987,619 字节；Electron 29.3.3 |
| ASAR | 91 文件，public 40、非 public 51；game 14（含清单）、封存条目 13、原生解包 8 项 |
| ASAR SHA256 | `3010a413ddc82c4e5cdfe3f85aaab190e41b63c165207e89bcd93476e060753d` |
| CLI 收据 SHA256 | `3f80a7fde1c7c39183d954161e2b743af3239b895eea9a23d57e7e033109946d` |

原 0.0.24 Studio、原生分支 EXE 和 CLI 恢复包保留，旧包不会自动获得本修复。桌面指南和作者流程按制包来源冻结，其 0.0.24 功能说明继续适用。

## 原生窗口验证

[原生验收记录](local/round25/native-acceptance.json)来自主代理通过 Computer Use 对实际 Windows 程序的鼠标和按键操作，截图与包核验分别记账。Studio 在隔离作者副本只读打开 `start.txt`，显示已保存、核心语法检查通过与四选择；F6 打开另一个程序窗口并进入四选择，预览和 Studio 随后正常关闭。[退出记录](local/round25/studio-closed-processes.json)确认无程序及 3011 监听，再启动独立游戏。

独立 EXE 从 TEMP 工作目录、仅 Windows 系统 PATH 与新 `.local/round25-player-branch` profile 启动，原生复验如下：

| 操作 | 实际结果 | 证据 |
| --- | --- | --- |
| Space 结束后重新开始 | 月台路线用空格推进至两句汇合并回标题；鼠标开始、选择读信，完整信件对白后的**第一次空格**立即推进合一 | [之前](local/round25/player-space-restart-before.png)、[之后](local/round25/player-space-restart-after.png) |
| Enter 结束后重新开始 | 从合一用 Return 推进合二并回标题；鼠标开始、选择等雨停，完整对白后的**第一次 Return**立即推进合一 | [之前](local/round25/player-enter-restart-before.png)、[之后](local/round25/player-enter-restart-after.png) |
| 保存与受控强退 | 在合一点击底部快速保存，预览显示合一；推进合二后核对主进程路径/profile，强制终止测试主 PID 26768，不删除文件，再以同包同 profile 启动 PID 34504 | [快存](local/round25/player-quick-saved.png)、[强退收据](local/round25/player-force-termination.json) |
| 强退后继续与快读 | 重启保留中文；标题“继续游戏”恢复合二，底部快速读档恢复手动保存的合一 | [继续](local/round25/player-continue-after-force.png)、[快读](local/round25/player-quick-load-after-force.png) |

两种键盘结束→重新开始首键路径各实际执行一次；不扩为所有长按、覆盖界面、输入法或键盘组合。强退发生在保存完成且已推进到稳定对白后，证明本次退出释放锁、同 profile 重启与两个恢复入口的有限路径，未在写盘中间强杀、未切断电源，也未制造配额或磁盘故障。Studio 本轮只读与 F6 冒烟，不把上一轮完整作者操作重计一次。

## 继续与手动快速存档的术语纠正

本次“继续合二、快速读档合一”促成只读源码核对：此前部分文档将这两个入口写成共槽，属于文档解释错误。底部 [`BottomControlPanel`](../../vendor/WebGAL/packages/webgal/src/UI/BottomControlPanel/BottomControlPanel.tsx) 的快速保存/读取实际调用 `saveGame(0)` / `loadGame(0)`，对应 `${namespace}-saves0`；标题继续通过 `continueGame()` → `loadFastSaveGame()`，使用 `${namespace}-saves-fast` 和 Redux `quickSaveData`。[存储写入口](../../vendor/WebGAL/packages/webgal/src/Core/controller/storage/savesController.ts)分别处理这两条记录，舞台提交的 `autoFastSaveGame` 自动维护继续记录。

两套记录已经分离，本轮没有新增槽、迁移数据或改动保存实现。此前“手动快存与自动继续共用 quickSaveData”及据此推导的覆盖结论不再作为有效说明；历史实际窗口观察与测试计数保持，不能倒推当时未操作的手动快读。当前操作规则另见[存档说明](../SAVE_COMPATIBILITY.md)与[集成验收脚本](../INTEGRATED_STORY_TEST.md)。

## 最终保持与退出现场

[隔离作品准备](local/round25/native-fixtures-prepared.json)确认 Round25 作者副本与原 Round24 封存作品的 17 文件严格一致。[原生结束后源码与作品复核](local/round25/source-author-final-20261104T050101893112Z.json)再次确认两份各 17 文件保持、36,293 条 Studio 来源映射匹配、当前 runtime/editor 收据与包内字节一致，根/desktop/包版本均为 0.0.25；旧资料 1,687 项保持、私有输入未跟踪。

[运行后两包完整比较](local/round25/package-integrity-final-20261104T050003683842Z.json)确认 Studio 36,292 与独立玩家 81 个物理文件的集合、大小和 SHA256 全部保持，无新增/缺失/改变。[最终退出记录](local/round25/native-finished-processes.json)于本地 **2026-11-04 12:59:37 +08:00** 确认 MakeNovel/WebGAL 进程与 3011 监听为空。下次使用重新核对现场，不按历史 PID 操作。

本轮有限修复与验收已完成。全键盘/输入法矩阵、写入中强退、物理断电、全机断网、干净机器、人耳听感和完整 G1/G2 仍未验收。
