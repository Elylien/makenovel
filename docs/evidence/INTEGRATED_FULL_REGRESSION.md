# 主线合并与 Windows 全量回归

2026-12-03，在 `E:\kaifas\game\makenovel` 的 `main` 合并各会话的成果。最初的主工作树还包含未提交的公开源码和文档，先将其记录为 `f8a8ab5`。以下三个分支末端包含本批全部功能分支的历史。

| 合并输入 | 功能 |
| --- | --- |
| `e600be2` | 作品恢复仓、素材署名清单、立绘差分对齐 |
| `9829f10` | 图形自由表达选项、全文剧本搜索、分支导航、路线回归库、跨场景对白替换与撤销 |
| `5a44352` | 收藏批量管理、自定义玩家键位、配音交接与配音版生成 |

主工作树以外的九个工作树已逐一核对，十个本地功能分支的末端都在 `main` 的提交历史中。两个 vendor 子模块继续锁定原上游提交，已应用的修改由根仓库的补丁保存。工作树和历史包均保留在本机。

## 全量自动回归

60 个自动测试入口覆盖 130 个测试文件，去重后通过 **1,938 / 1,938** 项。范围包括上游 WebGAL 解析器、Terre 后端（205 项）与端到端测试（2 项），以及 Studio、作者工具、场景预览、配音和玩家运行时。重跑的用例只采用修复后的最终结果。补丁审计、桌面包哈希与原生操作单独记录。[各入口命令、用例数和首次失败](local/integrated-final/automated-summary.json) · [测试文件覆盖表](local/integrated-final/coverage.json)

- Windows 并发保存测试捕获了活动进程的声明文件在释放瞬间短暂拒读。原代码把该次读取上报为 403；Terre 补丁 0031 在原有时限内重读相同文件。完整故障恢复 16 项通过，包括三轮四进程竞争、活跃声明保留、持续拒绝时返回错误以及重新启动后的回收。[故障栈](local/integrated-final/fault-trace.jsonl) · [修复前复现](local/integrated-final/fault-before.log) · [最终回归](local/integrated-final/fault-recovery.log)
- 作者输入夹具改用 TypeScript 命名导入信息，覆盖组合输入和当前配置编辑器的提交方式。导演面板用例核对替换背景素材时原样保留缓动参数、注释、换行和节点身份。Windows 导出完整性夹具使用真实文件服务。[作者输入](local/integrated-final/author-input.log) · [导演面板](local/integrated-final/director.log)
- Terre 补丁 0030 将旧的示例首页断言更新为实际首页和服务就绪响应，并显式关闭 Nest 应用。正式回归入口为 `npm.cmd run test:editor-e2e`。

另有 5 个补丁审计入口通过。Terre 的 31 份补丁和 WebGAL 的 16 份补丁均在独立克隆中重放，各通过 18 项检查。重放得到的源码分别与开发树 `defe19d8b12f2f31c09f477bc09676389ec74fa3`、`c78d9257836aad816d2c85861e24da52affe32b7` 一致，逆序移除后还原上游。Terre 首次核对时，开发仓库索引的字节发生变化，暂存内容相同；暂停其他 Git 操作后，重放前后两处真实索引的字节均一致。[Terre 首次记录](local/integrated-final/terre-replay-first.json) · [Terre 最终核验](local/integrated-final/terre-replay.json) · [WebGAL 核验](local/integrated-final/webgal-replay.json)

## 桌面包与独立玩家

最终 Studio 为 `MakeNovel Studio 主线 20261203-165015-15b76b`，对应产品源码 `42cb174`。加入 Terre 补丁 0031 后重新编译了编辑器，构建收据覆盖 429 个源文件和 273 个输出。独立校验核对了最终目录的 36,419 个文件，包清单 `makenovel-desktop.json` 的 SHA-256 为 `3db8ab2d062e8470d7be96c9c423a6fbd9d7c8d7eba621ff3d5801d85b2433a3`。[编辑器构建收据](local/integrated-final/editor-final.log) · [最终包构建](local/integrated-final/studio-final.log) · [最终包独立核验](local/integrated-final/studio-final-verify.json)

用最终 `MakeNovel.exe` 顺序复跑 10 项 Studio 实机流程。恢复仓、剧本搜索、分支导航、路线回归、对白批改、配音副本与 F6 播放、素材署名、立绘对齐、图形自由表达与 F6 均通过。第 10 项在已封存作品上点击导出时收到 `DESKTOP_EXPORT_FAILED`，后台记录的系统错误为复制 `d3dcompiler_47.dll` 时的 `EPERM`。[最终包逐项记录](local/integrated-final/gui-final.json) · [最终包导出响应](local/integrated-final/gui-final-export.json)

首个集成目录包 `MakeNovel Studio 集成版 20261203-161752-6eecbf` 和最终包均使用 Electron 45.1.0、Node 22.17.0。运行时收据含 25 个引擎文件。[运行时构建](local/integrated-final/runtime-build.log) · [首包编辑器构建](local/integrated-final/editor-build.log) · [首包核验](local/integrated-final/studio-verify.json)

- 用此目录包的 `MakeNovel.exe`、独立作者库和玩家配置，完成图形 AI 分支/F6（本机模拟模型）、恢复仓、搜索、分支导航、路线回归库、对白批改、配音版 F6 播放、署名清单和立绘对齐九项桌面流程。[逐项结果](local/integrated-final/gui.json)
- 本机 Studio 内导出 Windows 游戏在创建 `d3dcompiler_47.dll` 时返回 `EPERM`。同一封存作品经 `game:export` 完成导出，核对归档并启动 `WebGAL.exe`，验证推进键、冲突键、历史收藏、批量移除和重启保持。[失败响应](local/integrated-final/gui-export.json) · [命令行导出](local/integrated-final/cli-export.log) · [独立玩家](local/integrated-final/player.json) · [环境与替代入口](../KNOWN_ISSUES.md)
- 真实 IndexedDB、Web Locks、提交失败回滚及重新启动后的读回用例，在 Studio 和玩家两种 Electron 上分别通过 20 项。首次整批计时到期的记录亦保留；改为按具名用例计时后保留了原锁竞争和超时断言。[首次运行](local/integrated-final/storage-first-failure.log) · [Studio 模式](local/integrated-final/storage-studio.log) · [玩家模式](local/integrated-final/storage-player.log)

各项结果来自同一台 Windows 开发机。干净机器、整机断网、物理断电、真实输入法与人工听感均需按各自环境另行验收。
