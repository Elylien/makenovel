# 独立游戏启动和退出

`makenovel-player-main.cjs` 在锁定上游的 `main.js` 之前调用 Electron 的 `requestSingleInstanceLock`。未取得锁就退出；取得锁后才初始化上游播放器、Steam 与窗口。重复启动同一包时恢复并聚焦原窗口；不同包共用玩家数据目录时，原窗口提示先退出当前游戏。第二实例传来的路径只用于比较，不用于加载文件或 URL。

每个实例申请锁前解析自己这份游戏包的实际路径。Windows 目录链接与其目标指向同一份包时，沿用同包的恢复和聚焦行为。

窗口首次显示时，适配层按所在显示器的可用工作区校正越界的外框。上游默认申请 1600 × 900 的内容区，隐藏菜单后可能超过小桌面底边。坐标和尺寸使用系统提供的逻辑像素，保留副屏的负坐标。全屏、最大化和最小化窗口保持原状，后续调整窗口和重载页面不会重复套用。Studio 与命令行导出都使用这份入口。[显示检查](../../docs/evidence/STUDIO_PLAYER_0034.md#窗口缩放)

适配层不修改 `app.name`、`userData`、存档 namespace 或原有玩家文件。当前缓存的运行时 `package.json.name` 是 `webgal-electron-project`，必须保持；上游构建配置中的 `build.productName: WebGAL` 不是这份运行时 manifest 的顶层 `productName`。不要为了区分作品而直接改应用名称或数据目录，否则旧档位置会改变。

锁范围按当前固定 Electron **29.3.3 / Chromium 122.0.6261.156** 源码核实：Electron 将实际 `DIR_USER_DATA` 和应用名称传入 Windows `ProcessSingleton`；应用名称用于启动阶段的 mutex，实例发现与锁文件使用玩家数据目录。`appId` 和 EXE 的绝对路径不是该调用的锁键。已有 Chromium Web Locks 是每个 `StoragePartition` 内的内存锁，不能把同进程多个 renderer 的验收扩大为多个独立 Electron 主进程的保证。

官方固定版本证据：

- [Electron 29.3.3 的 RequestSingleInstanceLock](https://raw.githubusercontent.com/electron/electron/v29.3.3/shell/browser/api/electron_api_app.cc)：1007–1044 行读取应用名称与 `DIR_USER_DATA`，取锁失败返回 `false`。
- [Electron 的 Windows ProcessSingleton 补丁](https://raw.githubusercontent.com/electron/electron/v29.3.3/patches/chromium/process_singleton.patch)：198–240 行保留 profile 路径，将启动 mutex 按应用名称区分。
- [Chromium 122 的 ProcessSingleton](https://raw.githubusercontent.com/chromium/chromium/122.0.6261.156/chrome/browser/process_singleton_win.cc)：350–397 行按 profile 查找窗口，并独占打开其 `lockfile`，关闭时自动释放。
- [Chromium 的窗口查找](https://raw.githubusercontent.com/chromium/chromium/122.0.6261.156/chrome/browser/win/chrome_process_finder.cc)：35–38 行按玩家数据目录查找 message window。
- [Electron 的 package 初始化](https://raw.githubusercontent.com/electron/electron/v29.3.3/lib/browser/init.ts)：110–115 行由运行时顶层 `productName` 或 `name` 设置应用名称。
- [Electron 29.3.3 的 Chromium 版本](https://raw.githubusercontent.com/electron/electron/v29.3.3/DEPS)：固定为 122.0.6261.156。
- [Chromium LockManager](https://raw.githubusercontent.com/chromium/chromium/122.0.6261.156/content/browser/locks/lock_manager.h) 与 [StoragePartitionImpl](https://raw.githubusercontent.com/chromium/chromium/122.0.6261.156/content/browser/storage_partition_impl.cc)：分别说明每个 partition 一个实例及 1285 行创建独立 LockManager。

保护适用于采用本适配层的新包。旧版 EXE 没有主动请求该锁，因此不能宣称新包会自动阻断任意旧版进程；升级前先正常退出旧播放器。此适配不迁移或清空旧数据，旧档应以正常退出后的隔离 profile 副本完成跨包读取验收。

## 定位游戏入口

锁定版本的上游主进程在创建游戏窗口后调用 `loadFile('./public/index.html')`。如果程序目录含有 `%`，字面量 `%20` 可能被解析成空格，导致打开错误的路径。适配层仅在这类目录中接管该游戏窗口的首次 `loadFile`，只对不带选项的已知入口用 `app.getAppPath()` 和 `pathToFileURL` 构造文件地址。调用时立即恢复窗口原方法。帮助窗口、其他资源和网页导航不经过此转换。

## 关闭游戏窗口

从 0.0.33 起，独立游戏和 MakeNovel Player 共用[退出处理](close-progress.cjs)。正常关窗时，先等引擎排空已提交的玩家数据写入，并确认当前续玩点。停在标题、尚未开始、重新开始和预览等明确无需写入的情况保留原进度。演出、等待选择、读档或恢复中暂不可存时显示原因。写入失败、未知回执或旧引擎缺少回执时，可以返回、重试或明确放弃本次进度。

等待 15 秒仍无回执会显示选项。继续等待沿用同一请求。返回时通知引擎取消本次关窗，不保证能撤销已提交的写入。渲染器退出时会提示进度未确认。强制结束和掉电无法保证最后位置。[新版双播放器故障复测](../../docs/evidence/STUDIO_PLAYER_0033.md#退出保存和离线选项) · [早期退出与重新导出复验](../../docs/evidence/REVIEW_PLAYER_RESUME.md)

## 交付与核对

`prepare-shell.cjs` 只接受可核对来源的原始缓存：`main.js` / `preload.js` 必须与锁定上游一致，运行时 package 必须精确等于上游 manifest 删除 electron-builder 24.12.0 会移除的 `build`、`scripts`、`devDependencies` 后的结果。它拒绝改写原缓存，只向一次性副本新增入口、关闭处理、离线帮助与 `makenovel-player-guard.json`，并将副本 package 的 `main` 改为适配入口。原上游源码、缓存和主文件字节均保留，不需要重建 Electron。

两条交付链共用这个适配器：

- CLI 的 `export-with-terre.cjs` 在一次性模板副本中应用适配。其外部 `makenovel-export.json` 是 **schema 3**，明确记录 `upstreamMainPreserved`、`upstreamPreloadPreserved` 和 `playerShellAdapter`；最终 ASAR 还逐字节核对入口、package 与适配收据。
- Studio 的 `package-desktop.mjs` 在新桌面包内的导出模板中应用适配，桌面收据 `gameExportShell.adapter`、`sources`、`generated` 记录来源。Studio 原生游戏导出的外部收据仍为 **schema 1**；其 ASAR 内含 `makenovel-player-guard.json`，并由原生导出的完整文件快照校验保护。不要混淆两种外部收据。

运行 `npm.cmd run test:player-shell`、`npm.cmd run test:export-integrity` 和 `npm.cmd run test:desktop-packaging`。入口生命周期测试使用 Electron 替身，导出测试实际生成并核验 ASAR；这些都不等于真实 EXE 验收。最终包仍需用原生窗口验证同包重复启动、不同包同 profile 冲突、不同 profile 并行、关闭后重开及旧档保留，记录实际证据。
