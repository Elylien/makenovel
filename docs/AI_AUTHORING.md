# 本地 AI 创作工具与人工接力

本工具把现有 Terre 作者工作区提供给本地 AI 调用者：查询作品、命令、素材与源码，检查保存版本的场景引用，按稳定身份提出有限修改，查看差异，校验并提交。0.0.28 增加 `runStory` / `run-story`，用生产运行时执行有界的剧情控制流；独立桌面工作台也可发起同一操作。它使用同一份原生脚本、解析器和带版本的写入事务。没有内置聊天、模型服务或密钥托管；MCP 适配与自动视觉预览仍未由这些接口提供。控制流执行不绘制画面或播放声音，不能代替程序内 F6 与独立玩家验收。

游玩期的分支入口和玩家连接见[自由表达分支](RUNTIME_AI_BRANCH.md)。本页描述创作期接口。

## 入口与可用范围

可以启动正式 Studio 后用包内 Node 和 CLI 调用，也可以在开发仓库按项目 README 安装锁定依赖并启动受控编辑器。开发仓库命令在项目根目录执行。为保持旧调用兼容，未指定 origin 时仍连接 `http://127.0.0.1:3001`；独立 Studio 通常使用 **3011**，因此下文网络示例显式传 `--origin http://127.0.0.1:3011`。如果设置过自定义端口，应使用该端口。工具不扫描端口、不自动切换工作区、不自动连接提案里的地址，也不连接远程域名或携带账号凭据的URL。

先用离线发现入口了解接口，再只读核对选中的服务：

```powershell
node integrations/author-tools/cli.mjs discover
node integrations/author-tools/cli.mjs source --help
node integrations/author-tools/cli.mjs help commit
node integrations/author-tools/cli.mjs schema --name operations
node integrations/author-tools/cli.mjs schema --name proposal
node integrations/author-tools/cli.mjs schema --name route-plan
node integrations/author-tools/cli.mjs doctor --origin http://127.0.0.1:3011
```

`discover` 返回28个命令的API名称、必填/默认选项、示例、读写影响和结果判读规则；`<命令> --help` 与 `help <命令>` 均为离线 JSON。`schema` 不加名称时列出九份schema：`operations`、`proposal`、`route-plan`、`project-creation`、`scene-creation`、`asset-import`、`asset-change`、`config-changes`、`performance-preset`。提案schema是审阅辅助，不是手工拼造提案或跳过原生校验的途径；节点身份、源码字节限制、解析语义、摘要与操作重放仍由实际工具核对。路线变量字符串、作品名与路径的实际长度上限按UTF-16单元计数，schema的Unicode码点 `maxLength` 仅为外层范围，含非BMP字符时仍须通过实际校验。

`doctor` 只访问明确选中服务的profile和作品目录；追加 `--game '<真实gameName>' --path game/scene/start.txt` 会核验该保存版本的字节修订和工作区身份。返回 `connected:true` 仅证明 `verified` 列出的读取接口；`unverified` 明确保留写入、GUI草稿、视觉预览、播放器和导出的未验证范围。`readOnly:true` 表示不写作品/配置、不迁移资料库；原生status读取可能确保服务目录存在，因此不代表整个文件系统零写入。profile前后变化会拒绝诊断。失败仍走结构化stderr/退出码1，附所选origin及3011提示，不尝试备用服务。

正式创作包不要求系统安装 Node。PowerShell 示例中替换实际包路径后，使用包内固定入口即可；无需启动浏览器：

```powershell
$studioRoot = 'E:/实际路径/MakeNovel Studio <构建目录>'
& "$studioRoot/resources/node/node.exe" "$studioRoot/resources/author-tools/cli.mjs" discover
& "$studioRoot/resources/node/node.exe" "$studioRoot/resources/author-tools/cli.mjs" doctor --origin http://127.0.0.1:3011
```

后续将 `node integrations/author-tools/cli.mjs` 换成上述两个包内路径即可，参数和JSON契约相同。包内CLI对应其制包时的版本；旧包不会自动出现新增命令。

```powershell
node integrations/author-tools/cli.mjs capabilities
node integrations/author-tools/cli.mjs commands
node integrations/author-tools/cli.mjs projects --origin http://127.0.0.1:3011
node integrations/author-tools/cli.mjs scenes --origin http://127.0.0.1:3011 --game '<gameName>'
node integrations/author-tools/cli.mjs inspect --origin http://127.0.0.1:3011 --game '<gameName>' --entry game/scene/start.txt
node integrations/author-tools/cli.mjs assets --origin http://127.0.0.1:3011 --game '<从projects取得的gameName>' --category all
node integrations/author-tools/cli.mjs source --origin http://127.0.0.1:3011 --game '<gameName>' --path game/scene/start.txt
```

`capabilities`给出当前可调用操作及限制；`commands`从锁定原生定义读取命令，并区分能查询和本工具能插入的命令。`assets` 只列各类别第一层目录的文件元数据；看见文件不等于它已成功解码或可播放。`source`返回完整原文、字节修订、工作区身份、原生诊断和节点身份，查询不执行剧情。

所有修改按 `nodeId` 定位，不依赖行号。诊断行号目前沿用两种原生约定：`source.nodes` 的 `startLine` / `markerLine` 从0计数，`analysis.blocks.startLine` 从1计数；比较显示位置时须先换算，不能把两者直接当成同一行号。

