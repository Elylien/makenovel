# 测试代理

批量回归优先使用项目角色 [makenovel_test_runner](../.codex/agents/makenovel_test_runner.toml)，默认 `gpt-6.1-sol` / `high`。给出改动目标、已知风险和占用中的资源即可。代理可从 [测试入口](TESTING.md)和 [package.json](../package.json) 选择命令，按需补测、重试和排查失败。也可以直接运行测试。

例如，改动了作品包交付时，可以交给代理核对新旧版本的存档隔离、损坏包和交付目录保护，说明哪些原生窗口已在别处测试。具体命令和分组由执行者决定。

## 并行时容易冲突的资源

| 共享资源 | 处理方式 |
| --- | --- |
| `.scratch/author-tools` 和 `.scratch/story-runner` | 冷编译可能抢写缓存。遇到冲突时可用 `node --test --test-concurrency=1 integrations/author-tools/*.test.mjs`，路线测试对应 `integrations/story-runner/*.test.mjs`。 |
| `.scratch/scene-document-tests` | `test:documents` 已按顺序调用两个共用目录的入口。 |
| `packages/parser/build`、Terre 共享协议产物 | 重建期间文件会被替换。将依赖它们的测试放到独立工作树或等构建完成。 |
| `.scratch/windows-export/upstream-shell`、服务端口、玩家和作者资料目录、桌面焦点 | 给并行任务分配独立资源，无法隔离的操作错开执行。 |

结果随受测版本记录。遇到失败，保留复现步骤和关键日志，说明修复或复跑结果。完整日志可放在 `docs/evidence/local/`。汇总时对重复执行和重叠用例去重。
