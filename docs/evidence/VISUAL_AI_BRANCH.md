# 在图形编辑器中配置自由表达分支

2026-12-03。此功能位于 `codex/visual-ai-branch` 工作树，基于第 36 轮本地源码快照 `7324a3c`。使用方法见[作者与玩家指南](../RUNTIME_AI_BRANCH.md)。

作者从图形编辑器的选择语句打开表单，填写范围、事实、澄清提示，为 2–4 个固定选项写匹配意图。停用自由表达会保留固定选项和条件。表单应用后进入场景草稿，可整步撤销、重做和保存。作者已有的路线 ID 继续使用，新映射从目标标签生成 ID。

## 自动回归

| 入口 | 通过 | 覆盖 |
| --- | ---: | --- |
| `test:branch-authoring` | 114 | 创建、更新、移除、普通折行、旧映射修复、标记及未知源码保留。原生解析与执行验证字符串转义、固定选项和条件。 |
| `test:graph-input` | 135 | 新表单绑定到打开时的选择。场景变化后保留新稿，取消释放预览。包含既有图形输入回归。 |
| `test:runtime-ai` | 13 | 原有审核、匹配、取消和条件等协议，以本机模拟服务执行。 |

三组共 262 项通过，失败、跳过、取消各为 0。[批次收据](local/visual-ai-branch/regression/summary.json)

独立的打包回归 `test:desktop-packaging` 另有 11 项通过，包括拒绝解析到包外的依赖。[最终打包回归](local/visual-ai-branch/packaging-regression-final/summary.json)

## 构建与来源

WebGAL 运行时沿用既有 14 份补丁。Terre 增加图形入口、表单与选择参数读写，变更归集于[图形编辑补丁](../../patches/terre/0029-visual-ai-branch-authoring.patch)（独立分支原编号 27，合入第 38 轮后编号 29）。[补丁清单](../../patches/terre/manifest.json) · [运行时构建](local/visual-ai-branch/runtime-build.log) · [编辑器构建](local/visual-ai-branch/editor-build.log)

编辑器构建收据覆盖 426 个来源文件与 267 个产物。独立重放在构建期间的首次检查遇到尚未与补丁匹配的开发树，停在创建副本之前。构建结束后重放 27 份补丁，18 项检查通过，完整树为 `d36912771cd07d99610209ce97a1b3cdb8ac28cd`。开发树与重放树相同，逆序回到锁定基线。以上检查单独记账。[首轮收据](local/visual-ai-branch/terre-replay.json) · [最终重放](local/visual-ai-branch/terre-replay-final.json)

首次 Studio 打包在检查后端依赖路径时超过 30 秒，单独重试也超时。改用 Windows 原生真实路径解析后，同一目录中的 7 项后端导入检查用时约 19 秒，均来自包内。打包脚本为新目录首次加载预留 90 秒。[首次打包](local/visual-ai-branch/studio-build.log) · [单独复查](local/visual-ai-branch/backend-smoke-recheck.log) · [原生路径验证](local/visual-ai-branch/backend-native-path.log)

## Windows 程序验收

使用独立的作者资料库、玩家资料和端口 3188。测试从《渡口的最后一盏灯》新副本开始，为了让已有模拟服务能识别表单自动生成的 ID，在副本中将挂灯与归家的标签分别命名为 `accept`、`decline`。

| 实际操作 | 结果 |
| --- | --- |
| 打开原有源码配置，修改后取消；停用、撤销和重做 | 再开表单读回原文。草稿随着撤销和重做切换，原始磁盘文件逐字节保持。 |
| 从固定选择新建自由表达，勾选挂灯与归家，填写不同匹配意图 | 一次撤销即可取消整次配置。重做、保存后，脚本除 `-aiBranch` 参数外与原文一致。关闭编辑窗口，从作品库重开后，两个意图和包含分号、` -wait`、`{ticket}` 的场景事实均读回。 |
| 在 F6 直接点击未纳入匹配的「先告辞」 | 抵达【告辞】，本机模拟服务记录零请求。有钥匙才能进入的档案室选项保持禁用。 |
| 在新 F6 窗口连接本机模拟服务并自由输入 | 「也许等一等吧」显示了表单中写的新澄清提示。「我来帮你挂灯」抵达【挂灯】。两轮请求中可匹配的 ID 都是 `accept` 和 `decline`。 |

程序目录包 `20261203-141640-588b70` 的[校验收据](local/visual-ai-branch/studio-verify.log)、[窗口操作与请求记录](local/visual-ai-branch/studio-UYwZiU/result.json)和[实际表单截图](local/visual-ai-branch/studio-UYwZiU/author-form.png)均保存在本机。

最终交付的目录为 `.local/desktop-packages/MakeNovel Studio 自由表达 20261203-142140/`。随包顶层和 `docs/` 下的《游戏内自由表达分支》均与源码指南一致。36,339 个包文件校验通过。在新的样片副本中使用交付包重做上表全部操作，保存重开、固定选项零请求、显示新澄清和走入挂灯路线均通过。[目录包校验](local/visual-ai-branch/studio-delivery-verify.log) · [最终窗口操作与请求](local/visual-ai-branch/studio-eAS04b/result.json) · [作者表单](local/visual-ai-branch/studio-eAS04b/author-form.png) · [玩家澄清窗口](local/visual-ai-branch/studio-eAS04b/f6-clarification.png)

用随包 CLI 封存同一副本后，从 Studio 点击「导出为可执行文件」。Windows 在复制播放器模板的 `d3dcompiler_47.dll` 时返回 `EPERM`，导出器报告失败，没有生成成功收据。本轮新导出的独立 EXE 未完成验收。测试环境中有 360 进程，当前日志未记录拒绝来源。真实模型的语义匹配也尚待验证。[导出窗口与错误](local/visual-ai-branch/studio-UYwZiU/export-failure-dom.txt)
