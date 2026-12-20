# Game Social Studio · 游戏社媒运营助手

[下载完整技能 ZIP（v1.0.0）](https://github.com/Liammme/game-social-studio/releases/download/v1.0.0/game-social-studio.zip) · [查看技能说明](SKILL.md)

用你自己的游戏录屏做宣传。没录屏也能先查同类短片、设计拍法。支持本地抽帧、竖屏剪辑、字幕、封面、平台文案和分发台账。

## 第一次用

1. 下载并解压，保留整个 game-social-studio 文件夹。不要只复制 SKILL.md。
2. 在电脑上新建一个工作目录，把这个文件夹和一份自己的录屏放进去，用 Codex 打开工作目录。
3. 复制这段话：

> 读取 game-social-studio/SKILL.md 和需要的参考文件，按里面的步骤带我做第一条游戏宣传视频。先问我游戏怎么玩、希望吸引谁。找两条同类参考，写清出处。没录屏就告诉我录哪段，有录屏就检查工具、选高光、剪一条竖屏样片并配封面和文案。输出到单独的目录，先不要上传或发布。

如果通过 GitHub 的 Code 菜单下载源码，解压后把包含 SKILL.md 的文件夹改名为 game-social-studio。经常使用可按 [Codex 文档](https://developers.openai.com/codex/skills/) 把整个文件夹放入项目的 `.agents/skills/` 下，选择 `$game-social-studio`。

## 使用条件

- 搜索公开资料需联网。YouTube 官方接口批查可选，普通公开检索不用填密钥。
- 本地制作需要能执行脚本的助手、Node.js 18+、FFmpeg 和 ffprobe。仅有聊天窗口时可以做镜头单，无法处理本地录屏。
- 请用有权发布的录屏和声音。工具不自带通用游戏代玩器。脚本能准备发布包和本地排期；实际上传、预约、发布需要授权账号与平台支持，持续执行另需调度器。
- 不要把凭据、私人素材或发布台账提交到公开仓库。
