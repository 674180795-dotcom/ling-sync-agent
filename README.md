# 灵同步 0.3.5

在浏览器中编辑动态、文章和视频，并通过本地 CLI 让 Agent 调用灵同步。当前为开发候选，平台能力和实际状态以工作台任务记录为准；CLI 直接发布目前受账号核验限制，视频仅交接上传。

## 安装扩展

下载 [灵同步 0.3.5](downloads/ling-sync-0.3.5.zip)，解压到不会随手删除的目录。在 Ego 扩展管理页开启开发者模式，选择“加载已解压的扩展程序”，选择解压目录。更新时保留原目录并在扩展管理页重新加载。安装后打开工作台，点击“Agent 调用插件”获取配对指引。

## 安装 CLI

需要 Node.js 24.11–24.x、运行中的 Ego 和已加载的灵同步扩展：

```sh
npm install -g https://github.com/674180795-dotcom/ling-sync-agent/raw/main/downloads/ling-sync-cli-0.1.3.tgz
ling-sync bridge start
ling-sync pair
```

在目标 Ego 窗口打开灵同步，进入“设置与账号 → 本地 CLI 配对”，输入返回的一次性配对码。浏览器重启后需重新配对。随后运行 `ling-sync doctor` 和 `ling-sync capabilities`。详细输入格式、草稿及任务核验方式见 [CLI 文档](cli/README.md)。

也可将以下话发给你的 Agent：

> 请帮我安装并连接灵同步 CLI。先按照本仓库 README 的安装命令操作，再提示我在 Ego 中输入一次性配对码；配对后检查支持的平台。执行发布前让我确认内容与目标，状态未知的任务不要重复提交。

如果还没有安装扩展，可把以下话发给支持浏览器操作的 Agent：

> 请从 https://github.com/674180795-dotcom/ling-sync-agent 下载 downloads/ling-sync-0.3.5.zip，解压到长期保留的目录；打开 Ego 扩展管理页，开启开发者模式，加载已解压的扩展程序并选择该目录。需要我操作时请提示我。安装后核对版本 0.3.5，不要删除安装目录。

## 开发

```sh
npm ci
npm test -- --maxWorkers=2
npm run typecheck
npm run build
npm run verify
cd cli && npm test
```

扩展构建输出 `dist/` 和 `release/0.3.5/ling-sync.zip`。CLI 配对及平台发布仍需真实环境验收；`filled`、`upload_started` 不是已发布或已保存草稿。
