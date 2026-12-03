# 全作品剧本查找

2026-12-03，MakeNovel Studio 0.0.31。作品编辑器和工作台均可按 Ctrl+Shift+F 查找已保存的剧本。工作台使用作者工具的 `searchStory`，开发及随包 CLI 通过 `search-story` 调用相同实现。[桌面操作](../DESKTOP_GUIDE.md#在作品中查找剧本) · [CLI 参数](../AI_AUTHORING.md#查找已保存的剧本)

## 自动化验证

| 测试组 | 通过 | 与本次功能有关的用例 |
| --- | ---: | --- |
| 作者工具 | 112 | 中文与标点字面量、大小写、不同物理行尾、Unicode 列号与摘要、命中计数、翻页、目录与文件修订变化、CLI 和发现接口。 |
| 桌面 | 159 | 窗口快捷入口、跨作品限制、从结果打开原句、返回结果、已校验提案与本机输入稿保留、过期结果和分页。 |

两组首次运行均通过，失败、跳过和取消各为零。作者组和桌面组分别核对了 49 个和 43 个相关文件的运行前后摘要。[作者工具收据](local/story-search/author-regression/summary.json) · [桌面收据](local/story-search/desktop-regression/summary.json)

## 构建来源

分支 `codex/studio-story-search` 的整合提交为 `8a99f24`。第 38 轮的配置恢复、单素材变更及原图形自由表达功能在同一工作树内构建。原自由表达补丁按内容原样移至第 29 位，前 28 份沿用第 38 轮的顺序。查找功能使用现有已保存源码读取接口，查找结果的定位信息不写回作品。[Terre 补丁](../../patches/terre/manifest.json) · [运行时构建](local/story-search/runtime.log) · [编辑器构建](local/story-search/editor.log)

交付目录为 `.local/desktop-packages/MakeNovel Studio 剧本查找 20261203-150011-dcc7d5/`。Terre 的 29 份补丁及运行时的 14 份补丁通过逆序检查。编辑器构建收据核对了 429 个来源文件和 273 个产物，Windows 目录包的 36,351 个文件通过校验。[制包日志](local/story-search/studio-build.log) · [独立文件校验](local/story-search/studio-verify.log)

## Windows 窗口验收

在交付包中打开《雾线以北》副本，通过「创作工具 → 在作品中查找剧本」进入工作台。测试使用独立的作者库、profile 和 3193 端口，原样片的三个剧本文件前后摘要一致。[窗口操作与逐行结果](local/story-search/studio-RAki1p/result.json)

| 操作 | 实际结果 |
| --- | --- |
| 查找「北岸」 | 三个剧本文件里共三处命中。工作台与包内 CLI 给出相同的路径、行列和原文，与磁盘逐行核对一致。点击后定位到 `public.txt` 第 169 行并选中对应对白节点。[查找窗口](local/story-search/studio-RAki1p/search-results.png) · [源码定位](local/story-search/studio-RAki1p/located-line.png) |
| 查找「旁白」并往返翻页 | 共 335 行。第二页首项对应 `private.txt` 第 157 行，返回第一页时位置正确。切换英文大小写选项时，全大写查询正确变为零结果。 |
| 在副本的目标文件头部插入一行 | 旧结果提示重新查找。再次搜索后同一节点定位到第 170 行。 |
| 从命中位置继续改稿 | 返回结果并再次打开对白时，本机输入稿仍在。从该对白生成并校验提案，转去查看另一场景后，原提案的内容和提交资格都保留；磁盘仍为原对白。 |

原生菜单打开和输入框内按 Enter 搜索已在交付包实测。Ctrl+Shift+F 的菜单绑定和触发后的窗口行为通过自动化检查。单独验证系统级组合键时，测试进程未能取得编辑器前台焦点，未发送系统按键；物理键盘唤起仍待手动复核。[完整操作日志](local/story-search/native.log) · [组合键复核](local/story-search/native-shortcut-final.log)