`scenes` 返回作品内普通小写 `.txt` 的递归目录，条目为 `path`、`relativePath`、`name`，跳过隐藏条目；它只读元数据，不读取源码或取得原子工作区快照。`inspect` 返回 `scenes`、`routes`、`diagnostics` 和 `summary`，问题及引用的 `line` 从 1 计数。默认入口是 `game/scene/start.txt`；指定入口只核对它是否存在，不会缩小检查范围。检查包含重复标签、缺失标签和缺失场景；条件只保留表达式，动态目标和无法静态确定的内容给出提示。调用方必须检查 `summary.errorCount` 与 `diagnostics` 的严重程度，不能把命令成功或目标文件存在写成路线可达。`executed:false` 明确表示没有执行剧情。

`routes.resolution` 为 `resolved`、`missing`、`invalid`、`dynamic`、`ambiguous` 或 `unknown`；`resolved` 仅表示静态引用存在。场景路径按运行时的 `game/scene` 根目录解释，不相对于调用场景所在子目录；高级选择沿用生产 parser 的原有分隔符语义，不恢复被原解析丢失的片段。外部场景 URL 不请求，未知/高级指令及未计算的条件有明确警告。完整 JSON 契约与例子见[作者工具 README](../integrations/author-tools/README.md)。

场景清单、剧本查找和对白批改中的 `path` 使用磁盘原名。已有的 `game/scene/100% 完成.txt` 和 `game/scene/支线%20/夜班.txt` 可直接读取与查询。

`insertBefore` 插入场景媒体语句时，请按 URL 书写素材路径。文件名中的 `#`、`%` 和分号分别写成 `%23`、`%25` 和 `%3B`。例如磁盘文件 `夜#景%20;终.png` 写成 `changeBg:夜%23景%2520%3B终.png;`。提案保留语句原文，校验和提交时只解码一次，使用磁盘原名核对素材。

检查前后复核目录、工作区身份和每个场景修订，发现变化即拒绝混合报告。这是两次读取验证，不是跨文件原子快照；报告属于当时的保存版本，后续编辑后需要重新检查。当前检查有 30 秒整体时间、512 场景、256 目录、16 层目录、累计 16 MiB 源码等边界；超限明确失败，不悄悄返回一个看似完整的部分结果。

场景修改操作有四类：

| 操作 | 输入与行为 |
| --- | --- |
| `registerIds` | 为已知、可编辑且缺少身份的命令登记新ID；保留已有ID和未知高级邻居。提交后重新读取，不在同批猜测刚生成的ID |
| `patchDialogue` | 由实际 `nodeId` 精确定位并替换有限单行对白正文，保留说话人、参数、注释与其他字节；不能用行号或相同文字代替身份 |
| `insertBefore` | 在观察到的节点前或 `null` 所代表的文件末尾插入一条允许的原生命令，分配新的身份；不会沿用传入旧ID |
| `insertPreset` | 用与图形编辑器相同的预设构建器生成一条演出，再按相同节点身份与提案事务插入；不能传任意动画帧替代预设 |

插入集合为 `say`、`changeBg`、`changeFigure`、`bgm`、`playEffect`、`wait`、`end`、`label`、`jumpLabel`、`setVar`。命令存在不代表所有动态参数都支持；不明确或需要高级源码处理的输入会被拒绝。`choose`、`callScene`、`changeScene` 可查询、诊断和静态检查引用，本批不通过提案插入；已有脚本可由下述路线接口按实际条件执行。图形分支向导已有条件及跨场景入口；0.0.30另提供下面的受控新建作品和场景接口。

## 查找已保存的剧本

使用 `search-story` 搜索一部作品所有场景的已保存原文。参数 `--query` 接收单行字面量，空格和标点按原文匹配。需要区分大小写时加 `--case-sensitive true`。

```powershell
node integrations/author-tools/cli.mjs search-story --game 'my-game' --query 'changeBg' --origin http://127.0.0.1:3011
```

`totalMatches` 统计整部作品出现次数，`totalLines` 统计命中的物理行。用 `--offset` 和 `--limit` 按命中行翻页，默认每页 50 行。连续翻页时，将第一页的 `searchRevision` 传给 `--search-revision`。收到 `SEARCH_CHANGED` 时从第一页重新查找。每条结果含场景路径、源码修订、从 1 开始的行列、原文摘要及其 UTF-16 高亮区间。定位或准备修改前，用 `source` 核对同一资料库和场景修订。

## 跨场景查找素材引用

用 `asset-references` 查某张图出现在哪些场景，或找出哪些对白缺少配音。该命令从当前作品的已保存场景读取引用，返回与 Studio 工作台相同的清单。

```powershell
$origin = 'http://127.0.0.1:3011'
$report = node integrations/author-tools/cli.mjs asset-references --origin $origin --game my-game | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw '素材引用查询失败' }
$report.references | Where-Object path -eq 'game/background/第一章/背景.png' | Select-Object scenePath, line, raw
$report.references | Where-Object { $_.command -eq 'say' -and $_.category -eq 'vocal' -and $_.status -eq 'missing' } | Select-Object path, scenePath, line, raw
```

`scenesScanned` 是读取的场景数。每条引用返回素材类别、原始路径表达式 `expression`、场景路径 `scenePath`、从 1 开始的语句首末物理行 `line` / `endLine`、有效的已登记身份 `nodeId`（可为空）、原句 `raw` 和场景字节修订 `sceneRevision`。同一素材出现两次会列出两处位置。编辑场景后重新查询即可获得新位置。

本地静态引用给出作品相对路径 `path` 和 `present` 或 `missing`。变量路径标为 `dynamic`，外部地址标为 `external`，无法静态定位的目标标为 `unresolved`。后三类保留表达式供作者复核，`path` 为 `null`。报告只覆盖已识别的场景语句，配置、模板及未保存草稿另行检查。

