# 批量测试子代理配置

配置日期：2026-11-06。用户指定测试子代理使用 `gpt-6.1-sol`，推理强度由主代理决定且不宜过低。本项目默认选用 **high**。

## 配置与生效范围

- 项目角色：[makenovel_test_runner](../.codex/agents/makenovel_test_runner.toml)。固定 `model = "gpt-6.1-sol"`、`model_reasoning_effort = "high"`；输出精简不代表降低推理强度。
- 仅配置测试角色，不改变主代理、其他开发代理或用户全局配置。
- 支持自定义角色的 Codex 客户端使用 `makenovel_test_runner`。已运行会话不能假定热加载成功；新会话加载项目配置后可发现角色。
- 当前编排工具若仅提供 `spawn_agent` 的模型参数，没有角色选择参数，则显式传入 `model: "gpt-6.1-sol"`、`reasoning_effort: "high"`、`fork_turns: "none"`，并让子代理读取上述角色文件及本说明。不要使用继承完整上下文的旧代理来声称模型已切换。
- 主代理负责选择覆盖范围、冻结被测输入、分配资源、复核结论和修复代码。复杂故障由主代理接手，必要时另派 `gpt-6.1-sol / xhigh` 专门诊断；常规执行保持 high。模型不可用时明确报告，不能悄悄更换模型。

