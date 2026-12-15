# 第二十四轮：多句分支创作与独立播放器入口

本批日期：2026-11-03～04（Asia/Shanghai，跨零点）。版本：MakeNovel `0.0.24`。实现、自动检查、补丁、构建、包来源、Studio 作者路径、播放器入口、拒绝矩阵及独立 EXE 五条内容路径均已有下述有限证据，运行后完整包比较通过。原生游玩发现结束后第一次空格可能不推进，已转入 0.0.25 修复，不将本轮路线证据扩大为全部键盘验收。创作与游玩继续使用独立程序窗口。

## 已实现的作者能力

选择分支向导保留 2–4 个选项，每条路线支持 **1–8 句**独立对白，公共汇合支持 **0–8 句**。每句可指定说话人或留空作为旁白，支持增加、移除、上移和下移。路线至少保留一句，汇合可完全移除并继续原剧情；列表和结构预览同步显示句数。

表单行与选项使用不复用的稳定本地 ID。移动行后恢复对应字段及已有光标选区，删除行后把焦点交给相邻行；移除最后一句汇合后，焦点回到增加按钮。中文组合输入期间禁止结构变化和提交，重复事件仍由处理函数检查边界。字段只保存在向导本地，显式应用后才作为共享文档的一次编辑进入草稿，不自动保存；一次撤销/重做覆盖整批语句。

生成仍使用原生 `choose/label/jumpLabel/say`，逐句验证可往返的对白和说话人，保留原注释、BOM、换行及已有节点身份。旧单句 `BranchInput` 字段继续兼容，多句调用使用 `dialogues` 和 `mergeDialogues`。标签碰撞、失效插入位置、文档版本改变、卸载后旧回调等已有拒绝边界保留。

嵌套分支复用既有“在原生语句之前插入”的入口，在外层路线中选中某句之前再次创建向导即可形成内层分支。本轮新增真实 parser/executor 回归，证明内层汇合后恢复所属外层路线并继续原剧情；没有引入新的执行器或结构迁移，也没有新增条件分支编辑能力。

## 已实现的独立播放器入口

根仓 [`integrations/player-shell/`](../../integrations/player-shell/)新增源代码可追踪的主进程入口适配。新入口先请求 Electron 单实例锁，取得锁后才载入原 `main.js`。同一包再次启动时恢复并聚焦现有窗口；启动事件早于窗口创建时保留待激活状态。不同包共用该玩家目录时向现有窗口提示先退出当前游戏，不根据第二实例传入的数据加载文件或网址。

适配器仅作用于原锁定壳的临时副本：核对上游和缓存 `main.js`、`preload.js` 以及精确运行时 package 字段，然后添加入口与来源收据，只改变 `package.json.main`。保留原名称、玩家数据位置和上游 main/preload 字节；不迁移 profile、不重建旧壳缓存。CLI 导出和 Studio 内置导出模板使用相同入口及适配逻辑。已有不请求该锁的旧版 EXE 不属于新版单实例保证范围。

最终 ASAR 校验新增入口、guard 来源收据和适配后 package 的摘要。CLI 外部导出收据为 schema 3，明确区分 `upstreamMainPreserved`、`upstreamPreloadPreserved` 和 adapter。Studio 原生游戏导出的外部收据仍为 schema 1；adapter 收据位于游戏 ASAR 内，Studio 制包收据另登记 `gameExportShell.adapter`。这些是本地来源与字节核验，不是发行者数字签名。

## 自动检查：10 个唯一入口，383/383

[root-checks.json](local/round24/root-checks.json)与十份实际 TAP 日志一致，全部退出 0、零失败、零跳过。本轮只计 **63 + 10 + 13 + 55 + 132 + 21 + 28 + 33 + 18 + 10 = 383**；不累加上一轮 691、子代理先行复跑、文件数、补丁检查或 GUI 操作。

