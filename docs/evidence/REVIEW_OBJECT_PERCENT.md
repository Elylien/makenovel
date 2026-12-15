# 标题页嵌入图片与百分号作品名

2026-12-11，Windows 主工作区。修复前的两组复现见[上轮排查](REVIEW_TWO_FOLLOWUP.md#后续排查)。

## 标题图片的替换和删除

在自定义 `index.html` 用 `<object data="game/background/cover.png" type="image/png">` 显示图片。素材预览现在能指出文件名和属性所在行。`data` 在普通元素上仍可作为作者自定义数据使用。

用 Chrome 打开隔离作品，标题图尺寸为 7×3。在预览删除后新增这处引用，沿用旧计划提交得到 `ASSET_PLAN_CHANGED`。重新预览会列出 `index.html` 第 1 行，提交删除得到 `ASSET_CHANGE_BLOCKED`，回收操作调用数为零。对同一张图预览并提交原位替换，重新打开页面后尺寸变为 13×5，标题页源码字节与替换前一致。[浏览器尺寸、引用位置与服务回执](../../.scratch/review-object-percent-20261211/object/result.json)

## 已导入作品的百分号目录名

作者接口读取已有作品时沿用文件夹的字面名称。编辑器只在构造 URL 时按路径段编码，Terre 收到路由参数后保留框架交给它的文件名。用于列目录、提供缩略图、替换文件和送入回收站的磁盘路径均按原名处理。

使用桌面导入代码将「心动100%」「港口%20回忆」「心动%20」「港口 回忆」放进同一个隔离作品库。真实作者客户端通过本机 HTTP 读出了各自的配置、剧本和素材，再向三个含百分号的作品分别预览和提交替换。四份外部原图和空格名邻作中的图片均保留原 SHA-256。[各作品的导入、清单、替换及字节对照](../../.scratch/review-object-percent-20261211/percent/result.json)

在 Chrome 中从作品库打开新构建的编辑器，进入子目录 `background/港口%20号`，读取 `封面#100%.png`。「心动100%」「心动%20版」「心动 版」的缩略图和打开后的大图分别为 7×3、9×3、11×3。三个打开文件夹请求均返回 201，用记录器接收系统调用，核对其绝对目录逐字匹配。测试使用真实 Terre 服务，未启动 Explorer、Electron 或 Windows 发布包。[请求与目标路径](../../.scratch/review-object-percent-20261211/studio/result.json) · [素材面板截图](../../.scratch/review-object-percent-20261211/studio/studio-o2nWKp/editor-1.png)

## 定向验证

桌面导入和作者工具 90 项、Terre 素材和作者 API 79 项、通用文件路径 21 项、编辑器输入与素材面板 22 项，合计 **212 项通过**。编辑器和 Terre 类型检查、隔离的编辑器构建及 Terre 37 份补丁反向检查通过。全量测试与新 Windows 程序包验收留待后续集中进行。[测试命令、耗时与日志](local/review-object-percent-20261211/regression/summary.json) · [补丁校验](../../.scratch/review-object-percent-20261211/patch-check.log)

## 后续排查

1. **CSS 转义的标题背景图仍会被误删。** 在自定义标题页里将 `cover night.png` 的空格写为合法的 CSS 转义 `url("game/background/cover\20 night.png")`。Chrome 正常渲染红色背景，Terre 删除预览却列出零处引用，实际提交成功。重新打开后，同一位置的像素变成白色。仅把 CSS 改回普通空格，删除预览就会拦住。[像素对照与删除回执](../../.scratch/review-object-percent-20261211/css/result.json)
2. **没有音轨的 MP4 改用 `.m4a` 后缀后会被当作配音交付。** 用 Chrome 录制仅有画面的 AVC 文件，以台词编号和 `.m4a` 后缀放入返录目录。浏览器无法从中解码音频，工作台仍标为可绑定，实际交付 1 份。另用同批录制的 AAC 音频作对照，浏览器能解码出两个声道，工作台也正常交付。[轨道、解码和交付结果](../../.scratch/review-object-percent-20261211/m4a/result.json)