官方依据：[OpenAI Docs：子代理与自定义角色](https://learn.chatgpt.com/docs/agent-configuration/subagents)。子代理本身也消耗额度；本方案通过限制上下文、重复运行和日志回传来控制开销，不承诺固定节省比例。

## 批次分配

默认 **1 个测试子代理**，一次领取多个相关命令。只有资源已核实互不干扰、并行确有价值时，最多同时使用 **2 个测试子代理**；这是测试工作流规则，不限制其他开发任务的总体并行数量。一个几秒钟即可完成的单条小检查可由主代理直接运行。

按本次改动挑选入口，不因存在下表就整表重跑。命令以当前 `package.json` 和入口源码为准；测试总数取本次日志，不硬编码历史 665 等数字。

| 改动范围 | 候选命令或入口 | 组织方式 |
| --- | --- | --- |
| 桌面窗口、导航、工作台与草稿 | `npm.cmd run test:desktop` | 一个完整批次；单文件复跑属于其子集 |
| 作者 CLI/API、提案与路线执行 | `npm.cmd run test:author-tools`、`test:story-runner`、`test:short-story` | 作者、路线与创建 API 使用共享缓存，彼此串行；可在隔离核实后与桌面组并行 |
| 编辑器文档、输入与图形编辑 | `npm.cmd run test:documents`、`test:source-input`、`test:graph-input`、`test:author-input` | 同族命令先串行，明确测试文件覆盖关系 |
| 多窗口与保存预览 | `npm.cmd run test:multiwindow-preview`；`node integrations/scene-preview-tests/run-tests.mjs` | 编译目录、输出与服务独占；不推导真实窗口已通过 |
| Terre 后端 | `npm.cmd run test:editor`，或主代理指定的精确受控命令 | 新建作品 API 与全量后端可能覆盖相同 spec，不能重复累计 |
| 打包适配与补丁 | `npm.cmd run test:desktop-packaging`、`patch:check`、`patch:runtime:check` | 适配测试、补丁检查与实际包审计分别记录 |
| 正式构建与原生验收 | 按 [TESTING.md](TESTING.md) 与 [HANDOFF.md](HANDOFF.md) 当前流程 | 主代理统一安排，单一资源所有者串行执行 |

两批即使位于不同目录，也必须检查入口是否删除/重写同一个 `.scratch` 子目录、使用同一个编译缓存、固定端口、资料库或 profile。不能仅凭脚本名称推断可并行。同一输入的测试期间不并行修改受测源码；发生修改就标记结果对应旧输入并只补测受影响项。

当前已查明：作者/路线加载器写入 `.scratch/author-tools` 与 `.scratch/story-runner` 的哈希缓存，首次冷编译不能并发抢写；需要时用 `node --test --test-concurrency=1 integrations/author-tools/*.test.mjs` 和对应 `integrations/story-runner/*.test.mjs` 串行组内文件，不删除缓存来制造“干净运行”。`test:documents` 的两个 runner 共用 `.scratch/scene-document-tests`，沿用现成串行入口。后端共享协议产物/缓存；桌面打包与游戏导出还会使用 `.scratch/windows-export/upstream-shell`，不得同时重写。

构建按既有 runtime → editor → Studio 依赖顺序；已有收据可复用时先核对来源。GUI/Computer Use 始终只有一个操作者，编辑与游玩仍以独立程序窗口验收；批量脚本不抢占焦点或擅自终止共享服务。

## 派发模板

主代理给出小而完整的任务包，无需复制完整聊天或历史交接：

```text
角色：makenovel_test_runner；模型 gpt-6.1-sol；推理 high；不继承完整聊天。
工作目录：E:/kaifas/game/makenovel
本次改动：<涉及哪些行为与文件；输入版本或文件摘要>
阅读：AGENTS.md、.codex/agents/makenovel_test_runner.toml、本说明、相关入口。
命令：<按顺序给出原样命令和每条工作目录>
前置条件：<依赖已装好、编译结果、所需服务状态>
资源：<本代理独占的临时目录、端口、profile；无则写无>
新证据目录：docs/evidence/local/<本批唯一名称>/<测试分组>
只运行本批；不改代码、不构建/导出、不操作桌面、不派生子代理。
完整日志写本地；返回摘要、失败定位、绝对路径与未测边界。
```

需要构建、启动临时受控服务等动作时，在派发中列明目标、顺序和清理责任。这是主代理分工，不是额外的用户批准流程。测试入口正常产生的隔离临时数据可以写入。

## 日志、失败与汇总

每批使用新证据目录，禁止覆盖已有基线。每条命令留独立日志，执行后立即保存 `$LASTEXITCODE`，不能用后续成功命令掩盖失败。可以一次脚本执行整个串行批次，只返回简要状态，不把所有成功日志送入对话。

`summary.json` 至少包含以下字段；实际 runner 不提供的计数填写 `null`：

```json
{
  "batch": "unique-batch-name",
  "requestedModel": "gpt-6.1-sol",
  "requestedReasoningEffort": "high",
  "sourceState": "tested revision or file hashes; dirty tree noted",
  "commands": [{
    "command": "exact command",
    "cwd": "absolute working directory",
    "startedAt": "ISO timestamp",
    "elapsedSeconds": 0,
    "exitCode": 0,
    "passed": null,
    "failed": null,
    "skipped": null,
    "cancelled": null,
    "log": "absolute primary log path",
    "stdoutLog": "absolute stdout log path",
    "stderrLog": "absolute stderr log path"
  }],
  "failures": [],
  "notTested": []
}
```

记录的是请求的模型设置；只有客户端/会话元数据实际证实时，才能另标记为已核实的运行模型。agent 自述不是模型身份凭据。

失败保留首次日志，停止依赖该步骤的后续操作；独立命令可继续。只有明确怀疑环境抖动且能检验原因时，最多进行一次定向复跑，两次结果都保留。测试代理不自行修改断言或代码；将简短复现与最相关日志片段交给主代理。

计数按唯一测试入口/测试集合汇总，重复执行和子集不能相加。区分 passed、failed、skipped、cancelled、not-run；构建、类型检查、文件审计、原生 UI、真实 IME、声音和恢复各自报告，不混成一个“全部通过”。

## 本次配置核验

本机 `codex-cli 0.166.0-alpha.6` 的 `codex debug prompt-input` 已在生成的 `spawn_agent.agent_type` 定义中识别该角色，明确列出 Sol/High：[发现收据](evidence/local/test-agent-configuration/config-discovery-20261106-192136.json)。这证明新进程能读取角色，不能证明已经运行的会话热加载了角色选择参数；当前会话实际采用显式 model/effort 派发。

委派代理实际运行一次 `node --test --test-reporter=tap desktop/config.test.cjs desktop/navigation.test.cjs`，退出 0，11 通过、0 失败/跳过/取消，四个测试与被测源文件前后摘要一致：[执行汇总](evidence/local/test-agent-config-20261106-192115-979/summary.json)。首次启动封装在 Node 启动前因多个 PATH 匹配项失败，修正后只执行一次测试；记录保留。这是调度/日志流程的小规模验证，不追加到第三十轮 665，也不是产品全量回归或程序界面重测。
