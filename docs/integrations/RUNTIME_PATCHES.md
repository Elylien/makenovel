# WebGAL 运行时补丁与模板同步

MakeNovel `0.0.35` 锁定 WebGAL 上游 `d0318e6c4cdb8b04bb5d891f40368cff3c6efc85`。第 14 至 17 份补丁依次接入游戏内自由表达、收藏批量管理、自定义键位和单独松开 Ctrl 触发绑定操作。第 18 份让玩家备份和存档在原生变量表中保留作者定义的 `prototype`，覆盖全局、舞台、当前场景和父调用帧。补丁及摘要见[运行时清单](../../patches/webgal/manifest.json)，Terre 使用独立的[补丁链](TERRE_PATCHES.md)。

第 19 份更新同作品收藏的跨窗口通知、按场景路径保存的已读记录、标题配置中的本地素材地址，以及玩家备份文件的 UTF-8 字节上限。[补丁](../../patches/webgal/0019-player-history-title-and-backup.patch)

第 20 份让同作品的播放器窗口在写入时合并本窗口实际修改的玩家数据，分别处理 CG、BGM、已读、变量及设置，并保留显式清空与重置设置的作用范围。[补丁](../../patches/webgal/0020-merge-player-progress-across-windows.patch)

第 21 份在复读结束后核对玩家备份的记录清单，并在同一作品的窗口锁内合并和清理流程图解锁进度。[补丁](../../patches/webgal/0021-backup-keyset-and-flowchart-progress.patch) · [复验](../evidence/REVIEW_BACKUP_KEYSET_AND_FLOWCHART.md)

第 22 份接入独立播放器的正常退出检查点。退出前复用运行时存档校验，写入可恢复的当前剧情并等已发出的存储操作结束。[补丁](../../patches/webgal/0022-flush-player-progress-on-quit.patch) · [复验](../evidence/REVIEW_PLAYER_RESUME.md)

第 23 至 26 份支持 MakeNovel Player 离线打开作品包，复用退出保存流程，在严格脚本策略下执行渲染和条件表达式。标题资源优先匹配原始文件名，已核对的精简作品可以不带可选动画表。作品包在打开时校验所有文件，运行时沿用该版本的校验结果，避免每次保存都重新读取整部作品。[实现与验证](../evidence/GAME_PACKAGE_PLAYER.md)

第 27 份让两个桌面播放器共用可确认的退出保存协议。等待已提交的写入，区分成功、保留原进度、暂不可保存和失败。超时和未确认的响应交由外壳提示。第 28 份按播放器能力切换自由表达与固定选项，保留条件和禁用规则。第 29 份在本地玩家数据就绪前锁定标题页继续与载入。

第 30 份在阅读帮助时暂停自动播放与快进。第 31、32 份统一默认控件、版本提示与标题入口，保留作品的自定义资源和主题。退出故障和离线分支的核对方法见 [0.0.33 记录](../evidence/STUDIO_PLAYER_0033.md)。

第 33 份增加[从已核对的路线还原舞台](../../patches/webgal/0033-rehearse-a-checked-route-in-isolation.patch)。只在 Studio 的独立预览会话启用。按原选择和脚本随机值重走前文，检查场景版本与目标句，隔离玩家数据。[路线与预览](../ROUTE_CHECKPOINTS.md)