| 入口 | 本轮结果 | 证据与范围 |
| --- | --- | --- |
| desktop | 63/63 | [日志](local/round24/test-desktop.log)；桌面退出、作品库锁等回归 |
| desktop-packaging | 10/10 | [日志](local/round24/test-desktop-packaging.log)；交付内容、依赖及拒绝边界 |
| player-shell | 13/13 | [日志](local/round24/test-player-shell.log)；先锁后载入、早到激活、跨包提示、缓存保留、元数据漂移和同源模板 |
| branch-authoring | 55/55 | [日志](local/round24/test-branch-authoring.log)；生成、真实 parser/executor、一次历史事务及组件事件边界 |
| graph-input | 132/132 | [日志](local/round24/test-graph-input.log)；既有图形/导演输入及导航 |
| author-input | 21/21 | [日志](local/round24/test-author-input.log)；作者输入契约 |
| identity | 28/28 | [日志](local/round24/test-identity.log)；节点身份与源码保持 |
| manifest | 33/33 | [日志](local/round24/test-manifest.log)；作品封存 |
| export-integrity | 18/18 | [日志](local/round24/test-export-integrity.log)；最终 ASAR、来源、guard 和 package 完整性 |
| save-import-ui | 10/10 | [日志](local/round24/test-save-import-ui.log)；预检、取消、同文件重选及组件回调 |

分支 55 项是在原有 34 项上增加 21 项，包含四路线各 8 句与 8 句汇合的上限结构（40 句对白、51 个唯一节点）、四条最大路线逐句执行、双层分支四种选择组合、外层继续和原文尾部、BOM/CRLF、一次撤销/重做，以及稳定表单行、选区恢复、输入上限、组合期增删排序拒绝和卸载后回调。React 组件测试使用事件/焦点边界替身，不能代替真实中文候选或程序窗口验收。

前端 `tsc --noEmit` 通过，记录为 [branch-tsc.log](local/round24/branch-tsc.log)；成功时没有诊断输出。播放器壳单实例测试使用 Electron 生命周期替身和真实文件适配，不等同原生双开或强退恢复通过。

```powershell
npm.cmd run test:desktop
npm.cmd run test:desktop-packaging
npm.cmd run test:player-shell
npm.cmd run test:branch-authoring
npm.cmd run test:graph-input
npm.cmd run test:author-input
npm.cmd run test:identity
npm.cmd run test:manifest
npm.cmd run test:export-integrity
npm.cmd run test:save-import-ui
```

## 补丁、构建与精确包来源

Terre 追加 `0018-multiline-branch-wizard.patch`，只含 `BranchWizard.tsx`、`branchWizard.module.scss` 和 `branchAuthoring.ts` 三个文件；根仓测试和播放器入口不混入 vendor 补丁。

| 项目 | 本轮值 |
| --- | --- |
| Terre 补丁总数 | 18；前 17 份字节保持 |
| 0018 大小 / SHA256 | 27,821 字节 / `e75b8051b47b1c2ed7a6cd2e7965187cad66eeba6c8e39ff987ae7747bbc5c7b` |
| 增量基树 | `a6fccc5292824a0beb6f64712e5cd7edccf49902` |
| 开发树 / 独立重放树 | `48cdc7fe8310b02539735436424fd9be2c59b85d` |
| Terre manifest SHA256 | `a5daeb231346e951779720d3106a2844a31cbf65b5bfe49853ffe176cdc06340` |
| Runtime 补丁总数 | 继续使用既有 8 份 |

[独立重放记录](local/round24/WebGAL_Terre-patch-replay.json)确认 18 份补丁应用后的开发树和重放树一致、逆序恢复干净 base，以及两个真实 index 字节保持。[桌面构建日志](local/round24/build-desktop.log)同时记录 Terre 18/18、runtime 8/8 反向检查通过。

