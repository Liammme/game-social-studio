# 从原帖找到自己能拍的镜头

## 有一句玩法就可以开始

把卖点拆成同类游戏、一个看得见的动作、可能感兴趣的相邻人群，各查一组。例：限时竞速 → time trial gameplay、last corner overtake、onboard photo finish。国内可搜「计时挑战」「最后一弯反超」「冲线慢放」。按目标市场改写为当地人会搜的表达。未公开的项目只用通用词。

先查目标平台公开原帖，按用户指定的数量和时间收口。没有指定时以最近 30 天为起点，优先找 6–12 条、至少 3 位作者。搜索引擎可用 site:youtube.com/shorts/ 等限定；国内可查抖音、小红书、哔哩哔哩，海外可查 Shorts、Reels、TikTok。单独参考 [Top Ads](https://ads.tiktok.com/business/creativecenter/inspiration/topads/pc/en)，不要把投放案例和自然流量排在一起。时间范围不够时标明扩到哪一天。少于目标数就按实交付，不凑数。

- 有浏览器，打开原帖，能看视频就看完整，有声音再谈节拍。只能看到搜索卡片就继续找能看的原片。不下载他人的视频，不越过登录限制。
- 仅当用户已配置并同意使用 YouTube 配额时，可让脚本先找候选。助手写 queries.json：`{"queries":["last corner overtake","time trial gameplay"],"region":"US","language":"en","days":30}`。执行 `node "<技能目录>/scripts/discover.mjs" queries.json candidates.json`。只从环境变量 YOUTUBE_API_KEY 读取授权。依据 [search.list](https://developers.google.com/youtube/v3/docs/search/list) 和 [videos.list](https://developers.google.com/youtube/v3/docs/videos/list)。短时长筛选不能证明视频属于 Shorts、作者所在地、受众国籍或热度。
- 断网或看不到动态画面时，交可复制搜索词和待验证拍法，请用户任选提供原帖、截图或有权分享的素材。不要把建议写成查到的结果。

## 留给下一步的证据

自己填写「参考.md」。一行一条：平台、原链接、作者、原题、发布时间、查看日期、搜索词、可见指标及单位、内容性质、能看到什么、值得试的动作。未知留空，数据不能从点赞倒推。仅标题不推断画面；封面只说构图；读到作者正文或评论但没看到视频，单独标「原文／评论」，只能据此转述观点；实看才写首秒、转折时间、揭晓时间；有声才能写音乐和音效。缺片尾的注明只看了几秒。

同账号至少三条其他相近时长、相近上线天数的自然内容，才报「本条播放 ÷ 其他几条播放中位数」，给分母、样本数和时间；分母为零或样本不齐就不算。首轮优先选一个不依靠名人、自己的玩法确实能复现的开头。

给用户最多三个提案，每条写「哪一个原帖的什么细节 → 自己的哪段素材 → 第一秒看到什么 → 最后揭晓什么」。标出推荐的一个和理由。没有已核实的视频就把创意标成自己的试拍假设。
