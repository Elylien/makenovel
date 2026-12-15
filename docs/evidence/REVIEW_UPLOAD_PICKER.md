# 中文素材上传与百分号背景选择

2026-12-11，Windows 主工作区。修复前的对照见[上轮排查](REVIEW_PERCENT_ASSETS.md#后续排查)。

## 中文素材上传

Terre 在两个 multipart 上传入口按浏览器的 UTF-8 字节复原文件名。已声明 Unicode 的常见文件名保留原样，无法完整解成 UTF-8 的旧 Latin-1 字节继续按原解释处理。

用真实 Chrome 表单上传 `封面 夜景.png`、`café 🎨 100%.png` 和 ASCII 对照。三者均按原名落盘，图片请求返回 200，响应字节与上传内容一致。[上传与读取回执](../../.scratch/review-unicode-upload-20261211/chinese-upload-result.json)

## 图形背景选择

图形背景选择器在写入场景的媒体 URL 时将文件名中的 `%` 转为 `%25`，重开选择器时按路径段解码一次。原有剧本里的 `cover%20night.png` 继续指向带空格的文件。本轮覆盖「切换背景」和导演面板的背景选择。

在新构建的编辑器里，用 Chrome 从「切换背景 → 选择」依次选中并保存 `100% complete.png`、`cover%20night.png`、`cover night.png`。三者各自显示 7×3、9×3、11×3 的正确图片，保存后的脚本分别写入 `100%25 complete.png`、`cover%2520night.png`、`cover night.png`。[三次选择、图片请求和保存记录](../../.scratch/review-upload-picker-20261211/studio/picker-result.json)

## 定向验证

Terre API 84 项、作者输入 24 项、图形输入 135 项、导演会话 148 项，共 **391 项通过**。Terre 和编辑器类型检查、隔离前端构建、40 份补丁的反向检查通过。全量回归与 Windows 新包验收留待后续集中进行。[详细结果](local/review-upload-picker-20261211/regression/summary.json) · [补丁校验](../../.scratch/review-upload-picker-20261211/patch-check.log)

## 后续排查

**选用文件名含两个分号的背景会保存一个截断的路径。** Chrome 中可在素材列表看到并读取 `scene;night;final.png`。从图形编辑器选用并保存后，场景里实际留下的是 `changeBg:scene\;night;`，编辑器预览中没有图片。保存过程仍显示成功。[实际脚本和图片请求](../../.scratch/review-upload-picker-20261211/studio/audit-semicolon.json)
