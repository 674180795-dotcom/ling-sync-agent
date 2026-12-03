# 灵同步 CLI（开发候选）

这个本地 npm 包通过只监听 `127.0.0.1:37187` 的桥接程序调用灵同步扩展。需要 Node 24.11–24.x、运行中的 Ego 和已加载对应候选的扩展。当前候选尚未经过真实 Ego 配对与平台端到端验收。

```sh
npm install -g https://github.com/674180795-dotcom/ling-sync-agent/raw/main/downloads/ling-sync-cli-0.1.3.tgz
ling-sync bridge start
ling-sync pair
```

`pair` 返回一次性配对码。在希望执行任务的 Ego 窗口打开灵同步工作台，进入“设置与账号 → 本地 CLI 配对”，粘贴配对码并绑定当前窗口。桥接凭据仅保存在本机用户目录。窗口关闭或浏览器重启后须重新配对；工作台关闭后任务仍由扩展后台执行。`ling-sync bridge stop` 停止本机桥，不会删除扩展任务。

输入 JSON 文件（`-` 表示标准输入）：

```json
{
  "requestId": "example-20261203-01",
  "type": "post",
  "title": "独立测试",
  "markdown": "这是测试正文。",
  "tags": ["测试"],
  "targets": [{"platform": "jike", "targetId": ""}],
  "attachments": [{"path": "./image.png", "kind": "image"}]
}
```

`type` 为 `post`、`video` 或 `article`。目标必须明确；知识星球的 `targetId` 是星球 ID，即刻可指定圈子，其他默认目标用空字符串。附件按数组顺序处理，`kind` 为 `image`、`video` 或 `cover`；相对路径相对于 JSON 文件，标准输入相对于当前目录。可选字段包括 `videoSource`、`sourceUrl`、`bilibiliCategory`、`articleMode` 和 `bilibiliArticleTopic` 和 `articleOriginal`（布尔值；仅勾选 B 站原生专栏原创，公众号仍需人工声明）。

```sh
ling-sync doctor
ling-sync capabilities
ling-sync draft ./content.json
ling-sync publish ./content.json
ling-sync publish ./content.json --confirm PREVIEW_DIGEST
ling-sync status request:example-20261203-01
ling-sync status TASK_ID
ling-sync verify TASK_ID
```

`publish` 第一次返回完整内容、目标、附件 SHA-256 和逐目标能力预览；只有确认本次精确内容、媒体、目标和账号后，才使用返回的摘要执行第二条命令。文件变化会使摘要不匹配。CLI 尚未实现目标账号身份核对，当前所有 CLI 直接发布均被明确阻止；视频仅交接上传。预览与确认流程可供检查，不会由此公开发布。

每条命令输出一个 JSON 对象。任务状态、错误和 `retrySafe` 是实际扩展记录；`filled` 仅填写，`upload_started` 仅上传交接，`draft_saved` 才表示保存并重开核对。重复请求 ID 与相同摘要返回同一请求，不重复派发；相同 ID 配不同内容会失败。桥接中断时查询 `status request:请求ID` 或原任务 ID，已交付或结果未知的任务不能重新提交。扩展轮询间隔最多约 30 秒，长任务可能先返回等待状态。

草稿命令对即刻动态沿用直接发送流程。知识星球、抖音、快手和 B 站的草稿请求走定时交接。省略 `scheduleHours` 时任务提示使用平台默认最近时间，可指定 2 到 720 的整数小时。候选版仍需在平台页面完成定时提交。

工作台与 CLI 共用发布优先级。可在输入中提供 `delivery` 对象，例如 `{"direct":false,"draft":true,"scheduled":true,"time":{"mode":"clock","time":"20:30"}}`。优先草稿箱，其余走定时。只定时可设 `draft:false`、`scheduled:true`。时间也可用 `{"mode":"platform"}` 或 `{"mode":"hours","hours":2}`。显式组合建议通过 `publish` 预览并提交确认摘要。即刻走直接发布，其他直接发布受账号核验限制，定时结果需在原平台完成。旧 `scheduleHours` 仅在省略 `delivery` 时使用。