原生 `playEffect` 和对白配音都从 `game/vocal/` 取文件。插入音效的提案也检查这个目录。若旧版提案把音效列为 `se`，重新用原 `operations.json` 生成并审阅提案。旧提案在重放检查时会报告 `PROPOSAL_CONTENT_MISMATCH`，保留原文件供对照。

## 替换、删除、移动与撤销素材

`asset-change` 支持单文件替换、删除、移动，以及批量改名和目录移动。换图时先预览哪些场景、配置项或模板会受影响，提交后这些位置继续使用原素材路径。删除只对没有直接引用、可能引用或其他阻止原因的目标开放，提交时将文件移至系统回收站。换图和删除都针对作品已保存的内容。

```powershell
$origin = 'http://127.0.0.1:3011'
$workspace = node integrations/author-tools/cli.mjs workspace --origin $origin | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw '无法读取作品库' }
$target = @('asset-change', '--origin', $origin, '--workspace', $workspace.workspaceId, '--game', 'my-game', '--path', 'game/background/第一章/背景.png')
$replace = $target + @('--operation', 'replace', '--file', 'E:/创作素材/新版背景.png')
$plan = node integrations/author-tools/cli.mjs @replace --mode preview | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw '无法生成素材变更预览' }
$plan.impacts | Format-Table sourcePath, line, kind, certainty, raw, reason
$plan.blockers
```

核对 `current` 与 `replacement` 中的大小和 SHA256，按行查看 `impacts`。其中 `direct` 表示直接引用，`possible` 表示可能使用该文件，`line` 可为空。所选新文件应与目标同格式，最大 16 MiB。`.jpg` 和 `.jpeg` 视为同一格式。预览的 `canCommit` 为真时，可用对应的 `planHash` 和同一份新文件提交。

```powershell
if ($plan.canCommit) {
  node integrations/author-tools/cli.mjs @replace --mode commit --plan-hash $plan.planHash
}
```

删除时改用 `--operation delete` 并省略 `--file`，先执行 `--mode preview`。阅读该次预览的 `impacts`、`blockers` 与 `canCommit` 后，再将该次摘要用于提交。目标、来源内容或引用发生变化时应重新预览。成功提交返回 `committed:true` 和 `requiresReseal:true`，需要交付新版游戏时重新封存和导出。命令超时或连接中断后可用 `asset-catalog` 核对目标存在性及字节修订。

### 改名或移动一个素材

使用与上面相同的 `$target`，其中 `--path` 始终是移动前的作品相对路径。先保存编辑器草稿和配置，确认没有其他进程写入作品。示例只生成预览。

```powershell
$move = $target + @('--operation', 'move', '--to', 'game/background/第一章/背景二.png')
$review = node integrations/author-tools/cli.mjs @move --mode preview | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw '无法预览移动' }
$review.impacts | Format-Table sourcePath, line, raw, reason
$review.blockers
```

- `--to` 是完整的新路径。目标必须在当前类别下已存在的目录内。单文件上限 128 MiB。保留原扩展名，避免仅改变大小写。遇到目录链接、重名、模板、动态或无法精确改写的引用时先处理阻止项。
- 核对剧本、配置、署名与立绘校准的差异。确认 `canCommit` 后，执行 `node integrations/author-tools/cli.mjs @move --mode commit --plan-hash $review.planHash`，记录结果里的 `moveId`。检查退出码，再重新读取目录和受影响的文件。
- 撤销时将操作参数改成 `--operation undo-move --move-id <moveId>`，保留原 `--path`，省略 `--to` 和 `--file`。先预览，再用**撤销预览自己的** `planHash` 提交。连续改名从最近一次开始。
- 中断后用 `asset-catalog --origin $origin --game my-game --category figure --scope moves` 只读移动记录，按实际情况替换作品名和类别。返回值标明 `coverage: "move-history"`，不含素材清单和目录修订。即使素材目录超出扫描限额，仍可查找 `moves`，按记录用 `undo-move` 预览恢复。遇到后续编辑或版本冲突时，保留原文件、目标文件及资料库下的 `.makenovel-asset-moves` 备份。确认无误再重新封存和交付。

### 批量改名或移动目录

先读 `asset-catalog`。用 `assets` 选择文件，`directories` 也列出空目录。目录清单的 `revision` 只覆盖文件，提交依据是本次预览的 `planHash`。下列命令使用上面的 `$origin` 和 `$workspace`，将作品名和路径改成实际值。

批量操作使用 UTF-8 JSON 数组，每项指定一对作品相对路径。把清单保存在作品目录外。

```json
[
  { "path": "game/figure/A.png", "destination": "game/figure/立绘/01.png" },
  { "path": "game/figure/B.png", "destination": "game/figure/立绘/02.png" }
]
```

```powershell
$common = @('asset-change', '--origin', $origin, '--workspace', $workspace.workspaceId, '--game', 'my-game')
$batch = $common + @('--operation', 'move-batch', '--file', 'E:/创作素材/mapping.json')
$folder = $common + @('--operation', 'move-folder', '--path', 'game/figure/立绘', '--to', 'game/figure/角色')
$operation = $batch   # 整个目录移动时改用 $folder
$review = node integrations/author-tools/cli.mjs @operation --mode preview | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw '素材预览失败' }
$review.mappings | Format-Table path, destination, size
$review.directories
$review.diffs | Format-Table path, line, before, after -Wrap
$review.blockers
```

