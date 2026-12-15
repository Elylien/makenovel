# 演出预设回归入口

```powershell
node integrations/performance-presets-tests/run-tests.mjs
```

本入口使用锁定的 esbuild 和原生 parser。并行测试时注意同一工作树共用 `.scratch/performance-presets-tests`，重建 runtime 会临时移除 parser。

覆盖共享 11 项预设、输入约束与原生可编辑性、真实 setTempAnimation/current 计算位置与结束复位、内联转场的当前布局继承、旧文件名动画、有限 JSON 校验、来源身份/BOM/CRLF/不透明邻句和单步撤销/重做。运行前清单按当前源码执行，不硬编码通过总数。

runtime harness 使用实际 `animationFunctions`、`setTempAnimation`、`changeBg`、`changeFigure` 和 `assignPixiTransform`；stage 宿主、WebGAL 全局、GPU 时间线、存储与声音边界为替身。视觉流畅性与动画中途状态可在原生预览和导出的游戏中观察。

使用说明见 [演出预设](../../docs/PERFORMANCE_PRESETS.md)。