第 34 份将[Studio 预览全屏和玩家显示偏好分开](../../patches/webgal/0034-isolate-preview-fullscreen-and-restore-player-mode.patch)。带 `makenovelPreviewSession` 的窗口独立切换全屏，既不自动套用已存偏好，也不把切换结果写入偏好。玩家从标题进入游戏时仍可恢复全屏，保留系统的退出键。显示设置按当前实际模式选中。拒绝请求时保留当前模式。详见[窗口缩放](../evidence/STUDIO_PLAYER_0034.md#窗口缩放)。

第 35 份将[控件音效和舞台提交分开](../../patches/webgal/0035-isolate-ui-sounds-from-stage-checkpoints.patch)。播放或清空界面音效只通知当前可见画面的订阅者，不提前提交下一句的状态，也不为悬停或点击音效启动自动存档。正常剧情提交、手动快存和关窗保存仍核对版本。见[大素材对照](../PERFORMANCE.md#交付版素材规模对照)。

第 36 至 56 份与 0.0.35 配套。第 36 份由玩家确认自由表达匹配，修改表达会撤销建议。第 37 和 39 份提供同版本本机副本的核验、导出和恢复，区分恢复前副本与临时试玩。第 38 份让隔离的本机网页试玩使用静态着色器。第 40 份实现有限轮数的短对话，保存已接受的话题，恢复无需重发旧请求。第 41 份区分收藏上限和读写故障，提供键盘整理入口，保留原收藏格式和上限。见[互动范围](../RUNTIME_AI_BRANCH.md)与[同版恢复](../SAVE_COMPATIBILITY.md#找回本机副本)。

第 42 份处理回想关窗和重开期间的写入结果，恢复历史翻页，避免切走后继续播放已离开当前页的语音。第 43 份在独立游戏中接入[主进程文件核验](../../integrations/player-shell/README.md#存档时核对作品文件)。两端逐次比对清单，旧版播放器沿用原检查路径。

第 44 份与 Terre 第 72 份配合。正式网页按导出时的标记识别，即使网址包含预览会话也不进入模板预览、不连接编辑器。未配齐可选 Live2D 库时跳过加载。空的音乐占位符不请求文件。

[第 45 份](../../patches/webgal/0045-protect-pending-progress-and-export-this-version.patch)将排队的收藏、流程图读写和恢复确认后的版本核对纳入退出检查。导出前等待写入。新增「仅导出当前版本」，遇到损坏的历史副本时仍可单独保存本版数据。完整备份仍会检查所有副本，原有存档格式不变。[备份范围](../SAVE_COMPATIBILITY.md#选择备份范围)

[第 46 份](../../patches/webgal/0046-scope-favorite-audition-errors.patch)将试听错误显示在对应的收藏条目内。语音缺失、内容变化或播放失败时，保留文本和当前存档提醒，重新试听或离开该条目时清除试听错误。

[第 47 份](../../patches/webgal/0047-reload-template-styles-and-fonts-without-changing-assets.patch)按顶层规则读取组件样式，保留字符串、内嵌图片、注释和嵌套选择器内的标点。刷新时清除已删除的样式和字体，防止旧请求的响应覆盖新内容。

[第 48 份](../../patches/webgal/0048-preview-literal-animation-paths-and-clear-the-template-canvas.patch)按文件名读取动画，在请求前逐段编码路径，区分字面量 `%20` 和空格。清理模板预览画布，与 Terre 的中性预览和资源编辑配合。[操作与验证](../evidence/TEMPLATES_0035.md)

[第 49 份](../../patches/webgal/0049-navigate-unlocked-scenes-and-protect-flowchart-progress.patch)以场景文件路径定位已解锁节点。支持搜索、键盘定位和切换节点，按作者的显示策略隐藏未读路径。节点读取失败时保留原游戏。

[第 50 份](../../patches/webgal/0050-guard-slot-overwrites-and-unify-player-menus.patch)统一存读档和选项。写入时在同一把锁内比较已审阅的档位与当前值。旧预览和空位都不能覆盖其他窗口刚保存的数据。限制缩略图来源。

[第 51 份](../../patches/webgal/0051-make-player-resets-atomic-and-recoverable.patch)将清除存档和重置版本改为同一事务内的核验、留存和写回，等待其他写入。失败时保留原版记录，成功后可下载操作前备份。

[第 52 份](../../patches/webgal/0052-restore-node-dialogue-and-isolate-history-voice-preview.patch)从缺少历史的节点恢复时只补当前可确认的对白。搜索保留原记录位置，历史与收藏共用已核验的本地语音试听，切换页面或失焦时停止播放。

[第 53 份](../../patches/webgal/0053-isolate-appreciation-media-and-navigate-unlocked-art.patch)为画面、音乐和影片提供独立鉴赏界面，校验文件目录、优先匹配字面文件名。区分影片目录和旧版动态背景，退出时释放媒体并恢复标题音乐。

[第 54 份](../../patches/webgal/0054-settle-return-checkpoints-before-continuing-or-closing.patch)在舞台清空前捕获续玩点。立即继续或关窗时等待同一次写入，失败可重试。其他读档、新游戏或存储会话改变后终止旧请求。

[第 55 份](../../patches/webgal/0055-keep-media-seek-and-pause-in-sync.patch)在暂停音乐或影片时同步进度条。拖动和方向键定位会立即更新显示值，下一次输入从新位置起算。

[第 56 份](../../patches/webgal/0056-keep-language-choice-keyboard-off-the-game.patch)让首次语言选择可用 Tab、方向键、Home、End 和回车操作，按键、滚轮和右键不再传到下面的标题与剧情。开始遮罩未点开前不抢焦点，嵌入预览不抢编辑器的光标。[复验](../evidence/DESKTOP_ACCEPTANCE_20261226.md)

## 第三十一轮模板预览与演出预设

| 项目 | 当前值与证据 |
| --- | --- |
| 新增第 12 补丁 | `0012-template-preview-performance-presets.patch`，21,812 字节；SHA-256 `fdcc2bf5e9cab94a9713b66ac961bd62b5f56c83591d32e54303cbdc813b0ebe` |
| 新增第 13 补丁 | `0013-template-language-initialization.patch`，1,082 字节；SHA-256 `8154326ed840befcfc2faf139c6d931a2e93f1c5e4dac66bbeb0d322f3b0c238` |
| 最终清单 SHA-256 | `99227ca6849f07cb56f84606f45ebb2f6c7cd5910c570d0d70c0f794c6ace541` |
| 开发树与独立重放树 | `299d7c7f5501b0f7f48dcb04d8e22ba0dad6ca9d` |
| 最终独立重放 | [L 批 / 最终 JSON](../evidence/local/round31/runtime-independent-replay-final.json)，13 份顺序应用、开发树一致、逆序恢复与真实 index 保持，18 项通过 |

第 12 补丁建立仅接受指定 HTTP(S) 模板路径、标志及合法唯一会话的模板模式，跳过玩家存储初始化并保持拒绝存读档；预览消息在就绪后重放，重载与会话清理各自受限。演出接线支持有界内联入退场帧、基于当前布局的相对动作与归位，并保留缩放、旋转及旧动画文件入口；退场起点读取当前画面的实际状态。

首个 0.0.31 包仅含 12 份运行时补丁，真实模板样例被语言选择层遮挡，保留为失败史。第 13 补丁仅修改 `Translation.tsx`：已验证的模板模式使用内存默认语言，不读取或写入玩家语言存储；普通游戏入口不改变。相关模板 13、存储初始化 18 与运行时类型检查的最终结果见 [K 批](../evidence/local/round31/test-k/summary.json)。其中两组代码测试计入本轮 902 的相应入口，类型检查另列，不重复计数。

修订包 `20261106-204032-414761` 使用最终链：[runtime 构建](../evidence/local/round31/baseline-build-v2.log)、[包基线](../evidence/local/round31/studio-integrity-baseline-v2.json)和[恢复审计](../evidence/local/round31/studio-final-2026-11-06T13-00-15-623Z-resume.json)核对 535 个运行时源项与 25 个引擎产物。v2 冷模板首次选文本框直接出现样例、主动重载自动重放；实际游戏首次语言选择正常，F6 8 句短篇已观察跳跃/晃动归位和背景滑入/柔焦，最终 end 回标题。GUI 封存/导出及 ZIP 已完成；[独立解压审计](../evidence/local/round31/zip-unpack-audit-v2.json) 11 项通过。Studio/3011 关闭后，新 profile 的解压 EXE 实际走完 8 句/end，并观察右滑入场、跳跃/晃动回位、背景滑入及柔焦；正常退出后[相关进程和监听为空](../evidence/local/round31/final-native.json)。这些原生记录与源码重放/F6 分开；[最终审计](../evidence/local/round31/native-final-audit/final-summary.json)确认 Studio 6/6、游戏与 40 个作者源项 2/2 以及 ZIP/解压/副本保持。目录副本保留原游戏 81 文件，启动说明仅进入 ZIP，解压为 82 文件；助手曾用错目录副本预期，正确契约复核通过且失败留存。[最终旧资料保全](../evidence/local/round31/preservation-after.json)确认 6,356 项保持及私有输入未跟踪。详见[第三十一轮报告](../evidence/ROUND31_TEMPLATE_PRESETS_AND_DELIVERY.md)。

## 第三十轮预览会话传递（历史）

`0011-preview-session.patch`含2路径、2,179字节，SHA256 `0824f0e8906cda9b41473bc540098b6c10d34da7118e7674097c9a979a63257e`；完整树 `001cfea1ce3c61e9d5759c900722be967eb94f30`。[独立重放](../evidence/local/round30/runtime-independent-replay.json)18项通过，前10补丁、开发工作树及真实index保持。会话参数从游戏页面传到WebSocket，空/重复参数保留给host拒绝，无参数行为保持兼容，不改变执行器、封存身份或存档格式。

首包[受控引擎构建](../evidence/local/round30/baseline-build.log)、编辑器共享模板传播和[运行前基线](../evidence/local/round30/studio-integrity-baseline.json)通过：533源文件与25引擎产物对应；两作品内嵌及F6已观察互不串流。会话自动入口原8项，Terre库无scope修复后为[10/10](../evidence/local/round30/multiwindow-preview-tests-v2.log)，没有因此重写runtime补丁。较旧或自带引擎不会被自动升级；库直接游玩无scope与所属编辑器预览是不同入口。

修订构建继续核对并复用相同runtime收据；修订包内CLI三路线为显式省略背景的生产控制流验证；另有GUI导出116ASAR/81物理基线及关闭Studio后独立玩家[1]/[2]各4句/1选择/end实测，不把两类证据混算，构建来源及原生/最终保全以[第三十轮报告](../evidence/ROUND30_MULTIWORK_AUTHORING.md)分别登记。该轮次及更早的验收结论保持各自历史范围，当前补丁链如下。

## 基础补丁（第 1 至 13 份）

- `0001-fixed-player-viewport.patch`：fixed 根画布，修复 body 滚动带走缩放后的存档菜单；此补丁自身不改存档协议。
- `0002-versioned-player-saves.patch`：第五轮精确作品版本门禁、初始化前玩家备份、等待原生存储确认、异步恢复预检与界面错误/备份入口。保留原生脚本、槽、舞台、调用栈及执行器。
- `0003-stage-audio-lifecycle.patch`：第六轮演出、菜单待推进、退场临时对象及音频生命周期修复；在已覆盖的有限演出或不稳定推进状态存在时拒绝普通/快速存档，保留旧槽，要求回到稳定对白后重新保存。
- `0004-static-image-save-readiness.patch`：静态主图片待加载或加载失败时拒绝保存，防止空容器快照。
- `0005-author-preview-storage-notice.patch`：作者预览持久标识与明确拒存/拒读说明，不改变隔离门禁或存档格式。
- `0006-deferred-flowchart-unlock.patch`：章节首对白遇到瞬态快照门禁时保留解锁请求，到下一安全原生提交重试；取消过时/已清除请求，玩家主动存档拒绝规则不变。
- `0007-player-library-and-readiness.patch`：单对白就绪事件重试、独立文本/语音收藏、列表与受控试听、收藏备份和清理接线；来源字段见下节。
- `0008-same-version-backup-import.patch`：同作品同精确版本备份预检、原子导入与恢复前副本；玩家写入排空、共享/独占窗口锁、提交后重启门禁，以及独立播放器中的确认、下载副本和重启界面。
- `0009-player-hotkey-release.patch`：Space/Enter 在标题或覆盖界面期间松键仍释放重复输入锁，修复重新开始后第一键被吞掉；按下门禁、原 blur 和存档协议保持。
- `0010-flowchart-exact-scene-path.patch`：非空场景 URL 作为流程图解锁的唯一匹配路径，防止子目录场景解锁根目录同名节点；无 URL 的旧状态回退名称，既有进度和存档格式保持。
- `0011-preview-session.patch`：把页面预览会话传递到WebSocket，配合各作品编辑窗口隔离预览命令与回包。
- `0012-template-preview-performance-presets.patch`：模板专用模式与就绪重放、相对立绘动作和有界内联入退场帧；玩家存储与原布局保护保持。
- `0013-template-language-initialization.patch`：有效模板预览跳过玩家语言初始化及语言存储读写，修复首次样例被语言选择层遮挡。

## 第二十六轮流程图精确场景匹配（历史）

`0010-flowchart-exact-scene-path.patch` 仅修改 `packages/webgal/src/Core/Modules/flowchart.ts` 一个源码文件。原 `unlockCurrentScene` 同时用 `sceneName` 和 `sceneUrl` 匹配；调用或切换场景后的 `sceneName` 常为 basename，因此进入 `chapter/child.txt` 也会错误解锁绑定 `child.txt` 的根目录节点。修复优先使用现有规范化后的非空 URL，只有缺失/空 URL 的旧状态才按名称匹配；空身份不解锁，不迁移或删除任何历史解锁和存档记录。

| 项目 | 第二十六轮值 |
| --- | --- |
| 当前补丁数量 | 10 |
| 新增补丁 | `0010-flowchart-exact-scene-path.patch`，1,386 字节，1 个源码文件 |
| 新补丁 SHA256 | `031334a0cc4fba86965bec800e3e2bb3f70c768d62618c0c098029e52f693dd7` |
| manifest SHA256 | `6b0fb490ba9d5ef06a5f84a31c5eca7e07f1b495ed01e46ffb109ad044b9ab96` |
| 基树 | `62468f7a843978e03e67c1d795b23d588e171d97` |
| 开发树 / 独立重放树 | `c802e2b703d3745014be7d7214e3d1b336ecff8c` |

前九份补丁和锁定上游保持。[独立重放](../evidence/local/round26/WebGAL-patch-replay.json)确认十补丁顺序应用、逆序干净恢复、开发树一致和两个真实 index 字节保持。生产流程图/就绪套件新增七项，修复前 23 通过/4 失败，修复后 27/27；覆盖同名目录、显示名称误匹配、URL 格式与无 URL 老状态，并保留原图片、演出和存储边界回归。该 27 项属于全轮六入口 320 项之一，不重复累计。

本轮条件选择与跨场景向导位于 Terre 第十九补丁，原生 `choose/callScene/changeScene` 语义沿用；根仓生产运行时测试覆盖调用返回、成功切换及目标缺失后的汇合保护。新包来源与实际窗口验证见[第二十六轮记录](../evidence/ROUND26_CONDITIONAL_BRANCH.md)，此处不从源码重放推定 GUI、导出、物理断电或完整恢复通过。

## 第二十五轮 Space/Enter 松键恢复（历史）

`0009-player-hotkey-release.patch` 对 `hooks/useHotkey.tsx` 作最小修复：Space/Enter 的 keyup 不再受当前剧情活跃状态限制，避免结束回标题或覆盖界面期间松键留下重复输入锁。keydown 的活跃/重复保护、原 blur 与监听清理保持，未更改执行器、存档协议或作品 manifest。原生 0.0.24 观察到首空格丢失；同一生产 hook 回归在旧源码 8 项中 3 项失败，修复后 8/8。

前八份补丁和锁定上游保持，[独立重放](../evidence/local/round25/WebGAL-patch-replay.json)已核对九补丁正序、逆序干净恢复、开发树一致及两个真实 index 字节保持。

| 项目 | 第二十五轮值 |
| --- | --- |
| 当前补丁数量 | 9 |
| 新增补丁 | `0009-player-hotkey-release.patch`，628 字节，1 个源码文件 |
| 新补丁 SHA256 | `a03356a6e15a3611c722c6684b1cbefa9c3f39f2323dd987c4572123e60c495d` |
| manifest SHA256 | `353154594954c22411fc985675a1b3895cb337e8ebc208750c82645f4d432e8a` |
| 基树 | `90ed7781b4a6f033c4f51e17bee8551ece9ef9f0` |
| 开发树 / 独立重放树 | `62468f7a843978e03e67c1d795b23d588e171d97` |

受控构建产生25项引擎文件，engine SHA256 `99ceef732766a53e9881ad82b2c1d693c8f3a9ca8fe3c1ac83fdeda727d1873d`；新包来源与实际Space/Return结束重开首键、稳定点强退恢复均已留证，运行后两包完整文件保持。下面八补丁摘要只对应历史版本。详情见[第二十五轮证据](../evidence/ROUND25_PLAYER_HOTKEY.md)。

## 第二十四轮播放器入口与拒绝矩阵

0.0.24 沿用下方八补丁引擎，没有追加 runtime 补丁。单实例入口和适配器位于根仓 `integrations/player-shell/`，由 CLI 与 Studio 模板接入，不修改上游 main/preload 或玩家目录。原生同包激活、不同 profile 并存、跨包拒绝、旧档副本读取和五类备份拒绝的结果见[第二十四轮证据](../evidence/ROUND24_MULTILINE_AND_PLAYER.md)；运行时补丁检查不等于这些界面验收。

## 第二十三轮同版本备份恢复（历史）

`0.0.23` 从七补丁完整树 `cfcb56adef2eff807372ad3de7beaaccf3f24e0c` 追加 0008，前七份补丁原字节保留，锁定上游与存档运行时兼容常量不变。当前登记值为：

| 项目 | 第二十三轮值 |
| --- | --- |
| 当前补丁数量 | 8 |
| 新增补丁 | `0008-same-version-backup-import.patch`，69,760 字节，16 个源码文件 |
| 新增补丁 SHA256 | `4cad07eb07fd6f621f1ba0121824474737b6a61a619cfea88f5783fc311e0998` |
| 补丁清单 SHA256 | `7a3500e2e9b48569d7df1ba30bdad59a194a861f7a7b7be755a96aecd9f26a92` |
| 开发树与独立重放树 | `90ed7781b4a6f033c4f51e17bee8551ece9ef9f0` |
| 独立重放 | 8 份顺序应用通过，树完全一致，逆序回到 base，源码与独立 checkout 的真实 index 字节不变 |

[最终重放 JSON](../evidence/local/round23/WebGAL-patch-replay.json)登记包含最后界面修复的 0008；不要沿用先行候选摘要。新增恢复只接受当前作品及 manifest 的完整记录，先验证备份摘要、设置、快照、场景指针及可恢复演出，再以同一个 IndexedDB 事务比较预检快照、保存前副本并替换当前记录。已发出的玩家写入先结束，其他参与当前协议的窗口阻止独占导入；开始提交后旧页保持禁写直到重启。恢复前副本沿用既有可导出格式，能够再次导入撤回替换。未知或其他版本数据不自动迁移。

本轮受控 runtime→editor 构建与来源同步已完成；19 个唯一代码入口 691/691、20 个原生存储场景在 Electron 45.1.0 与 29.3.3 合计 40/40 分开记账。实际独立 EXE 已完成旧备份预检、取消、确认、前副本下载、重启后的普通/快档读取和副本撤回，并逐条核对当前及保留记录。自动 abort、隐藏 renderer 或数据库提交确认均不授予物理断电、任意旧运行时协调、跨版本迁移或全部玩家矩阵通过。来源、包和原生操作证据见[第二十三轮](../evidence/ROUND23_BRANCH_AND_RESTORE.md)。

以下轮次为历史演进与操作说明；上表仅对应第二十三/十四轮八补丁基线，当前版本以顶部第三十一轮登记与独立验收结果为准。

第十六轮已核验清单为6/6（第十七轮复用），完整树 `c81482167623cae5204a999f720ae6877be0f4ac`，六补丁独立重放18/18。0006 SHA256 `9977e84d68d9593df0d5bf83e0bb18880bbfd526f5e3328319ed2c1d8fc3d11c`，10502字节；增量基树为第十四/十五轮五补丁树 `a0c22cb27d5e4c7d270d39efd34b10f8c6ca32ad`。受控构建、模板同步、聚焦355项和实际GUI见 [第十六轮证据](../evidence/2026-10-26-round16.md)。

历史第六轮清单为3/3。第三份补丁 SHA-256 为 `7eaa09925ce1516d714d0a418d5f7153f7bcb9d27f4619781e36629b397703f2`；独立重放与开发树均为 `c7acf8bad114dd10bc29800b2af4920884d38c14`。受控构建、模板传播与现场结果见 [第六轮记录](../evidence/2026-10-08-round6.md) 和 [TESTING.md](../TESTING.md)；下文第四轮数字只对应当时的单补丁树。

Terre 使用单独的 [补丁链](TERRE_PATCHES.md)。两个 submodule 保持原版 HEAD，已审查修改保留在工作树；不要 reset/clean，也不要把补丁状态误当外部修改。

## 第十八轮单对白就绪与玩家收藏（历史）

本轮源码增量已导出为 `0007-player-library-and-readiness.patch`，基树为六补丁完整树 `c81482167623cae5204a999f720ae6877be0f4ac`；前六份补丁原字节保持。当轮清单登记7份补丁；0007包含16个vendor源码文件、60343字节，SHA256为 `6679062bf1bc118d7ad84b1d66cb103128e15c99a0f4e24fec1111bcea17f3d4`，完整树为 `cfcb56adef2eff807372ad3de7beaaccf3f24e0c`。补丁导出与字段登记不等于独立重放或运行验收，后续结果不能用旧六补丁记录代替。

- 流程图首对白请求增加原生就绪信号：stage commit、当前主图 ready/failed、退场清理、场景操作开始/结束和会话失效。仅待处理请求订阅，微任务合并后重新检查原有场景/会话/存储身份与快照门禁；开始换场的信号发出时锁已经生效，不能提前解锁。消费或取消即退订，不依赖下一句、定时轮询或玩家保存队列。
- 历史面板新增对白收藏/取消和收藏列表，支持搜索、语音筛选、时间排序、文本快照及可选语音试听。收藏使用独立精确版本键，保留原生槽、backlog、执行器与存档兼容常量；不提供收藏跳转剧情或跨版本迁移。
- 收藏修改在同源 Web Lock 内重读并串行写入，成功确认后公布；无 Web Locks 的环境保持只读，空列表清理可无写返回。预览、未知版本、损坏记录和过时会话拒绝写入。备份归属规则纳入各版本收藏键，系统“清空全部”先确认收藏清理成功。
- 试听先取得已核验音频字节，再播放受控 Blob URL。剧情语音临时静音且继续原生计时，停止试听恢复原 muted 值；试听不暂停、重新播放或卸载原生语音演出。场景/会话/预览边界、失焦、隐藏和面板退出释放试听与临时静音。

N1 组合回归初始16项在旧代码为7通过/9失败；补齐同步批、取消和换场开始边界后，最终20/20通过。该入口组合真实 FlowchartManager、SceneManager、StageStateManager、PerformController、Pixi 主图挂载和退出清理；渲染/网络/持久化为边界替身。本节尚不登记第十八轮新构建、共享模板传播、独立重放、新版浏览器或 Windows 验收通过，最终结果由 [TESTING](../TESTING.md) 和本轮证据记录。

```powershell
node integrations/flowchart-readiness-tests/run-tests.mjs
node integrations/favorites-tests/run-tests.mjs
node integrations/favorites-ui-tests/run-tests.mjs
```

收藏数据与备份边界见 [存档说明](../SAVE_COMPATIBILITY.md)，就绪事件和试听规则见 [舞台契约](../STAGE_LIFECYCLE.md)。

## 第五轮玩家兼容与备份顺序（历史基线）

作者显式用 [Seal-Game.ps1](../../scripts/Seal-Game.ps1) 为作品生成 `game/makenovel-manifest.json`。协议记录 schemaVersion、随机 projectId、原生 Game_key、运行时兼容常量、game 文件的原字节 hash 及 manifestHash。新作品 `-Action Init`、已有作品改稿后 `-Action Update`、默认只读 verify；不会自动给所有作者作品登记身份。完整命令和字节协议见 [作品封存说明](../../integrations/game-manifest/README.md)。

运行时先核对清单及文件，再选择 `makenovel-v1:<projectId>:<manifestHash>`；无法核对时选择隔离的 `makenovel-unverified-v1:<旧 Game_key 摘要>`，暂不允许存读档，设置可在备份成功后使用隔离空间。原 Game_key 命名空间始终保留，不自动读入或规范化。

打开原生存储门禁之前，先把旧用户数据、普通槽、快档、流程图进度/快照以及同作品旧 manifest 命名空间做完整值副本，追加新 key 后读回校验。相同完整记录集可以复用已核验副本。只有成功后才依次初始化原生用户数据、快档、槽与流程图；配额或读回失败保留旧数据、禁用后续存储并显示错误，渲染入口仍可继续。导出包含保留的初始化前副本。第五轮当时的离线入口只校验，不覆盖当前 namespace、不猜旧索引迁移；第二十三轮已新增上文所列的显式同版本恢复，不能把此历史限制理解为当前仍无导入功能。

新快照绑定 projectId、Game_key、运行时兼容常量与 manifestHash；不同/未知版本拒绝读取。同版恢复也先校验当前场景、父调用栈和历史的源码与索引，随后才在原生执行器中替换状态。普通/快速存档按 key 等待落盘成功后发布，初始化 epoch 与 namespace 检查排除切换后的过时结果。上述是代码与边界接线范围，真实浏览器/Windows 的完整流程须单独记录。

仍有明确边界：HTTP 校验只能读取清单已有路径，不能发现未列入的新增文件；本地 verify 才做文件集增删核对。大作品的全部资源 hash 成本尚未验收，`beforeunload` 不能等待其完成。已提交给 localforage 的写入不能撤销，数据库确认不等于断电耐久性。同步恢复异常只尝试重建原生状态，不能承诺回退任意插件与外部副作用。更多限制见 [KNOWN_ISSUES.md](../KNOWN_ISSUES.md)。

## 第六轮演出与独立重放

菜单打开时完成的等待不能在菜单背后继续剧情；返回剧情后只消费当前会话的一次待推进。有限演出、退场临时对象或待推进状态存在时，普通槽与快档都拒绝保存；没有保存请求队列，也不自动选取最近检查点。完整规则见 [存档版本说明](../SAVE_COMPATIBILITY.md)。

公开脚本按当前清单处理任意数量的已审查补丁，第六轮执行：

```powershell
pwsh -NoLogo -NoProfile -File integrations/patch-tests/Test-RuntimePatchReplay.ps1 -ExpectedPatchCount 3 -EvidencePath docs/evidence/local/round6/runtime-independent-replay.json
```

在构建、导出、源码写入和 Git index 刷新均停止后执行。18/18 核心检查通过：独立 clone 使用 `--no-hardlinks --no-checkout`、无 alternates，首次应用/重复应用/后续 Check 一致；临时 index 逆序还原得到 base tree `e6c2458a927c4679d2f20d693c8f2c1f2028ca19`，开发工作树与两个真实 index 文件字节均不变。脚本最后再次核对清单和补丁原字节没有变化。脚本及命令边界见 [补丁测试说明](../../integrations/patch-tests/README.md)。

`npm.cmd run demo:stage -- --output <不存在的新作品路径>` 提供独立原生演出样片。素材生成源随仓库提供，只在生成时从锁定上游复制 GUI 模板文本；两角色/背景/PCM 音均为原创开发占位。浏览器子项和音频 DOM 核验不替代声音试听、新 Windows 包或完整演出验收。

## 顺序与入口

首次 clone 先按 README 安装两套锁定依赖。升级或重建时，**先停止编辑器，再更新源码、构建或同步共享模板**；不要让源码写入、两个 workspace build 或模板同步并行运行。

```powershell
npm.cmd run editor:stop
npm.cmd run patch:runtime:check
npm.cmd run patch:runtime:apply
npm.cmd run patch:check
npm.cmd run patch:apply
npm.cmd run baseline:build
npm.cmd run editor:build
npm.cmd run editor:start
```

`patch:runtime:*` 等价于 `scripts/Apply-Patches.ps1 -Target WebGAL -Check/-Apply`；不带 Target 的 `patch:*` 默认检查 Terre。检查成功表示工作树属于合法 base 或补丁前缀，只有 `Already applied` 表示当前目标全量已应用。工具核验清单/补丁摘要和临时 index 中的顺序、逆向重放，不改真实 index；拒绝未知修改，不能靠删文件或扩大忽略规则绕过。

构建顺序由 [Invoke-Upstream.ps1](../../scripts/Invoke-Upstream.ps1) 和 [Sync-Runtime.ps1](../../scripts/Sync-Runtime.ps1) 连接：

| 入口 | 实际动作 |
| --- | --- |
| `baseline:build` | 委托 Sync-Runtime `Build`：检查锁定 HEAD、yarn.lock 和完整 runtime 补丁状态，执行真实上游构建，校验构建前后源码，再记录产物摘要 |
| `editor:build` | 先检查运行时凭据，构建 Terre 前端，再同步协议、执行 `nest build`，最后检查并按需同步共享引擎。避开上游总构建脚本中覆盖共享模板的步骤 |
| Sync-Runtime `Check` | 只核验 runtime 构建凭据与当前来源/非 game 产物；不构建、不同步模板 |
| Sync-Runtime `Sync` | 核验凭据和共享模板。受管理文件完全匹配时直接返回。有差异时才准备并校验候选目录，保留旧模板后切换 |

单独检查或同步：

```powershell
pwsh -NoLogo -NoProfile -File scripts/Sync-Runtime.ps1 -Action Check
pwsh -NoLogo -NoProfile -File scripts/Sync-Runtime.ps1 -Action Sync
```

直接运行上游 `yarn workspace webgal-terre-2 build` 时，`update-webgal.ts` 会先用 npm 包中的引擎覆盖共享模板。在恢复并核对前，使用共享引擎的预览和导出都可能受影响。请使用根目录的 `npm.cmd run editor:build`。若已执行上游命令，请停止服务后执行 `Sync`，再核对凭据。

## 构建凭据验证什么

凭据在被忽略的 `.local/runtime-sync/runtime-build.json`，包含 schema、构建时间、锁定提交、补丁清单摘要、源码摘要，以及 dist 中非 `game` 引擎文件的逐文件 hash/汇总摘要。构建开始前移除旧凭据；失败或构建期间源码变化时不生成新凭据。

`Check`/`Sync` 拒绝缺失或未知格式凭据、源码不匹配、必要产物缺失和任意非 game 产物 hash 变化。需要重新执行受控 `baseline:build`，不能手改凭据 hash 来接受来源不明的产物。凭据绑定本机已审查源码与当前输出，不是签名发行、跨机器可复现二进制证明或玩家存档版本协议。

上游生成的 `webgal-engine.json` 按解析后的内容核验，避免纯 JSON 行尾重写造成误判；其余被纳入的源码/产物仍按实际字节摘要核验。具体覆盖范围以脚本和凭据记录为准。

## 同步范围与作品影响

目标是 `vendor/WebGAL_Terre/packages/terre2/assets/templates/WebGAL_Template`。同步只管理 runtime dist 的非 `game` 顶层条目；先将模板 `game` 与其他不受管理的文件保留到候选目录，再复制已核验引擎。同步前后检查候选引擎、模板剧情及原模板未被并发修改，不扫描或改写作者作品目录。

**作者文件不变，不等于旧作品的运行引擎不变。** 没有自带 `index.html` 的普通作品使用共享模板运行/导出，更新模板也会改变这些旧作品的实际引擎。自带入口或衍生引擎的作品保留自己的引擎；该同步不升级它们，也不据此宣称其窗口问题已修复。

更新引擎或切换模板前先停止编辑器。脚本不会主动停止进程。单独重建编辑器且运行时一致时，`Sync` 跳过目录切换。请在独立测试工程中核对模板，保留作者原作与玩家存档。

## 目录备份与失败边界

仅在需要切换模板时，脚本才建立 `.local/runtime-sync/<时间戳-随机标识>/`。该目录保留以下内容。

- `staged-template/`：切换前已校验的候选；成功切换后移至内置模板路径。
- `previous-template/`：切换时保留的旧模板，不自动清理。
- `sync-result.json`：成功切换后记录来源摘要、引擎摘要、文件数、模板 game 摘要及备份路径。

候选校验失败时不切换原模板。切换先把原模板移到备份，再把候选移入；第二步失败时尝试恢复原模板。路径必须在当前工作区内且无链接/junction。两次目录移动不是跨断电的原子事务，也没有覆盖所有并发外部写入、磁盘满、锁占用或恢复失败场景。

中断后先停止服务，读取日志和对应 run 目录，确认当前模板、候选与备份的实际内容；不要删除 `previous-template` 或覆盖唯一副本来让检查通过。该备份是模板目录备份，不包含作者作品和玩家数据，也不替代它们的备份。备份会占用磁盘，需要在验证完成后由维护者明确管理。

## 第四轮历史证据边界

独立 runtime 的原裁切已复现；1280×720、1600×900 和 1280×960 重新打开存档菜单的回归已通过，后者保留正常上下留白。受控 Build 174.1 s；25 个引擎文件已 Sync，模板 game 逐文件 hash 不变。缺失凭据、源码凭据过期、额外产物三类负例均拒绝，临时改动已恢复。

runtime 单补丁已在 `--no-hardlinks --no-checkout`、无 alternates 的独立 clone 通过 18 项：0/1→1/1、幂等、临时 index 逆向回 base、fsck、开发树一致及两个真实 index 字节不变。最终树为 `8561dc40298a2b72704255d25325b0aefd2aa617`，本地报告为 `docs/evidence/local/round4/runtime-independent-replay.json`；此前 shared clone 报告保留作历史。

完整 editor:build 已完成 Check→前端/后端构建→Sync 25 文件，最终前端重编 2m53s 通过；Terre 三补丁独立重放 17 项也通过。仅含 game 的新作品实际 HTTP 请求验证 25 个引擎文件全部匹配凭据，实际游戏菜单 fixed/root (0,0,1280,720)/body 滚动 0。记录见 [第四轮证据](../evidence/2026-10-07-round4.md)。这些数字属于第四轮；DPI/全屏和新 Windows EXE 未由该轮验收，不能由独立浏览器或模板传播替代，也不能沿用为第五轮新存档协议的结果。

最新状态、命令与限制见 [TESTING.md](../TESTING.md) 和 [PROJECT_STATUS.md](../PROJECT_STATUS.md)。第五轮的精确版本与旧数据保留机制见 [SAVE_COMPATIBILITY.md](../SAVE_COMPATIBILITY.md)；跨版本旧档迁移仍未实现。

## 第七轮静态主图片保存门禁补丁

在前三份补丁原字节后追加 `0004-static-image-save-readiness.patch`，增量来源为第六轮完整树 `c7acf8bad114dd10bc29800b2af4920884d38c14`；锁定上游仍为 `d0318e6c4cdb8b04bb5d891f40368cff3c6efc85`，依赖和存档格式不变。第七轮完整清单是四份顺序补丁，前文 3/3 与第六轮 tree 属于历史结果。

| 来源 | 第七轮审查值 |
| --- | --- |
| `0004` SHA-256 | `26e2a99113bd084c4cefdce1f8bde0088ddb044416488e2deb7885bc23e07b86` |
| 四份补丁后的完整 tree | `77f3336c288448ccc5bc1a3986df91a91f3f79f8` |

生产改动涉及原生 PixiController、普通/快速保存共用的快照生成入口，以及 assetParsers 的 SVG 错误桥接。静态背景/立绘主请求在当前对象上记录 pending、ready、failed，setup 完成才 ready；对象 UUID 与本次请求身份隔离迟到结果。有限演出列表已清空但主图仍 pending/failed 时，普通和快速保存仍拒绝，旧槽不变；辅助口型/眨眼纹理不污染成功主图，状态不写入存档数据。

真实浏览器发现损坏 SVG 会发出原生 onError，但锁定 Pixi 的 SVGResource.load Promise 不结束，导致一直 pending。assetParsers 对实际 SVGResource 订阅 BaseTexture 的公开 error 事件并以原错误对象拒绝；成功、原生拒绝、同步抛错和事件失败均释放自身监听，迟到原生拒绝仍被消费。非 SVG 保留原加载路径，失败沿用纹理销毁与缓存清理；未修改 node_modules 或另写加载器。

图片加载仍与脚本及演出时钟独立。保留原生一次失败重试，不在每次 stage commit 重试同 URL 失败对象；修复资源后重开作品，或实际退场/换图后生成新请求。此补丁不是全场景资源事务，不暂停或回滚剧情；GIF/视频/模型、GPU 上下文丢失、永久无响应超时和自动检查点回退未覆盖。SVG onload 中零尺寸或 drawImage 的异步抛错若不发出 onError，也未覆盖；未加入超时。完整约定见 [舞台生命周期](../STAGE_LIFECYCLE.md)。

资源边界套件 **38/38**：原 28 项真实生产方法回归，加 10 项接真实锁定 Pixi 的 SVG/parser 回归。原 28 项加载第六轮原文件为 **6 通过 / 22 失败**；最终 38 项仅恢复桥接前 assetParsers 为 **31 通过 / 7 失败**。本地日志分别为 `docs/evidence/local/round7/resource-before-final-tests.log`、`resource-svg-before-final-tests.log` 和 `resource-svg-after.log`，日志不提交。

最终来源的 runtime **339/339**（含资源 38 项）回归通过，受控构建为 **Yarn 47.76 s / Vite 22.17 s**，记录 25 个引擎文件；实际 HTTP **25/25**、服务 **22** 项和最终补丁独立重放 **18/18** 通过。桥接前的 runtime 329 项及 Yarn 52.09 s / Vite 27.16 s 构建保留作历史结果。

浏览器已确认桥接前持续 pending 拒存；最终构建对损坏 SVG 显示明确 failed，普通/快速各自拒存，旧普通槽 1 字符串不变，快读仍到 R7-BASE。重走故障并换回 day 后，快档预览 R7-RECOVER，普通新槽 3 保存成功。这些子项不等于完整解码、导演预览或新 Windows 包验收。

```powershell
pwsh -NoLogo -NoProfile -File integrations/patch-tests/Test-RuntimePatchReplay.ps1 -Target WebGAL -ExpectedPatchCount 4 -EvidencePath docs/evidence/local/round7/runtime-independent-replay.json
if ($LASTEXITCODE -ne 0) { throw 'Runtime independent replay failed' }
```

上表最终 SHA 已在无 hardlinks/alternates 的独立 clone 完成 **18/18**，报告中的完整 tree 与开发树一致；不是沿用 SVG 桥接前的旧报告。检查包含四份顺序应用、幂等、完整树匹配、临时 index 逆序回到原版、开发工作树与两个真实 index 字节不变。源码重放不会自行改写共享模板或作品目录；本轮另完成受控构建、模板同步与实际 HTTP 摘要核对。Terre 最终导演补丁也按自身独立链完成 18/18，见 [补丁测试说明](../../integrations/patch-tests/README.md)。


## 第十六轮流程图请求重试边界（历史）

`saveGame`提供与显式存档共用的只读快照就绪检查，流程图保留瞬态请求到下一原生安全提交。请求绑定场景对象/key、会话、gameKey、storage epoch及初始化范围；先消费再异步保存，清除进度取消等待，永久错误一次。没有新增玩家存档请求队列，不改保存格式。

该轮动画结束本身不会主动重试，单句场景可能没有后续提交；此缺口由上文第十八轮原生就绪事件处理。已开始存储写入不能回滚。异步结果检查只限制后续写入与内存发布。稳定历史/流程图/快存恢复的GUI证据和运动历史重播边界分别记录，不将重播说成相位续播。

```powershell
pwsh -NoLogo -NoProfile -File integrations/patch-tests/Test-RuntimePatchReplay.ps1 -ExpectedPatchCount 6 -EvidencePath docs/evidence/local/round16/runtime-independent-replay.json
```

最终重放18/18和runtime6/6反向检查均通过，旧1–5补丁原字节不变。后续第十八轮0007以该六补丁完整树为增量基线，来源字段见上文历史条目；当前为第二十三轮八补丁树。
