# Studio 配置输入同步

2026-11-22，Windows，开发版本 0.0.31。第三十一轮遗留问题发生在已经展开的顶部名称输入框。编辑会话成功载入了磁盘配置，但输入框使用 React 的 `defaultValue`，只在首次打开时读取该值。

## 修复

顶部配置和“更多配置”的单行文本框现在从同一作品窗口的编辑会话取值。输入尚未通过格式检查时，原文保存在对应字段；通过格式检查后，该字段进入可复制的配置提案。被其他作者抢先保存时，旧版本提交仍会被拒绝。只有确认载入且读取成功，窗口才丢弃这些草稿并采用磁盘内容。

实现与回归用例分别见[Terre 第 24 份补丁](../../patches/terre/0024-config-field-draft-sync.patch)和[配置编辑测试](../../integrations/config-editor-tests/config-editor.test.mjs)。

## 验证范围

- `npm.cmd run test:config-editor` 通过 12 项，覆盖版本冲突、两个视图共享、读取失败、空串与非法输入、编辑其他字段及主动载入。Terre 的 24 份补丁正反向核对通过。[测试日志索引](local/round32/config-tests/summary.json)
- 旧包 `20261106-204032-414761` 上，用包内 CLI 更新隔离作品的简介，同时在顶部名称框输入另一名称。Studio 拒绝旧版本提交。成功载入后，状态栏恢复“刷新配置”，名称框仍显示“配置同步 · 窗口草稿”。[旧包现场](local/round32/native/previous-package.png)
- 新包 `20261122-152357-282228` 上，Playwright 驱动实际 `MakeNovel.exe` 编辑窗口，用同一操作检查仍然展开的名称框。取消确认和模拟一次读取失败（HTTP 503）后，输入框与可复制副本都保留草稿。再次确认并成功读取后，原输入框显示“春风来信·演出工坊”，“更多配置”同时显示这个名称和包内 CLI 写入的新简介。此时磁盘文件与 CLI 更新后的字节完全一致。[读取失败截图](local/round32/native/read-failed.png) · [成功载入截图](local/round32/native/quick-reloaded.png)
- 在新包完整配置窗口输入含分号的简介 `非法;保留`。提交后出现格式提示；关开配置对话框仍可看到原文。改为 `纠正后的简介` 后，磁盘内容仅简介值发生变化。[新包操作结果](local/round32/native/result.json)

按 runtime → editor → Studio 重新构建。编辑器收据记录 422 个来源与 264 个产物，桌面包构建校验通过 36,334 个清单文件。构建和包复核日志在 `.scratch/round32-config/`。原生测试为每个包创建独立资料库与 profile，仅修改复制进去的 `spring-letter`。本轮未重跑全量回归、独立玩家或干净机器发行验证。