[runtime 构建](local/round24/build-baseline-build.log)与[editor 构建](local/round24/build-editor-build.log)按顺序完成：runtime 登记 25 项引擎文件，engine SHA256 为 `3b2a41d29df01a3342ed170cf19766f3500e81aff3fced3cfd6dcf97459e76fc`；editor 登记 **407 项源码、255 项输出**。runtime 的大分块提示仍存在，构建成功不表示性能验收通过。

最终 Studio 目录为 `.local/desktop-packages/MakeNovel Studio 20261103-232833-2585c7`，版本 0.0.24，Studio Electron 45.1.0、内置 Node v22.17.0，导出玩家壳 Electron 29.3.3。[CLI 音频恢复包导出](local/round24/export-audio.log)目录为 `.local/exports/MakeNovel Round24 Recovery 20261103-232801-12d31d`，ASAR SHA256 为 `c004b029b360a4500bc452c2cc0c7d45a41eb7a6137e4b8d2ae99bbefbe0a668`。

[包完整性基线](local/round24/package-integrity-before-native.json)完成八项只读核验，逐文件保存集合、大小和 SHA256，用于后续运行后比较：

| 范围 | 已核对数量与结果 |
| --- | --- |
| Studio 收据内容 | **36,291 个内容文件**与 `makenovel-desktop.json.files` 一致 |
| Studio 完整物理目录 | **36,292 个文件**，包含收据本身；1,139,374,494 字节 |
| Studio 来源映射 | **36,293 条来源文件映射**全部与当前字节一致；不是包内容文件数 |
| Studio 生成文件 | 8 项与收据 `generated` 一致 |
| CLI 完整物理目录 | 81 个文件，314,806,566 字节 |
| CLI ASAR | 90 项文件，其中 public 39 项、非 public 51 项、8 项原生依赖解包 |
| CLI 作品 | 13 项游戏文件（含清单），12 项被封存条目大小和摘要一致 |
| CLI / Studio 玩家模板 | CLI ASAR 非 public 内容与 Studio 玩家模板逐项相同 |

Studio 收据 SHA256 为 `6a82a7b744b607b20d46c49ac19bbe5456fd511902124d4b6ddf1c14e62c5b31`；CLI 导出收据为 `9185bcebbea6a3e4f80d24a03451176678d1bb4eb30d426c8f77cfed96f16e49`。guard 源码 SHA256 为 `20d6f780e4f7bf80fd0f5453d285555ee7e8bbdc2d7765395f9f7ae010f86e34`，适配脚本为 `3522429a67e5411cd0b38323dd2164621c9543b457696f83f7969bd8804e8000`，与两包来源收据一致。旧缓存 package 仍以 `main.js` 为入口，副本才改为 `makenovel-player-main.cjs`。

基线文件名沿用本轮预定命名，实际采样时间为 UTC `2026-11-03T15:38:11.615Z` 至 `15:40:12.380Z`；它不是“在本轮所有 GUI 操作之前”的声明。核验过程没有运行 GUI/EXE、构建或修改包。首次读取封存清单时，审计脚本未转换 Windows ASAR 路径分隔符；修正审计调用后重检 ASAR 与收据仍为原摘要，八项通过。该修正已留在报告 `auditCorrections`，不是修改产品或放宽比较规则。

桌面指南与作者流程文档按制包来源冻结，本轮后续原生结果写入本记录，不修改已打包源文件来制造新包对应关系。

## 原生 Studio 作者路径：四路多句、嵌套与封存导出

[Studio 启动收据](local/round24/studio-first-launch.json)记录实际包内 `MakeNovel.exe`、PID 35924、隔离作者目录 `.local/round24-author` 与页面数据目录 `.local/round24-desktop`、TEMP 工作目录和端口 3011。主代理通过实际 Studio 窗口 527528 操作，以下原生步骤没有用预置完整分支脚本代替表单创作。

