# 演出预设回归入口

```powershell
node integrations/performance-presets-tests/run-tests.mjs
```

本入口使用 `.scratch/performance-presets-tests`，同一 checkout 只能运行一个实例；不得与受测源码编辑或 runtime/parser 重建并行。使用已安装的锁定 esbuild/原生 parser，不另写场景解析器。

覆盖共享 11 项预设、输入约束与原生可编辑性、真实 setTempAnimation/current 计算位置与结束复位、内联转场的当前布局继承、旧文件名动画、有限 JSON 校验、来源身份/BOM/CRLF/不透明邻句和单步撤销/重做。运行前清单按当前源码执行，不硬编码通过总数。

runtime harness 使用实际 `animationFunctions`、`setTempAnimation`、`changeBg`、`changeFigure` 和 `assignPixiTransform`；stage 宿主、WebGAL 全局、GPU 时间线、存储与声音边界为替身。测试不证明视觉流畅性、真实中途动画相位、原生窗口或导出 EXE；主代理用 Computer Use 单独验证。

使用说明见 [演出预设](../../docs/PERFORMANCE_PRESETS.md)。