- `move-batch` 从第一项读取原路径。API 调用显式传入首项的 `path` 和整个 `mappings` 数组。确认提交时传入原清单和对应的预览摘要。支持在同一类别下新建目标子目录。
- `move-folder` 传目录路径，无需清单。原目录和新目录不能互相包含。新目录必须不存在，空子目录会保留。链接、非媒体附属文件、动态或无法确定的引用将阻止提交。
- 预览的 `changedLines` 是差异总行数，`diffs` 提供前 100 行，每侧最长 512 个字符。可同时核对 `impacts`、`files` 与 `directories`。禁止覆盖、交换或仅更改大小写。
- 每批最多 256 个媒体文件、512 MiB、4,096 处引用和 128 份引用文件（合计 16 MiB）。单个文件最多 128 MiB。子目录深度不超过 16 层。
- 确认预览后，在 `canCommit` 为真时执行 `node integrations/author-tools/cli.mjs @operation --mode commit --plan-hash $review.planHash`。检查退出码并记录 `moveId` 和 `path`。撤销时沿用单文件的 `undo-move` 流程，原路径取该记录的 `path`，每次恢复一整批。

## 素材、配置与演出预设（0.0.31）

访问已有作品时，CLI 的 `--game` 和 JSON 的 `gameName` 均使用作品文件夹的原名。例如用 `--game '作品100%'` 读取已导入作品的素材目录。`作品%20版` 和 `作品 版` 是两个不同的作品。

新增六个命令：`asset-catalog`、`import-asset`、`config`、`config-update`、`presets`、`preset-operations`。它们使用同一作者资料库；修改不会自动封存或控制玩家。此处说明实现契约，实际程序包和 Computer Use 结果由当轮测试记录登记。

`asset-catalog --game <作品> --category all` 递归读取普通文件，返回每个文件的 `path/size/revision`、目录 `revision`、`workspaceId`、缺失类别与限额。隐藏文件不列出，链接/联接拒绝；上限4096文件、256目录、16层、单文件128MiB、累计512MiB，可选单类别缩小读取。逐文件/目录前后复核不是跨目录原子快照，也不证明素材解码或播放成功。旧 `assets` 保留顶层查询兼容。

`import-asset` 从本地二进制 `--file` 导入不存在的 `game/<category>/<file>`，支持中文子目录。传入已观察的 `--workspace`，HTTP/JS 另显式指定 `expectedRevision:null`。图像支持 PNG、JPEG、WebP、GIF 和 BMP。音频支持 MP3、WAV、Ogg、Ogg Opus（.opus）、FLAC、M4A、AAC（ADTS 或 ADIF）和 WebM，视频支持 MP4 和 WebM。服务器按类别、扩展名和基本文件签名核对，文件须非空且最多 16 MiB。HTTP 使用标准 base64，服务器的 50 MiB 请求上限可容纳编码后的内容。导入采用唯一临时文件、同步写入和无覆盖硬链接发布，并发导入同名文件时只允许成功创建一次。完整解码由播放器验证。

```powershell
$origin = 'http://127.0.0.1:3011'
$workspace = node integrations/author-tools/cli.mjs workspace --origin $origin | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw '未能读取作者库身份' }
node integrations/author-tools/cli.mjs import-asset --origin $origin --game my-game --workspace $workspace.workspaceId --path 'game/background/第一章/背景.png' --file 'E:/创作素材/背景.png'
node integrations/author-tools/cli.mjs asset-catalog --origin $origin --game my-game --category background
node integrations/author-tools/cli.mjs config --origin $origin --game my-game
```

`config` 返回 `game/config.txt` 原文、字节revision、workspaceId、原生解析字段及可编辑规则。`config-update` 接受 `--changes` JSON对象、`--revision`、`--workspace` 和明确的 `--mode preview|commit`。支持 `Game_name`、`Description`、`Package_name`、`Title_img`、`Title_bgm`、`Game_Logo`（字符串数组）和 `Textbox_theme`；`Game_key`及未知字段不能修改。只替换指定字段值或追加缺失字段，保留其余原文、BOM、换行和尾注；重复/含选项的目标字段拒绝，身份字段必须恰好一个。值为可无损表示的单行字符串，拒绝分号/竖线/控制字符/原生参数分隔符；资源必须是已存在的安全相对路径，空标题资源或空Logo数组可清空对应配置。

例如 `changes.json` 为 `{"Game_name":"新作品","Title_img":"第一章/背景.png"}`。先读取配置取得修订，再用同一组参数预览和提交：

```powershell
$config = node integrations/author-tools/cli.mjs config --origin $origin --game my-game | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw '未能读取配置' }
node integrations/author-tools/cli.mjs config-update --origin $origin --game my-game --workspace $config.workspaceId --revision $config.revision --changes changes.json --mode preview
# 按现有任务授权审阅预览的 changes/text/proposedRevision 后执行：
node integrations/author-tools/cli.mjs config-update --origin $origin --game my-game --workspace $config.workspaceId --revision $config.revision --changes changes.json --mode commit
```

预览返回 `committed:false`。提交时再次解析原生配置、检查资源和版本，然后写回选定字段，保留无关原文。修订过期返回 `REVISION_CONFLICT`。界面和 CLI 共用同一套修订检查，`requiresReseal` 表明作品是否需要重新封存。检查后再由外部进程修改配置资源，仍可能与提交发生竞争。预览与提交按既有任务授权分别执行。