在向导字段使用真实输入法键入 `ni`，系统候选期间按 Ctrl+S 未提前应用；空格选词后得到“你”，见[组合期 Ctrl+S](local/round24/branch-ime-ctrl-s.png)。将第二句上移后，继续输入仍写入原来那句，结果为“【窗二】带上信。我们出发。”，说话人为“你”，见[排序后的焦点](local/round24/branch-reorder-focus.png)。这证明本次候选和行移动路径，不能扩展为所有输入法、字段或结构操作均经原生测试。

外层向导填写四条路线，对白数依次为 **2/1/1/1**，汇合 **2 句**。Ctrl+S 只创建[共享草稿](local/round24/branch-created-draft.png)；[保存前磁盘核验](local/round24/branch-disk-before-save.json)仍为初始 68 字节，SHA256 `8f29690139ee9a8a04a15696ab93ba6eda28a41accbdde92083c26be5f09428f`。一次[撤销](local/round24/branch-one-undo.png)恢复原空场景，一次重做恢复整批分支，随后显式保存。

[外层源文档核验](local/round24/branch-outer-source-check.json)读取当时保存的 2,229 字节快照：18 条原生命令、18 个唯一节点身份、7 句对白。原 68 字节前缀、BOM 和 CRLF 完整保持；四路跳向共同汇合。新增末尾 `end` 没有终止换行，这与原注释行的 CRLF 被完整保留是两件不同的事。

随后在物理第 5 行“【窗一】雨停了。”之前打开[内层向导](local/round24/branch-nested-form.png)，创建“走小路”和“走长廊”两个选项，各一句对白，汇合零句。显式保存后关闭场景并[重新打开](local/round24/branch-reopened.png)，内层结构仍在。最终场景为 3,208 字节，SHA256 `0b860d14b14dc5e27be696e1eee0eb00c7f21c7f07e655c3702185a19e450752`。

[嵌套源文档核验](local/round24/branch-nested-source-check.json)确认 26 条原生命令、26 个唯一节点：原外层 18 个身份与对应原文字面顺序保持，仅新增 8 个节点；去掉该插入即可精确重建外层快照。它还用生产 parser/executor 验证“窗边→小路”“窗边→长廊”及其余三条外层路线共五条路径，均继续到共同汇合并结束。此项是对原生保存快照的执行器验证，选择和显示由 harness 模拟，不是五条路径的 GUI 游玩验收，也不另加到 383 项自动入口合计。

主代理通过菜单[封存当前作品](local/round24/branch-sealed.png)，程序报告 13 项文件；F6 打开独立游玩窗口 5898444，[实际显示四个选择](local/round24/branch-native-preview.png)，随后关闭预览。本次这一步只确认独立窗口进入四选择界面，不宣称已经通过 F6 走完全部路线。

接着在 Studio GUI 导出 Windows EXE，成功收据位于 `.local/round24-author/Exported_Games/branch-workshop-2026-11-03T16-02-19-167Z-6a251995`。只有该 schema 1 收据存在且 `status=success` 后，才执行[独立游玩前包基线](local/round24/native-export-before-play.json)：

| 核验对象 | 本次结果 |
| --- | --- |
| 完整目录 | 81 个文件，312,981,394 字节，完整大小/hash map 已保存 |
| ASAR / public / game | 91 / 40 / 14 项；game 数含清单 |
| 封存清单 | 13 项条目逐项大小/hash 相同；projectId `7c8371c1-95bb-4518-b47a-98c2f2890d24` |
| manifestHash | `f276fb3a8f151815776dbdd815481ef893b99ae536cb31a85a2ee5005d092629`，与原生导出收据相同 |
| ASAR SHA256 | `a9c9acab6fb349c802031dbf430a056ff84806d4d388c3b65acbe827aa3d0451` |
| 场景 | 与原生保存的 3,208 字节嵌套快照完全相同 |
| 壳与来源 | 51 项非 public 内容与已核验 Studio 玩家模板相同，guard/current source/CLI adapter 一致，8 项原生依赖解包 |
| 审计期间保持 | 包和作者源文件前后集合/hash 不变；未启动 GUI/EXE、未写包或源码 |

