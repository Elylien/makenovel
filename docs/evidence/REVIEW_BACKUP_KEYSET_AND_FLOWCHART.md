# 多窗口备份与流程图进度

2026-12-11，Windows 主工作区。测试使用隔离资料库和普通玩家记录。

## 完整备份的记录清单

原来复读存档值之前就核对记录清单。另一窗口在复读期间新增槽位，导出仍生成并通过校验，却漏掉新档。另一窗口删除值为空的槽位时，也可能生成仍含已删除记录的备份。

现在复读结束后再核对记录清单。两个 Chrome 标签页使用真实 IndexedDB 和 localForage 复验新增与删除两种时序。两次均拒绝生成混合备份，重试内容与磁盘记录一致。[修复前回执](../../.scratch/review-backup-keyset-20261211/before.json) · [修复后回执](../../.scratch/review-backup-keyset-20261211/after.json)

## 流程图解锁与清理

原来两个窗口各解锁一个场景时，后写的窗口会用旧缓存覆盖流程图索引。两份快照都在，但重新打开只显示一个解锁项。现在按作品在窗口锁内读取当前索引、保存快照并合并新解锁项。清理进度也会读取磁盘的当前索引，快照读取会复核当前解锁状态。[修复前的流程图状态](../../.scratch/review-flowchart-windows-20261211/before.json)

使用生产流程图管理器、真实 IndexedDB 和 Web Locks 复验两个标签页先后解锁和并发解锁。重开后两项均可读取，磁盘仍保留对应两份快照。由先前已打开的窗口清理时，两项和对应快照均移除。复验夹具提供场景和快照内容。[先后解锁回执](../../.scratch/review-flowchart-windows-20261211/browser-after.json) · [并发解锁及清理回执](../../.scratch/review-flowchart-windows-20261211/chrome.json)

## 定向验证

备份 39 项、存档初始化 19 项、流程图 29 项、备份恢复 37 项，共 **124 项通过**。WebGAL 类型检查及 21 份运行时补丁反向检查通过。全量回归和 Windows 新包验收留待后续集中进行。[测试汇总与日志](local/review-backup-keyset-20261211/regression/summary.json) · [补丁校验](../../.scratch/review-backup-keyset-20261211/patch-check.log)