作者在快选或完整配置页输入的草稿保存在当前 Studio 用户配置中。CLI 读取的是磁盘上的已保存版本。如果 CLI 在作者编辑期间写入配置，重开作品后可查看原值、磁盘值和草稿，选择恢复后再显式保存。这一步只写回草稿改过的字段。[配置草稿恢复](DESKTOP_GUIDE.md#重新打开作品后恢复配置草稿)

`presets` 列出与图形编辑器共用的11个预设：跳一下、左右晃动、点头、震动；背景淡入、左滑、柔焦、直接出现；立绘淡入、左入、右入。动作从当前立绘位置执行，目标须已显示；参数范围由目录和schema返回，默认 `next:true` 会与后续对白重叠。转场使用本作品已有背景/立绘资源，旧对象仍按它之前的退场配置退出。

将 `{"presetId":"motion-jump","target":"fig-left","next":false}` 存为 `jump.json`，用实际节点身份生成提案输入：

```powershell
node integrations/author-tools/cli.mjs presets
node integrations/author-tools/cli.mjs preset-operations --input jump.json --before '<实际节点ID>' --out jump-operations.json
node integrations/author-tools/cli.mjs propose --origin $origin --game my-game --operations jump-operations.json --out jump-proposal.json
node integrations/author-tools/cli.mjs review --proposal jump-proposal.json
node integrations/author-tools/cli.mjs validate --origin $origin --proposal jump-proposal.json
# 使用 review 返回的精确摘要调用原有 commit。
```

`preset-operations` 只创建可选的新operations文件，不改作品；输出为 `insertPreset`，重复输出路径拒绝。提案审阅与提交都重新调用同一构建器、分配/核对节点身份并保留其他源码。它不会开放任意 `setTempAnimation` 帧JSON。安全子目录素材可用于 `insertBefore` 或预设，校验通过递归目录核对。控制流 `run-story` 仍不渲染动作/转场，实际效果须在程序内预览。

HTTP均位于 `/api/manageGame/`：POST `authorAssets`、`importAuthorAsset`、`authorConfig`、`updateAuthorConfig`。JS对应 `listAssetCatalog(client,{gameName,category?})`、`importAsset(client,{gameName,path,contentBase64,expectedWorkspaceId,expectedRevision:null})`、`readConfig(client,{gameName})`、`updateConfig(client,{gameName,changes,expectedRevision,expectedWorkspaceId,mode})`；离线 `getPresets()` 与 `createPresetOperations({preset,beforeNodeId:null|实际ID})`。文件导入失败看 `created`；发布后清理失败可能已成功，先用目录读取核实，不盲目重复。最多留下本次空父目录/隐藏临时文件，不覆盖原文件或自动清理旧残留。

## 创建作品与场景

先调用 `workspace` 取得所选资料库的 `workspaceId`，明确把该值传给每次创建。它与 `source.workspaceId` 是同一个身份；工具不会根据名称、端口或先前提案自动选择另一个库。`workspace.creation.project` 指明本平台能否原子创建作品，`creation.scene` 指明是否支持场景创建。

```powershell
$origin = 'http://127.0.0.1:3011'
$workspace = node integrations/author-tools/cli.mjs workspace --origin $origin | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw '未能读取作者库身份' }
node integrations/author-tools/cli.mjs create-project --origin $origin --workspace $workspace.workspaceId --game my-game --title '新作品'
# chapter.txt 是调用方已准备并审阅的 UTF-8 原生场景源码。
node integrations/author-tools/cli.mjs create-scene --origin $origin --workspace $workspace.workspaceId --game my-game --path 'game/scene/第一章/场景一.txt' --file chapter.txt
node integrations/author-tools/cli.mjs source --origin $origin --game my-game --path 'game/scene/第一章/场景一.txt'
```

API为 `getWorkspace(client)`、`createProject(client, { gameName, title, expectedWorkspaceId })` 和 `createScene(client, { gameName, path, text, expectedWorkspaceId })`。对应HTTP为GET `authorWorkspace`、POST `createAuthorProject`、POST `createAuthorScene`，均在 `/api/manageGame/` 下；HTTP创建场景另要求显式 `expectedRevision:null`，表示调用者期望目标不存在。创建是任务授权下的明确写入，无额外提案阶段；修改已存在场景仍必须走提案/审阅/校验/提交，不以创建绕开版本保护。

`create-project` 用随包的 `MakeNovel_Blank` 模板、常用动画和空素材目录创建独立作品。默认入口 `game/scene/start.txt` 只有 `end;`，请在结束前插入内容。每个作品得到独立随机 `Game_key`，首次封存才会生成 `projectId`。成功返回 `created:true`、`gameKey`、工作区身份、模板来源和入口修订，不自动封存或导出。

服务在隐藏目录完成准备，再通过 Windows 的禁止覆盖式重命名发布。其他系统返回 `PLATFORM_UNSUPPORTED`。模板只接受普通文件和目录，最多 10000 个文件、256 MiB、24 层。CLI 最多等待 60 秒。

`create-scene` 只创建不存在的普通 `game/scene/*.txt`，可建立中文子目录；正文通过同一原生解析/身份检查，未知高级命令拒绝。UTF-8、BOM、CRLF和已有节点身份逐字节保留，不自动生成/替换ID。成功返回完整保存源码、revision、workspaceId和原生诊断。以临时文件加无覆盖硬链接发布；文件系统不支持硬链接时明确失败，不退回覆盖。失败可能留下本次创建的空父目录，源码目标仍不会被覆盖。新场景出现后在GUI刷新场景目录即可编辑；创建不会自动改写旧入口或插入跳转。

同名创建或并发创建只能有一方成功，另一方返回 `TARGET_EXISTS` / `WRITE_LOCKED`。路径穿越、百分号伪装、保留设备名和符号链接/联接拒绝。异常结果里的 `created` 区分已发布后清理失败与发布前失败；传输中断可能已成功，先用 `projects/scenes/source` 重读。崩溃遗留隐藏暂存目录/锁不会自动删除或猜测过期；应核对作品与创建状态后再处理，不能盲目重试或清理。底层非协作进程仍可能修改文件系统，检查不等于跨进程内容比较交换或断电耐久性保证。

## 有界执行一条保存版本路线

将以下对象保存为 UTF-8 `route-plan.json`，把 `gameName` 换成真实作品名。序号从 1 开始，指向每次实际可见的选项；隐藏选项不占序号，灰色禁用选项不能选。

```json
{
  "gameName": "my-game",
  "entryPath": "game/scene/start.txt",
  "initialVariables": {},
  "initialGlobals": {},
  "choices": [1, 2],
  "maxSteps": 256,
  "presentation": "stop",
  "seed": 0
}
```

```powershell
node integrations/author-tools/cli.mjs run-story --origin http://127.0.0.1:3011 --plan .local/author-proposals/route-plan.json
```

端口应与当前本地 Terre 服务一致；例中 3011 是桌面常用端口。JavaScript 调用为 `runStory(client, plan)`，完整字段、报告和包内来源说明见[路线执行 README](../integrations/story-runner/README.md)及[作者工具 README](../integrations/author-tools/README.md)。它读取整份已保存场景目录，执行不可变的内存快照，再复核目录、工作区和所有修订；检测到变化即拒绝结果。它不提交源码、不封存、不读取或改写玩家存档，也不使用未保存的作者输入稿。

每次都从给定初态重新开始。选择序列耗尽时，`status=choice-required` 与 `pendingChoice` 返回实际可见选项；追加序号后重新调用，不是恢复隐藏的播放器会话。报告包括实际经过的对白、选择、逐步位置、节点身份、最终变量及省略项，固定标注 `coverage=headless-native-control-flow`。`trace` 记录执行器访问，条件为假的语句被访问不等于其命令已执行。

默认 `presentation=stop` 遇到演出指令即停止。明确选择 `record-and-skip` 才允许记录并略过受支持的背景、立绘、声音等演出操作；走到结尾仍报告 `completed-with-omissions`，不能写成完整画面播放通过。未知/高级语句、不支持的交互、外部或越界场景以及 `$stage` / `$userData` 状态读取均明确拒绝，不能把宿主替身的默认值当成剧情事实。`end` 只观察为结束命令，不执行标题或持久化副作用；`scene-exhausted` 与明确 `end` 分开报告。

循环按真实执行器访问次数计数，默认 256 步、最多 1000 步；整体 30 秒包括读取、执行和复核，单次 worker 有内存边界，报告最多 4 MiB。`blocked`、`limit-reached` 和 `choice-required` 都是有效内容报告，CLI 仍可退出 0；必须检查 `status`、`reason` 与 `omissions`。输入、传输、版本竞争、超时或 worker 故障走 stderr/退出码 1，不返回伪完整结果。这些结果只覆盖明确初态和选择序列，不证明所有路线可达。

## 一次可审阅修改

先让作者保存当前编辑，或明确保留未保存草稿。工具读取磁盘版本，不读取编辑器内存中的未保存内容。下面的目录只放本地提案，不进入Git：

```powershell
New-Item -ItemType Directory -Path '.local/author-proposals' -Force
```

根据刚读到的节点身份创建UTF-8 `operations.json`。示例中的两个ID是占位符，须替换为 `source` 实际返回的ID：

```json
[
  { "type": "patchDialogue", "nodeId": "observed.dialogue.id", "text": "修订后的对白。" },
  { "type": "insertBefore", "beforeNodeId": "observed.next.id", "statement": "say:新增的对白。 -speaker=角色名;" }
]
```

若没有可靠ID，先以 `[{"type":"registerIds"}]` 做单独提案，按下述流程提交，再重新读取身份。不要按台词相似度补造ID。

```powershell
node integrations/author-tools/cli.mjs propose --origin http://127.0.0.1:3011 --game '<gameName>' --path game/scene/start.txt --operations .local/author-proposals/operations.json --out .local/author-proposals/proposal-01.json
node integrations/author-tools/cli.mjs review --proposal .local/author-proposals/proposal-01.json
node integrations/author-tools/cli.mjs validate --origin http://127.0.0.1:3011 --proposal .local/author-proposals/proposal-01.json
```

`propose`只创建新提案文件，拒绝覆盖同名文件，不修改作品。提案包含目标、基准原文与修订、操作、预期结果、差异和摘要。`review`重新执行声明的有限操作，核对提案内容与差异，输出可复查的 `proposalHash`。调用方应核对目标、修改范围及差异；如果要改变提案，就重新生成并审阅。

`validate`重新核对当前源码和工作区，检查涉及的资源目录，并给出 `valid`、`diagnostics` 和 `resourceChecks`。命令成功返回JSON不等于 `valid: true`；存在缺素材等错误时不能提交。静态诊断和目录存在性检查都不会执行剧情。

确认差异和验证结果后，将 `review` 输出的完整摘要传给提交命令：

```powershell
node integrations/author-tools/cli.mjs commit --origin http://127.0.0.1:3011 --proposal .local/author-proposals/proposal-01.json --review-hash '<review输出的proposalHash>'
```

提交再次校验提案、当前版本、工作区与素材，携带精确的 `expectedRevision` 和 `expectedWorkspaceId`。引入素材的提案由 `saveSceneWithAssets` 在同一作品写锁内复核所需文件并保存场景；如果已经删除了素材，提交返回 `MISSING_RESOURCE` 并保留原稿。其他提案沿用 `saveTextSnapshot`。成功结果包含 `committed: true`、新修订及 `requiresReseal: true`。审阅摘要绑定此次操作的具体内容。远程调用方的身份认证需要独立提供。

提交后在编辑器重开或重新读取场景，确认图形与源码视图一致；编辑器已有旧草稿时，保留其冲突副本，不强行覆盖。用原生预览检查实际行为。对正常玩家路径做验收前，应停止该作品写入，再按 [存档与封存规则](DESKTOP_GUIDE.md#保存封存与导出游戏) 显式更新清单并重新打开播放器；工具不会自动封存或绕过玩家版本隔离。

## 人工与 AI 接力

图形编辑器、源码编辑器和 CLI 共用已保存的原生脚本、稳定节点 ID 与按修订写入的事务。GUI 重新获得焦点或点击“检查磁盘版本”时会读取新版本。没有本地修改时可载入，存在未保存草稿时显示冲突并保留草稿。CLI 读取磁盘版本，GUI 后续编辑过的场景需要重新生成提案。

1. AI先查询真实源码和素材，提出一段有限修改，审阅并提交。
2. 作者在原生图形编辑器或源码编辑器中微调、保存；若原页仍是旧版本，先按冲突提示保留草稿和重新读取。
3. AI重新调用 `source`，使用作者保存后的修订和保留的稳定ID制作新提案，再审阅和提交。
4. 保存接力前后原文与修订，检查注释、未知邻居、BOM、换行和节点身份，随后走正常预览、封存及播放路径。

第二步之后不能继续提交第一步遗留的提案。即使节点ID相同，文本修订变化也必须重新读取。测试程序里替换字符串只覆盖版本边界，不代替作者真实操作或系统中文输入法验收。

## 当前操作覆盖

| 作者操作 | 本地AI可用入口 | 仍有的边界 |
| --- | --- | --- |
| 作品、场景、源码、节点、命令和素材查询 | `projects/scenes/source/commands/assets/asset-catalog/asset-references` | assets 列顶层，asset-catalog 递归列文件，asset-references 给出已保存场景中的引用位置 |
| 静态检查与指定路线控制流 | `inspect/run-story` | 路线报告不绘制画面、不播放声音、不控制真实玩家 |
| 修改有限对白、登记ID、插入命令/预设 | `propose/review/validate/commit`，`presets/preset-operations` | 单场景四种操作；没有任意源码替换、节点删除/重排或完整分支向导协议 |
| 新建作品/场景 | `workspace/create-project/create-scene` | 明确工作区、只创建不存在目标；Windows项目原子发布，场景保留原生源码字节；不自动接入入口、封存或导出 |
| 新增媒体与有限配置修改 | `import-asset/config/config-update` | 媒体16MiB、仅新增；配置明确预览/提交及workspace/revision，Game_key只读 |
| 单文件替换与删除、批量改名、目录移动 | `asset-change` | 预览后按摘要提交，移动支持撤销与中断恢复，删除受直接和可能引用保护 |
| 非媒体资源重命名、模板修改 | Terre 内部 HTTP 端点 | 此作者 CLI 尚未覆盖 |
| 作品封存/验证 | 开发仓库 `npm.cmd run game:seal -- -GamePath <作品根目录> -Action Verify/Init/Update`；包内 `resources/game-manifest/cli.mjs` | 独立工具，不属于author-tools命令；显式停止作者写入后封存，需遵守原工具的参数和结果格式 |
| Windows游戏导出 | 开发仓库 `npm.cmd run game:export -- -GamePath <作品根目录> -OutputName <名称>`；Studio菜单 | 导出工具有独立构建/来源要求，未与author-tools的JSON错误契约统一 |
| 真实预览窗口、从指定句播放、播放器菜单/存档 | 当前使用原生界面 | 此CLI无视觉预览和玩家控制端点；控制流报告不能取代这些操作 |

因此 Codex 等可以直接通过CLI/JavaScript API查询、提案、写入已支持的内容并得到结构化返回，无需为这些操作使用 Computer Use；当前仍不能通过这组接口操作全部界面功能。项目没有内置模型聊天或MCP服务；这与外部AI能调用本地工具是不同能力。若需完整覆盖，应逐项扩展受控契约、冲突处理和验证，而不是绕过保存事务直接覆盖作者文件。

## 拒绝、冲突和恢复

| 结果 | 处理 |
| --- | --- |
| `REVISION_CONFLICT` | 保留原提案和当前作者内容，重新读取后重新提案；不把摘要或revision改成新值来强行覆盖 |
| `WORKSPACE_CHANGED` | 确认当前作者工作区，再重新读取。相同路径和相同文字也不能证明是同一工作区 |
| `TARGET_EXISTS` / `WRITE_LOCKED` | 创建目标已存在或被创建锁占用；保留现有内容，读取目标确认状态，不改名覆盖或自动删除锁 |
| `CREATION_FAILED` / `LOCK_CHANGED` | 检查 `created`、目标和源码；发布后的清理失败可能已经生成作品/场景，不能盲目重复 |
| `PLATFORM_UNSUPPORTED` / `UNSAFE_TEMPLATE` / `TEMPLATE_CHANGED` | 先处理明确的平台或安装模板问题，目标不应被覆盖；不使用旧无版本端点替代受控创建 |
| `RESOURCE_NOT_FOUND` / `PROPOSAL_VALIDATION_FAILED` | 根据结构化诊断补齐素材或修正操作，重新校验；目录存在性仍需实际播放验证 |
| `PROPOSAL_HASH_MISMATCH` / `PROPOSAL_CONTENT_MISMATCH` | 提案已变化或内部结果不一致，保留原文件排查并重新生成，不直接改摘要来掩盖差异 |
| `REVIEW_HASH_REQUIRED` / `REVIEW_HASH_MISMATCH` | 先审阅当前提案，传回与其内容一致的摘要 |
| `NO_CHANGES` | 源码无需修改，例如可编辑节点都已有ID。保持原文，不生成空提交 |
| `INVALID_PATH` / `INVALID_OPERATION` / `UNSUPPORTED_STATEMENT` | 查阅能力声明，采用受支持的本地目标和操作；高级编辑交给原生源码流程 |
| `HTTP_REQUEST_FAILED` | 可能尚未送出，也可能服务端已经接收写入。先重新读取源码和revision确认结果，再决定下一步，不能盲目重放提交 |
| `SCENE_CHANGED` / `SCENE_CATALOG_CHANGED` | 只读检查期间源码或目录已变化，整份报告被拒绝；等待保存完成后重新检查 |
| `CATALOG_TOO_LARGE` | 缩小到单个素材类别。若该类别仍超限，检查单文件 128 MiB 与总量 512 MiB 的限制。只查移动历史可用 `asset-catalog --scope moves` |
| `UNSAFE_PATH` | 移动前检查路径、链接、文件类型与单文件大小。直接用路径预览超过 128 MiB 的文件也会触发此错误 |
| `INSPECTION_LIMIT` / `INSPECTION_TIMEOUT` | 只读检查超出数量、体积或时间边界。检查单批容量、引用数和服务状态。预览失败不会写入源码或返回截断的可提交计划 |

JSON成功结果写到stdout；工具异常的结构化JSON写到stderr，退出码为1。调用脚本应检查原生命令退出码，同时检查 `validate.valid` 与 `commit.committed`。`inspect` 发现内容错误仍以退出码 0 返回完整报告，须另外检查 `summary.errorCount`；`run-story` 则必须检查 `status`、`reason` 和省略项。传输、畸形响应、版本变化和检查限制失败走 stderr/退出码 1。

提案与提交限制为单场景、最多64个明确操作、源码2 MiB、输入/响应16 MiB；只读 `inspect` 与 `run-story` 使用各自的多场景边界。资源支持安全静态名称及子目录；复杂动态资源、自动合并、多文件原子事务、模型/MCP、自动视觉预览取证和Windows验收均不由本工具授予完成。素材目录可能在校验后继续变化，外部非协作进程也仍有底层最终写入竞争边界。

<!-- source-only -->

## 源码与验证记录

已有事务与完整限制见 [作者源码说明](DIRECTOR_EDITING.md)。

测试入口使用真实原生解析、身份与提案代码。`author-tools.test.mjs`的HTTP层为确定性替身；`story-inspection.test.mjs`使用生产 parser/分析器，核对引用提取、目录递归、限额与版本竞争；`story-execution.test.mjs`核对路线 API 的前后快照和取消边界；`cli.test.mjs`执行真实CLI进程，并对临时模拟服务器发起真实HTTP请求。`interface-contract.test.mjs`核对发现入口与实际API的一致性、输入/产物schema区别、doctor只读请求、profile竞争、畸形修订及不自动连接其他服务。独立 `story-runner` 套件执行生产控制流函数及包布局检查。这些测试不等同于真实Terre服务、GUI、输入法、播放器或Windows包。实际接力和未完成项由 [项目状态](PROJECT_STATUS.md) 与 [测试记录](TESTING.md) 分别登记；用户提出的完整问题见[能力核验清单](CAPABILITY_AUDIT_NEXT.md)，有限接口测试不能替代逐项实机核验。

0.0.31新增 `media-config-presets.test.mjs`，核对递归素材回应、配置原文/身份保护、共享预设输入与提案重放；后端 `author-assets-config-api.spec.ts` 使用隔离真实文件系统与Nest服务覆盖媒体导入竞争、16MiB HTTP输入、发布后清理错误、链接拒绝、配置预览/版本冲突，并运行真实CLI执行导入、配置更新和预设提案提交。测试结果及真正程序包/GUI验证独立登记，新增测试代码本身不是通过证据。

0.0.30另加 `creation.test.mjs` 检查创建契约及CLI前置校验；后端 `author-creation-api.spec.ts` 使用真实Nest控制器/服务、临时文件系统、并发创建与发布瞬间的外部目标竞争，并通过真正监听的loopback服务运行CLI子进程，创建两项目和中文嵌套场景再重读。该测试仅将作者库及安装模板位置指向临时夹具，不模拟文件写入；它仍不替代最终程序包与GUI里的显示、保存、预览验收。

0.0.28 的[真实包内 CLI 记录](evidence/local/round28/live-packaged-cli-routes.json)使用最终包自带 Node、CLI 和预编译 worker，连接实际 Terre 服务，对 GUI 改稿后的《灯亮以前》执行四个选择组合。四次都到达正确 `end`，每次 13 条对白并明确省略 6 项呈现操作；三场景源码摘要前后不变。这证明该有限作品的保存版本接口与包内执行路径已实际调用，不授予全部功能、演出、恢复或“AI 无需 Computer Use 完成一切”的结论。对应作者窗口、F6、导出和玩家证据分别记录在[第二十八轮报告](evidence/ROUND28_DRAFTS_ROUTES_STORY.md)。
