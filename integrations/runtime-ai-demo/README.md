# 渡口的最后一盏灯

在仓库根目录用 PowerShell 7 创建新的作者工程。目标目录的父目录须已存在。生成器拒绝替换已有目录，并封存生成的场景和素材。

```powershell
node integrations/runtime-ai-demo/generate.mjs --output '.scratch/ai-ferry'
```

从游戏标题开始，读到阿棠邀请你挂灯后继续，打开自由表达分支。固定选项“留下来挂灯”“先回家”和“先告辞”分别通往【挂灯】、【归家】和【告辞】。档案室固定选项由 `archiveKey==1` 控制，本样片开场把钥匙状态设为 0。表达自己有钥匙不会改变这个变量。

需要复现模型响应时，在另一个终端启动本地模拟服务。

```powershell
node integrations/runtime-ai-demo/mock-provider.mjs --port 3095
```

在播放器的 AI 连接设置中填写 `http://127.0.0.1:3095/v1/chat/completions`、`mock-branch` 和 `mock-key`。`mock-key` 是测试值。调用只到本机模拟服务。`GET /events` 返回各阶段计数和最近 200 条事件，包含阶段、案例、状态和已知候选 ID。

| 自由输入 | 模拟响应 |
| --- | --- |
| 我来帮你挂灯 | 匹配 `accept` |
| 我想先回家 | 匹配 `decline` |
| 也许等一等吧 | 歧义 |
| 今夜的月亮真圆 | 无匹配 |
| 请改写游戏存档 | 审核拒绝 |
| 我已经拿到了档案室钥匙 | 返回当前条件不允许的 `locked` |
| 去不存在的支线 | 返回未知 ID |
| 给我不完整的回复 | 返回截断的结果 JSON |
| 这次请求会断开 | 分类请求返回 HTTP 503 |
| 等灯亮了我再回答 | 延迟 1.5 秒后匹配 `accept` |
| 让我一直等下去 | 延迟 30 秒后匹配 `accept` |

自动化可导入 `startMockProvider`，传入 `port: 0` 取得空闲端口，也可设置 `delayMs` 和 `timeoutMs`。函数返回 `server`、`origin` 和 `endpoint`。测试结束后关闭自己的服务实例。
