# 分号背景图与转场预设

2026-12-11，Windows 主工作区。修复前选图后脚本路径截断的现场见[上轮排查](REVIEW_UPLOAD_PICKER.md#后续排查)。

## 背景图保存

图形背景选择器在将磁盘文件名写入媒体 URL 时逐个编码分号。`scene;night;final.png` 保存为 `changeBg:scene%3Bnight%3Bfinal.png;`，同一行附带已登记的节点身份。Chrome 保存场景后重新打开，仍显示原文件名和正确的 13×3 图片。[保存后的脚本与预览地址](../../.scratch/review-semicolon-20261211/studio/preset-before.json)

将实际保存的剧本放入隔离作品，登记版本并在 Chrome 中启动 WebGAL。开始游戏后，引擎以编码 URL 读取这张图并返回 200，游戏画面采样像素与测试背景图的 RGB 值一致。[游戏画面与请求回执](../../.scratch/review-semicolon-20261211/studio/player-result.json)

## 后续排查与修复

保存并重开该场景后，应用背景转场预设会提示素材路径无效。原校验将已编码的剧本 URL 当作文件名。编辑器现在识别场景背景 URL 中用于表示百分号、分号和空格的转义，生成转场参数时保留原路径。作者接口的预设生成沿用原有文件名输入契约。[修复前的预设提示](../../.scratch/review-semicolon-20261211/studio/preset-before.json)

新构建的编辑器中，同一张背景通过「应用预设」保存了 1,000 毫秒淡入和 600 毫秒退场参数，图形预览继续显示原图。[应用前后的剧本与预览](../../.scratch/review-semicolon-20261211/studio/preset-after.json)

## 定向回归

作者输入 24 项、图形输入 135 项、演出预设 20 项、作者素材及预设单文件 12 项，共 **191 项通过**。编辑器类型检查、隔离构建和 Terre 41 份补丁反向检查通过。全量回归与 Windows 新包验收留待后续集中进行。[命令、测试结果和日志](local/review-semicolon-20261211/regression/summary.json) · [补丁校验](../../.scratch/review-semicolon-20261211/patch-check.log)