上述 GUI 作者操作与结果文件已对应核验。独立 EXE 五条内容路径、跨包同 profile 拒绝和运行后包比较也已完成，实际输入方式与键盘缺陷见下节。

## 原生播放器入口与旧档兼容

[单实例与旧档记录](local/round24/native-single-instance-progress.json)分别记录同包重复启动恢复最小化原窗、同包不同 profile 两个原生窗口并存，以及旧 Round22 玩家目录隔离副本的读取。普通槽 1 显示原时间并恢复 A1，快读恢复 A6；正常退出后重新启动同一新包，继续游戏仍恢复 A6。原 Round22 profile 的 53 文件集合、大小、摘要与时间保持，正常游玩的隔离副本会变化。本轮未据此声称新的音频读数、人耳听感、强退或跨版本迁移。

[跨包同 profile 记录](local/round24/native-cross-package-lock.json)确认分支原生 EXE 为第一实例，CLI 恢复 EXE 使用相同实际 userData 启动时显示“游戏已运行”，提示先退出当前游戏；第二进程退出，原分支窗口仍是唯一主进程。原收据保留当时 pending；[后续观察补充](local/round24/native-cross-package-followup.json)登记上一连续会话点击“知道了”后，原分支标题仍在，开始→窗边→小路并显示窗二/内一。该次中断前未完成整路，不能将其与稍后的完整五路线混为一次游玩。

最终恢复包的错误矩阵包括坏 JSON、摘要损坏、其他作品、其他版本和有效摘要下的无效快照；有效 4 记录/3 存档文件进入预检后取消，同文件重选和文件选择取消也已操作，没有提交恢复。下方 strict 同进程比较验证拒绝/取消前后的实际导出内容。

## 独立 EXE 五条内容路径与正常退出

[原生续玩记录](local/round24/native-branch-playthrough-resumed.json)确认恢复时已无旧玩家进程，重新启动同一 0.0.24 导出包后，五条路线均从标题重新开始并观察到完整结尾。记录 26 张截图的大小/hash，窗口标题“分支创作工坊”；没有用浏览器/CDP 或页面脚本驱动。

| 实际选择 | 所属对白与回归 | 结尾 |
| --- | --- | --- |
| 去窗边→走小路 | 你/窗二→内一→林/窗一 | 合一→合二→标题 |
| 去窗边→走长廊 | 你/窗二→内二→林/窗一 | 合一→合二→标题 |
| 去月台 | 台/月台钟声 | 合一→合二→标题 |
| 读信 | 信/明天见 | 合一→合二→标题 |
| 等雨停 | 雨/最后一滴雨 | 合一→合二→标题 |

选择使用鼠标，第一条和第二条的大部分推进使用空格；键盘结束上一条后，第二条与第三条的首次空格均未推进，刷新观察确认后以舞台点击继续，后三条使用点击完成。因此这里认定五条**内容路径**到结尾和嵌套返回正确，明确保留按键缺陷，不认定全键盘路径通过。该修复在第二十五轮独立制包验收。

五路结束后正常关闭播放器，[退出现场](local/round24/native-play-finished-processes.json)于本地 2026-11-04 12:36:01 +08:00 确认玩家、编辑器和 3011 监听均为空。随后[完整包终检](local/round24/package-integrity-final-resumed-20261104T043629678006Z.json)确认 Studio 36,292 个物理文件、CLI 恢复包 81、GUI 分支包 81，集合/大小/SHA256 全部与各自基线相同，没有新增、缺失或修改；这与 profile 中正常游戏进度变化是不同范围。[保留复核](local/round24/preservation-after.json)登记 1,687 项旧资料保持、私有输入未跟踪。

