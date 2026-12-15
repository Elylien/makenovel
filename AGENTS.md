# MakeNovel

用户让你自主推进时，选对作者或玩家最有价值的问题，直接做到可用。自己定范围、交互、架构和验证方式。按需重构、换方案、安装依赖、让子代理并行工作或集中验证多项改动。常规决策自行完成，遇到只有用户能决定的取舍再问。

[路线图](docs/PROJECT_REVIEW_AND_ROADMAP.md)提供选题，[状态](docs/PROJECT_STATUS.md)和[交接](docs/HANDOFF.md)提供现场线索。以最新任务、代码和实际运行结果为准。旧轮次、阶段编号和历史待办不限定开发顺序。文档按需更新。

## 项目要点

- Studio、程序内预览和独立播放器是交付入口。浏览器可用于调试。[桌面指南](docs/DESKTOP_GUIDE.md)
- 保留用户作品、玩家数据、已有改动、版权和来源。`docs/private/` 仅存本机，不提交或上传。修改保存格式或身份规则时，给原数据留出可验证的恢复路径。
- 可以直接改 `vendor/WebGAL` 和 `vendor/WebGAL_Terre`。上游改动通过根仓 [运行时补丁](docs/integrations/RUNTIME_PATCHES.md)和[编辑器补丁](docs/integrations/TERRE_PATCHES.md)重放。
- Windows 用 PowerShell 7（`pwsh`、`login=false`）和 `npm.cmd`。[作者 CLI](docs/AI_AUTHORING.md) 用 `node integrations/author-tools/cli.mjs discover` 查看功能，用 `doctor --origin <实际地址>` 核对资料库。
- 按改动和风险[选测](docs/TESTING.md)。批量回归优先用[测试代理](docs/TEST_AGENT_WORKFLOW.md)（`gpt-6.1-sol`，默认 `high`）。说明实际验证过什么、还存在哪些问题。
