# 立绘选择、变换尺寸与封存文件

2026-12-11，Windows 主工作区。在隔离作品中复现并修复了三处问题。

## 立绘文件名

原来的「切换立绘」能列出 `100% complete.png`，选中后却报路径含非法字符。立绘、立绘差分和导演面板的立绘选择现在用和背景相同的编码规则保存媒体 URL，界面显示磁盘原名。[修复前的 Chrome 记录](../../.scratch/review-figure-recovery-20261211/studio/before.json)

在 Chrome 中用新构建的编辑器分别选中并保存 `100% complete.png`、`cover%20night.png`、`cover night.png`、`scene;night;final.png`。预览按顺序显示四张不同的图片，重开场景后仍显示最后保存的那张。[四次选图、保存和重开记录](../../.scratch/review-figure-recovery-20261211/studio/after.json)

## 图片变换尺寸

变换工具根据已保存的媒体 URL 查找磁盘文件时，原先把其中的 `%` 再编码一次。`scene;night;final.png`、`100% complete.png` 和 `cover%20night.png` 的尺寸请求因此返回 400。现在先解析场景 URL 中的路径段，再按实际文件名构造请求。真实 Terre 返回四张对照图各自正确的宽度 7、9、11、13，均为 200。[修复前请求](../../.scratch/review-figure-recovery-20261211/studio/dimensions-before.json) · [修复后请求](../../.scratch/review-figure-recovery-20261211/studio/dimensions-after.json)

## 封存文件可读取性

旧封存能把 `game/background/.cover.png` 登记为有效资源，但真实游戏静态服务对该文件返回 404，玩家校验整部作品时也会读到这个条目。现在封存会给出文件路径并要求重命名或移出。隔离测试中重命名后可以更新旧清单，作品身份和旧清单备份字节均保留，隐藏目录里的普通文件仍可登记。[真实服务与旧清单](../../.scratch/recovery-check-20261211/baseline.json) · [重封迁移](../../.scratch/recovery-check-20261211/fixed.json)

## 定向验证

作品清单 35 项、作者输入 24 项、图形输入 137 项，共 **196 项通过**。编辑器类型检查、隔离构建和 Terre 42 份补丁的反向检查通过。全量回归与 Windows 新包验收留待后续集中进行。[命令、测试结果和日志](local/review-figure-recovery-20261211/regression/summary.json) · [补丁校验](../../.scratch/review-figure-recovery-20261211/studio/patch-check.log)
