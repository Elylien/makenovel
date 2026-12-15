# 游戏内自由表达分支与 Windows 样片

2026-11-23，MakeNovel 0.0.31。该轮在原生 `choose` 节点上实现自由表达。作者在剧本里声明场景事实、审核规则、候选语义和澄清提示。玩家可以直接点固定选项，或设置连接后发送文字。模型经两次调用给出结果，引擎检查当前真实条件和同场景目标后再进入原生剧情。[操作与源码参数](../RUNTIME_AI_BRANCH.md)

## 可用产物

- 《渡口的最后一盏灯》作者工程在 `.local/round34-author/games/ai-ferry/`。复核通过 9 个素材、配置和场景文件，清单摘要为 `8d327087aeec2125ecebbf218c7927c12ecf0dc626d132b5716c203aa0e82c41`。[封存复核](local/round34/author-verify.json)
- 独立 Windows 版在 `.local/exports/MakeNovel AI 分支样片 20261123-134625-1542e2/`，保留整个目录并运行 `WebGAL.exe`。导出核对 10 个作品文件和 36 个公开资源。运行前后 `app.asar` SHA-256 为 `5b254480623ef4a7e433214450d0f46fd7236b081f89e09cf166ba7204270988`。[导出日志](local/round34/export.log) · [运行后复核](local/round34/final-cleanup.json)
- 可从源码重建样片，或运行本机模拟接口重现验收案例。[样片生成器与模拟规则](../../integrations/runtime-ai-demo/README.md)

## 构建与回归

WebGAL 14/14 补丁正反向核对通过。按运行时、编辑器及 Windows 样片导出的依赖顺序构建。运行时产出 25 个模板文件，编辑器收据含 422 个来源和 264 个产物。[第 14 份补丁](../../patches/webgal/0014-runtime-ai-branch.patch) · [运行时构建](local/round34/baseline.log) · [编辑器构建](local/round34/editor.log)

4 个测试入口共 228 个唯一用例通过。自由分支协议 13、分支创作 106、运行时恢复 94、有界路线执行 15。分支创作首次在打包测试替身时误引入真实预览 store，补齐预览 hook 替身后通过，无须重复其他入口。[首批测试含失败定位](local/round34/runtime-ai-regression/summary.json) · [分支创作复验](local/round34/branch-authoring-recheck/summary.json)

## Studio 与独立播放器

- 在隔离资料库打开开发版 Studio。样片场景的核心语法校验通过，图形模式保留 `-aiBranch` 原文。通过“游玩”菜单的 F6 命令打开单独的播放器窗口，可以点固定“先告辞”进入对应对白，锁定项仍不可用。[Studio 结果](local/round34/studio/result.json) · [F6 分支](local/round34/studio/f6-branch.png)
- 用隔离玩家目录运行导出的 `WebGAL.exe`，从 `file:` 入口实测 19 个操作检查。固定路线不发模型请求。模拟连接通过后覆盖两层请求、匹配自动进入、澄清、无匹配、审核拒绝、锁定及未知 ID、畸形回复、HTTP 503、重复提交、取消和 25 秒超时。[原生回执](local/round34/standalone/result.json) · [固定选项](local/round34/standalone/fixed-options.png) · [澄清](local/round34/standalone/clarification.png)
- 等待模型时尝试存档被拒绝，原有剧情存档仍能读出。加载较早的档会取消已发出的旧请求。确认另一条 AI 建议后保存，重启并读档回到【挂灯】对白，模拟服务没有收到新请求。重启后设置中的密钥为空。调试面板显示两步提示、校验结果和耗时。[原生回执](local/round34/standalone/result.json) · [调试现场](local/round34/standalone/debug-result.png)

模拟服务记录 1 次连接测试、12 次审核和 11 次匹配。此次模型联调使用本机确定性模拟接口。真实模型语义表现、更多模型接口、完整玩家设置矩阵和干净机器发行验证仍待完成。[终态核对](local/round34/final-cleanup.json)