## 中断恢复与键盘问题

网络中断后先只读核对进程、旧文件与包基线。[中间完整性记录](local/round24/package-integrity-interim-resumed-20261104T042513103668Z.json)确认 Studio 36,292 个物理文件、CLI 与原生玩家包各 81 个文件，集合、大小和 SHA256 与本轮基线相同；这是继续游玩前的中间核验，未提前代替最后退出后的比较。

0.0.24 原生续玩中两次观察到用空格结束回标题后、鼠标重新开始的第一次空格没有推进。源码定位为 Space/Enter 松键在标题非活跃状态下未释放重复输入锁；修复和同一组旧 3 失败/新 8 全通过的回归转入[第二十五轮](ROUND25_PLAYER_HOTKEY.md)。本轮完整路线证据与该键盘缺陷分别登记，不把继续点击可播放写成全部键盘操作通过。

## 原生证据结果与边界

本轮有限原生路径已收尾。内容播放与按键缺陷分别登记，未覆盖范围继续保留。

| 项目 | 当前状态 |
| --- | --- |
| Studio 多句填写、上移焦点与真实 IME | 本次四路填写、第二句上移继续输入、`ni` 候选 Ctrl+S 不误提交及空格选词通过；其他结构操作不扩大认定 |
| 一次撤销/重做、保存重开、内层插入 | 本次原生路径通过，外层与内层源码、26 个节点及原文保持已对应核验 |
| 封存、GUI 导出与 F6 独立窗口 | 封存 13 项、schema 1 导出和文件核验通过；F6 仅走到四选择界面 |
| 独立 EXE 完整五条路线 | 已在独立 EXE 逐条观察所属对白、嵌套返回、两句汇合和回标题；混合空格/点击，旧首键丢失缺陷转入 0.0.25 |
| 新播放器重复启动、跨包冲突、旧档副本 | 同包恢复最小化原窗口、不同 profile 并存、跨包同 profile 拒绝和旧档副本 A1/A6/正常重启继续通过；新 guard 强退未验 |
| 最终播放器拒绝/取消的 GUI 操作汇总 | 五类错误拒绝、有效预检取消/同文件重选/文件选择取消已操作；同进程导出记录严格保持 |
| 三包运行后文件集合、大小和 hash 不变 | 正常关闭后最终复核通过：Studio 36,292、CLI 81、原生分支 81 个物理文件，全部保持 |
| 干净机器、全机断网、人耳听感、物理断电 | 本文没有本轮通过证据 |

拒绝备份的早期十张 `reject-*.png` 全部拥有相同摘要，[早期比较](local/round24/native-rejection-comparison.json)已明确记录该问题。这组旧图不能独立证明十个不同操作，保留作为审计过程，不作为本轮最终 GUI 通过证据；后续使用 `final-reject-*` 和 `strict-reject-*` 的纠正证据，且必须结合真实操作记录。

[跨启动差异记录](local/round24/native-rejection-startup-delta.json)确认旧进程 baseline 与最终包启动后导出之间，当前玩家记录相同，但保留副本从 0 增至 1，不能写成整个 payload 不变。新增副本在启动约 1.8 秒后生成且精确保存原记录，与正常初始化归档相容；没有运行时调用跟踪，不能仅凭 `before-initialization` 原因断言来源。

后续 [strict 同进程比较](local/round24/strict-native-rejection-comparison.json)以 `final-reject-after.json` 为基线、`strict-reject-after.json` 为复验后导出：当前记录 1 项、保留副本 1 项，编码值、解码值、保留副本和其余 payload 均严格相同，仅忽略导出创建时间及相应 checksum，两个备份本身的校验均通过。记录的七张 `strict-reject-*` 截图摘要互不相同。该只读比较证明指定作品导出范围的数据保持，不替代 GUI 操作，不扩展为所有数据库键不变，也不增加到 383 项测试数。
