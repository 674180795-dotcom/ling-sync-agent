# 灵同步 0.3.5

在浏览器中编辑动态、文章和视频，也可以让本地 Agent 通过 CLI 调用。扩展基于 Manifest V3，构建目标为 Chromium 120 及以上；其他浏览器的兼容性尚未验收。

## 让 Agent 安装浏览器扩展

将下面的提示词发给本地 Agent：

> 请帮我将灵同步扩展安装到我日常使用的本地浏览器。先确认浏览器是否支持 Manifest V3 和加载已解压的扩展，然后从 https://github.com/674180795-dotcom/ling-sync-agent 下载 `downloads/ling-sync-0.3.5.zip`，解压到长期保留的目录。在该浏览器的扩展管理页面开启开发者模式，选择“加载已解压的扩展程序”并选择解压目录。若你无法操作浏览器或需要我确认，请告诉我具体步骤。安装后检查灵同步版本为 0.3.5，不要删除解压目录。

也可以手动下载 [灵同步 0.3.5](downloads/ling-sync-0.3.5.zip)，解压到长期保留的目录，在支持该功能的浏览器扩展管理页开启开发者模式并加载解压目录。不同浏览器的菜单名称可能不同。

## 让 Agent 调用灵同步

安装扩展后，在工作台点击“Agent 调用插件”，复制提示词给 Agent，或在终端运行以下命令。需要 Node.js 24.11–24.x，浏览器和扩展保持运行：

```sh
npm install -g https://github.com/674180795-dotcom/ling-sync-agent/raw/main/downloads/ling-sync-cli-0.1.3.tgz
ling-sync bridge start
ling-sync pair
```

在希望执行任务的浏览器窗口打开灵同步，进入“设置与账号 → 本地 CLI 配对”，输入返回的一次性配对码。浏览器重启后需重新配对。随后运行 `ling-sync doctor` 和 `ling-sync capabilities`。详细输入格式、草稿及任务核验方式见 [CLI 文档](cli/README.md)。

也可将以下话发给 Agent：

> 请帮我按照灵同步 README 安装并连接 CLI，提示我在目标浏览器的灵同步设置中输入一次性配对码；配对后检查支持的平台。执行发布前让我确认内容与目标，状态未知的任务不要重复提交。

当前为开发候选，平台能力和实际状态以工作台任务记录为准；CLI 直接发布目前受账号核验限制，视频仅交接上传。`filled`、`upload_started` 不是已发布或已保存草稿。

## 开发

```sh
npm ci
npm test -- --maxWorkers=2
npm run typecheck
npm run build
npm run verify
cd cli && npm test
```

扩展构建输出 `dist/` 和 `release/0.3.5/ling-sync.zip`。CLI 配对及平台发布仍需真实环境验收。
