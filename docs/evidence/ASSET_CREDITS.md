# Studio 素材署名与发行清单

2026-12-03。独立分支 `codex/asset-credits` 从 `dadb3b8` 建立，覆盖 A-06、A-09 的素材登记与发行交接子项。[使用指南](../DESKTOP_GUIDE.md#准备素材署名与发行清单)

## 局部验证

- 对登记核心与导出模块运行 `node --test desktop/asset-credits.test.cjs desktop/asset-credits-export.test.cjs`，10 项通过，0 项失败或跳过。覆盖批量登记、校验失败时整批保留、文件版次、缺失记录、并发过期、错误资料库及新旧导出文件。随后为只含空白的片尾字段补上作者名回退，定向重跑导出模块 2 项通过。两次有重叠。[首次摘要](local/asset-credits/focused/summary.json) · [导出复核](local/asset-credits/export-final.tap)
- 使用此工作树的 Electron 桌面源码，复用本机已构建的 Terre 编辑器、后端及 Electron。端口 3195/3194，隔离的作品「渡口 素材演练」包含从《雾线以北》复制的两张背景和一首配乐。自动化调用实际 Studio 菜单，点击页面控件，保存对话框由测试提供临时输出路径。
- 初次扫描识别 3 个素材，审核清单可导出。将三个选项批量设为同一署名，预览后保存，重新打开窗口能读回登记。导出 TXT 只有一条署名，JSON 保留工作路径、内容摘要和内部登记。替换一张背景并移走另一张后，统计为 2 个现有素材、1 个可署名、1 个需处理及 1 个缺失历史记录。[界面截图](local/asset-credits/native/review.png)
- 对变更的背景重新登记时，在预览之后再次替换同一路径的文件。旧保存被拒绝，刷新后填写的署名仍在。重新预览并确认后导出了两条片尾署名。[桌面实测步骤](local/asset-credits/native/result.json) · [片尾文字](local/asset-credits/native/复核后片尾.txt)

## 范围与交接

登记沿用 Terre 素材目录返回的字节摘要。覆盖七类素材，范围与数量受已有目录 API 约束。场景、模板、字体、引擎许可及剧本引用缺件应分别审阅。片尾导出是制作工具，封存和游戏导出仍按原流程进行。

完整回归、正式 Windows 包和干净机器验收留到后续合并时集中执行。本机工作树的 `.local/Start-CreditsStudio.ps1` 可用现有编辑器依赖启动开发版，使用独立的 `.local/credits-author` 作品库。标准构建仍使用项目的桌面构建脚本。
