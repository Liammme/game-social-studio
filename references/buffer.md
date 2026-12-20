# 用 Buffer 官方 CLI 接入自己的自动化任务

适合已经用 Buffer 网页跑通过一条 YouTube Shorts、现在想少填几遍表的人。只需要到点自动发，用网页的 Automatic 就够了。下面这条路能把本地成片、上传回执和发帖任务接在一起。

配套程序只负责生成文件。以下官方 CLI 需要你自己安装、联网和授权，按文档配置，未用真实账号代投。只处理本人有权管理的频道。若组织要求审批、账号仅支持提醒，或缺少必需的披露选项，走原有审批或平台后台，别用本章的公开排期输入。

## 连接自己的频道

先在[频道设置](https://publish.buffer.com/settings/channels)连接目标 YouTube 频道。打开 Buffer 的 Settings → API，为自己的任务创建最小权限的密钥。查询账号、读写帖子和读写媒体分别核对 `account:read`、`posts:read`、`posts:write`、`assets:read`、`assets:write`。在本机密钥管理器中配置环境变量 `BUFFER_API_KEY`，不要贴到聊天或存进剪辑表。个人密钥限自己的工作流，给他人账号提供服务另走 [OAuth 授权](https://developers.buffer.com/guides/authentication.html)。

安装 [Buffer CLI](https://developers.buffer.com/guides/cli.html) 后核对当前版本的命令。第一行会安装全局命令。已安装可跳过。

```sh
npm install -g @bufferapp/cli
buffer --version
buffer doctor
buffer account
buffer channels list
buffer assets upload --help
buffer schema describe posts create
```

找到目标组织和频道，确认服务为 YouTube 且拥有自动发布权限。多个同名频道按 ID 区分。缺少上传命令、权限或字段不匹配时，先核对 CLI 版本及官方指南。命令输出可能含私人信息，不要直接分享。

## 第一次，只建一条草稿

在批次工作目录，由助手按[选片和制作](production.md)生成成片。核对定稿和当地时间后，用 `node "<技能目录>/scripts/queue.mjs" out-run-01 2030-01-02T01:00Z open-a` 创建本地 queue.json。使用实际未来 UTC 时间；一次多传编号时按每隔 24 小时排一条。先查[分发台账](distribution.md)，严禁对已有任务再次建单。下文以 open-a 为例。

**上传成片。** 仅在该次上传已获授权后操作。**** 先看完 MP4，核对授权、是否误录账号和私聊。按本机 `buffer assets upload --help` 显示的语法，把这个 MP4 上传至目标组织。此步会把文件交给 Buffer，已完成的上传不能靠取消上传接口撤回。记录回执中的媒体 `id`，等素材就绪后再继续。查看[官方上传说明](https://developers.buffer.com/guides/hosting-media.html)。不要用本地路径、帖子编号或视频网址代替媒体 ID。

**填清单。** 在 queue.json 对应条目填写 `channelId` 和 `assetId`，都用带引号的字符串；填写 `description`。按事实分别填写 AI 辅助创作 `aiAssisted`、面向儿童 `madeForKids`、需要披露 AI 生成内容 `isAiGenerated`。这三处都要把 null 改成不加引号的 true 或 false，切勿让模型默认代选。参照[字段定义](https://developers.buffer.com/types/YoutubePostMetadataInput.html)和 [YouTube 披露要求](https://support.google.com/youtube/answer/14328491?hl=en)。

**本地预检。** 下面两行只准备输入并做 CLI 参数预检。官方 `--dry-run` 不校验实际上线权限。

```sh
node "<技能目录>/scripts/prepare.mjs" out-run-01 open-a
buffer posts create --input out-run-01/open-a.draft.json --dry-run
```

打开生成的文件，确认 `saveToDraft` 为 true，`privacy` 为 private，目标频道、视频和内容都对。确认要将文案与排版提交给 Buffer 后，再执行下一行，它会在托管端创建一条真实草稿。

```sh
buffer posts create --input out-run-01/open-a.draft.json
```

保存返回的帖子 ID 到该条 `postId`，将 `state` 改成“已建草稿”。打开 Buffer 的 Drafts 查这条记录。第一条直接在网页里核对并安排时间，别再另建公开任务。详情见[草稿接口](https://developers.buffer.com/examples/create-draft-post.html)。

## 后续视频，授权后按指定时间公开

只用此前没有建过任务的新视频。再次核对频道及历史队列，上传、记录素材编号并填齐清单。这次不要先提交草稿。举例用另一批的 `open-b`，目录和编号换成实际值。

在 queue.json 复核 `dueAt` 为未来的 UTC 时间，保留毫秒格式。确认愿意公开它时，专门把这条的 `approved` 改为 true，`privacy` 改为 "public"。以下两行仍然只检查参数。

```sh
node "<技能目录>/scripts/prepare.mjs" out-run-02 open-b --schedule
buffer posts create --input out-run-02/open-b.schedule.json --dry-run
```

复查生成的 `schedule.json` 内容。应为 `automatic`、`customScheduled`、`saveToDraft=false`，分类为游戏 `20`，类型为 `short`。再查一次目标频道的时区、排期和相同内容。若提交前又改了视频或文案，停止，重新核实后再准备新批次。

**下一行会创建真实的定时公开任务。仅在已批准发布且查无重复时执行一次。**

```sh
buffer posts create --input out-run-02/open-b.schedule.json
```

按[排期规则](https://developers.buffer.com/guides/posts-and-scheduling.html)，托管端会在指定时间尝试自动发布。拿到回执立即写回 `postId`，把本地状态改为“已排期”。随手重复执行这行命令可能产生第二个任务，本地生成器无法拦截直接调用官方 CLI 的操作。

## 回读与停机

把命令里的 POST_ID 和 CHANNEL_ID 换为实际编号。第一行读取一条任务，第二行用来检查频道的其他任务。

```sh
buffer posts get --id POST_ID --fields id,status,schedulingType,dueAt,sentAt,externalLink,notificationStatus
buffer posts list --channel-id CHANNEL_ID
```

`scheduled` 表示排好，`sending` 表示仍在发送。只有确认类型为 automatic，返回 sent 并核对公开作品后才算发完，记下 `sentAt` 和 `externalLink`。链接为空就到平台确认。提醒模式的 sent 可能只表示已发出提醒。见 [Post 字段](https://developers.buffer.com/types/Post.html)和[状态表](https://developers.buffer.com/types/PostStatus.html)。

## 给自己的定时 Agent

让助手先用只读和本地预检模式跑完一次。确认目标频道、每日次数、可发布范围及停机条件后，再给自动化工具设置相应权限。以下是任务说明，需在你自己的任务调度器中配置。它不会随资料自动生效。

> 每天按我设定的时区运行。只处理白名单频道和明确批准的批次。先读本地历史及该频道远端排期，检查内容编号、最终文件摘要、频道和目标日期。拿到独占任务锁，确认未处理，再开始上传。上传成功写回媒体 ID。用配套工具生成正式输入，执行 dry-run。比较最新文件摘要、标题和发布时间，确认与我批准的批次完全一致。准备提交前把本地状态持久化为“提交中”，只提交一次，返回后立即保存帖子编号并回查排期。未获批准的文件只做本地预检，不上传。已有任务、同名文件、权限变化、渠道改为提醒、平台需要额外确认、超时、返回未明或历史中有未解决的“提交中”，都停止该频道新任务并通知我，不自动重发。到点后另跑只读检查，把状态、实际时间和公开地址写回，有异常只报告。不要把令牌、原始响应或密钥打印到报告中。

先用几条不同的作品填好未来几天的排期。这样即使本地电脑关机，已经成功进入 Buffer 自动队列的任务仍可由服务端执行。本地新录制、新剪辑和回执检查需要调度器运行。
