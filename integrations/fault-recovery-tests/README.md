# 真实文件事务故障恢复

运行：

```powershell
npm.cmd run test:fault-recovery
```

套件通过现有 `ts-node` 加载生产 `TextFileTransactions`，所有文件写入、fsync、rename、只读属性与跨进程声明均发生在真实 Windows 文件系统。隔离夹具保存在 `.scratch/fault-recovery-tests/run-*`，不读取或修改作者作品、桌面 profile 或玩家存档。子进程在指定 I/O 边界直接退出；这证明事务级进程中断行为，不代表机器断电、硬盘故障或 Electron IndexedDB 刷盘。

16 组检查涵盖：

- rename 前退出保留原文完整字节、保留已写 `.tmp`，下一进程回收死 owner 声明并保存。
- rename 后退出保留已提交原文，旧 revision 拒写，新读取后能保存。
- 两个进程同时回收旧 owner 并写入，临界区不重叠。
- 四个首次 writer 延迟发布 ticket、三轮争用，每个成功且无并行进入。每轮的 `writer-results.json` 保留四个进程的响应、进出临界区记录与文件系统错误路径。
- 活跃 owner 的空声明、已进入写入的声明均不被回收；后来的较小 UUID 仍获得更晚 ticket。
- 初始空声明、部分 JSON、ticket 发布时截断三个进程中断位置都能恢复。
- 最后 owner 删除空目录与新 owner 注册的精确竞争，ENOENT 后安全重试。
- 旧版无身份 lockfile 保留且读取可用。
- 已死亡 PID 的完整未知版本记录保留，不猜测格式。
- 未知文件、活跃或已复用 PID 的声明保守拒写，不删除。
- Windows 只读替换失败保持原字节、清理自身声明，解除只读后可重试。
- Windows 读取登记的声明遇到短暂共享冲突，在原 lock deadline 内重试相同路径。用例让实际存活的写入者持锁，核对一次短暂故障恢复读取后仍须排队，持续拒绝会保留声明和原文并返回文件系统错误。
- 两个恢复者竞争读取或删除死 owner 的声明时，Windows 短暂拒绝可在原 lock deadline 内恢复。回收他人的声明仍须确认 PID 已死亡。持续拒绝保留原文与声明并有界失败。共享错误由测试边界精确注入，底层操作真实文件。
- 释放自己的唯一声明时短暂拒绝在独立 500ms 内重试；持续拒绝明确返回 `committed: true`，目标已完整保存，下一进程可回收该死亡 owner。

生产锁采用每场景目录下 PID+UUID 的独立声明。先发布 choosing 状态（ticket 0），再分配递增 ticket；相同 ticket 按文件名排序。只有 `process.kill(pid, 0)` 明确返回 ESRCH 的 owner 才可回收，其独立文件名避免删除后来的活跃声明。活跃 PID、无法查询的 PID、PID 复用、旧格式和完整未知格式都保留并报告 WRITE_LOCKED；这是明确的保守边界。崩溃遗留 `.tmp` 不自动删除，避免丢弃可能需要人工检查的文本。

整个作者窗口强杀和草稿恢复由原生 UI 验证；玩家普通/快速/自动存档、损坏存储、版本不匹配分别由其实际 GUI 与 `save-storage`、`save-backup`、`save-initialization`、`save-compatibility`、`runtime-restore` 边界套件记录。本套件不把这些边界替身当作真实 IndexedDB 损坏实验。
