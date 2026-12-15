# 百分号素材文件名

2026-12-11，Windows 主工作区。修复前的上传和清单对照见[上轮排查](REVIEW_CSS_M4A.md#后续排查)。

上传表单、素材清单和作者工具的 JSON 操作都使用磁盘上的原文件名。编辑器图片请求按路径段编码，已保存的剧本媒体 URL 在检查引用时解码一次。

用真实 Terre 服务上传 `100% complete.png` 和 `cover%20night.png`，两张图均按原名落盘，预览返回 200。实际作者客户端读取背景素材清单时能同时列出这两张图和原有图片。向剧本添加 `changeBg:cover%2520night.png;` 后，删除预览定位到该行并拦截删除。原位替换提交成功，邻近的 `cover night.png` 保留原字节。[上传与素材变更回执](../../.scratch/review-percent-assets-20261211/result.json)

Chrome 在真实编辑器中一次上传 `100% complete.png`、`cover%20night.png` 和 `cover night.png`。三张缩略图和大图分别为 7×3、9×3 和 11×3，清单同时保留原图 `original.png`。大图通过向实际素材行分派点击事件打开，图片由真实 Terre 服务提供。[编辑器上传、目录和预览记录](../../.scratch/review-percent-asset-20261211/studio/studio-result.json)

## 定向验证

作者工具 79 项、Terre 82 项、作者输入与素材组件 23 项，共 **184 项通过**。Terre 类型检查和 39 份补丁反向检查通过。全量回归和 Windows 新包验收留待后续集中进行。[测试汇总和日志](local/review-percent-assets-20261211/regression/summary.json) · [补丁检查](../../.scratch/review-percent-assets-20261211/patch-check.log)

## 后续排查

**中文素材经浏览器上传后，文件名落盘变成乱码。** Chrome 用正常的表单上传 `封面 夜景.png` 得到成功响应，磁盘保存的是误解码后的名字。按作者选中的原名请求图片返回 404。相同图片改用 ASCII 文件名上传后，文件名和访问都正常。[浏览器表单、落盘名称和 HTTP 对照](../../.scratch/review-percent-assets-20261211/chinese-upload-result.json)

**图形编辑器仍无法把含 `%` 的图片选为背景。** Chrome 在「切换背景 → 选择」能列出 `100% complete.png`，点击却提示「文件路径含有非法字符」，原背景草稿不变。选择普通空格名 `cover night.png` 可以正常更新草稿。[选择操作记录](../../.scratch/review-percent-asset-20261211/studio/picker-result.json)
