<h1 align="center">BranchTrace</h1>

<p align="center">
  <strong>这次 Git 改动，影响了哪些接口？</strong><br>
  从请求入口沿调用链往下看，点开任一步就能对比代码，还能问 Codex 为什么改这一行。
</p>

<p align="center">
  <a href="https://yangyanlei-jiang.github.io/BranchTrace/?lang=zh"><strong>在线体验 →</strong></a> ·
  <a href="https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/BranchTrace-Install-macOS.dmg">下载 macOS 版</a> ·
  <a href="https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/BranchTrace-Windows-x64.zip">下载 Windows x64 版</a> ·
  <a href="#使用-homebrew-安装">Homebrew</a> ·
  <a href="README.md">English</a>
</p>

[![左侧按目录查看变更文件，中间从 POST /api/orders 追到优惠和库存服务，右侧对照代码阅读 Codex 示例解读。](docs/preview-zh.png)](https://yangyanlei-jiang.github.io/BranchTrace/?lang=zh)

## 加优惠券，为什么还改了库存？

路由和控制器都没变。顺着调用链点开 [`OrderService.create()`](https://yangyanlei-jiang.github.io/BranchTrace/?lang=zh&step=order)，能看到结算前多了两次调用。点开下面的方法，看看这次要测哪些边界情况。

| 打开对应改动 | 审查时可以问 |
| --- | --- |
| [`discount()` 计算优惠](https://yangyanlei-jiang.github.io/BranchTrace/?lang=zh&step=discount) | 订单只有 12 元，用一张 20 元的券，应付金额会变成负数吗？ |
| [`reserve()` 预留库存](https://yangyanlei-jiang.github.io/BranchTrace/?lang=zh&step=stock) | 两个人同时买最后一件商品，第二笔订单会在哪一步等待？ |

点击「Codex 示例解读」可显示或隐藏代码右侧的说明。在线演示使用内置示例仓库和预写文案，只读、免登录，不会调用 AI。

## 用自己的分支试试

- **找出受影响的接口。** 在本机比较分支，无需切换分支。按目录查看改动文件，或从改动行数最多的接口开始，沿调用链[追踪变量和常量](#追踪方法变量和常量)。
- **[v0.2.9 新增](https://github.com/yangyanlei-jiang/BranchTrace/releases/tag/v0.2.9)** · [独立缩放代码](#在-ide-中定位代码)，全屏时可直接在左侧搜索和切换变更文件。
- **弄清楚为什么改。** 点 **Codex** 解读整个文件的变更，点 **Why?** 解读当前改动块或选中的代码。逐行说明直接显示在代码右侧，还可以继续追问。
- **整理并提交改动。** 在 [Git 工作台](#git-工作台)按块暂存或丢弃改动，核对暂存区后提交、推送，管理 GitLab 合并请求。

调用图和差异分析在本机完成。按需[启用 Codex](#用-codex-解读改动) 后，相关上下文会发送给 OpenAI。可使用 ChatGPT 订阅，也可绑定单独计费的 API Key。

[Mac 安装指南](#在-mac-上安装) · [Windows 安装指南](#在-windows-上安装) · [七种语言插件](#语言插件)覆盖 PHP/Laravel、JavaScript、TypeScript、Vue、Java、Go 和 Python · [分析边界](#隐私与分析边界)

## 查看一条链路

按 `⌘O` 或将可信的项目文件夹或文件拖入窗口。应用会找到 Git 根目录，拖入有改动的文件时会直接定位到该文件。点击顶栏项目名可切换最近的仓库或选择「新增项目」，按 Esc 可保留当前视图。Windows 上请用 Ctrl 代替 ⌘，用 `Ctrl+Shift+O` 打开单个文件。

启动时，BranchTrace 默认打开最近可用的仓库。如果指定了文件或文件夹，优先打开它所在的仓库。没有可用的最近项目时，会显示起始页供你选择。

点击顶栏齿轮，或按 macOS 的 `⌘,`、Windows 的 `Ctrl+,` 打开「设置」。「通用」可切换语言、设置启动时是否打开最近仓库和检查更新。两端都可以在「外观」切换「经典」（默认）和「macOS」主题，切换时会保留字体和差异配色。「字体」和「差异」可实时预览字体、行高、换行、制表符宽度、行号、语法高亮和增删行配色。更改自动保存在本机，「恢复本页默认值」只影响当前页。「工具」可选择 IDE 和查看语言插件。

### 用 Codex 解读改动

打开「设置 → 订阅」，任选一种连接方式。两种模式分别记住回答模型。

- **ChatGPT 订阅**。使用 ChatGPT 登录较新版本的 [Codex CLI](https://developers.openai.com/codex/cli/)，点击「连接 Codex」。这里可以查看剩余额度和重置时间。连接时默认开启自动项目概览，如需手动控制，请在连接前取消勾选。
- **OpenAI API Key**。展开「绑定 API Key」，输入自己的密钥并点击「验证并绑定」。应用查询模型列表，将密钥存入 macOS 钥匙串或 Windows 凭据管理器。API 模式无需 CLI，使用 [Responses API](https://developers.openai.com/api/docs/guides/text/) 单独计费。绑定时会关闭自动概览。断开后会移除保存在本机的密钥，可重新连接 ChatGPT。

开启自动概览后，应用会向 OpenAI 发送当前及后续项目的部分相对路径、目录及扩展名统计、符号名和调用关系，不含源码正文。概览按账号、仓库和语言以明文保存在本机。在「订阅 → 项目概览」可以手动生成或刷新。断开连接会清空本机概览，保留 CLI 登录。

1. 点击代码详情顶部的 **Codex** 解读整个文件的差异。点击改动块的 **Why?** 解读当前块。选中部分代码后点击所在块的 **Why?**，只发送选区、增删标记、相对路径和块编号。
2. 点击「逐行解释」，解释会直接显示在对应代码右侧。点击「返回回答」恢复对话和草稿。解读时会跳过常见的纯声明、注释、空行和单独的括号。删除行显示旧行号。即使简答只使用采样片段，逐行解释也会遍历完整范围，每批最多 32 行。点击「本批后停止」或关闭回复框即可停止后续请求，已发送的请求仍可能计费。
3. 回车追问，Shift+回车换行。追问会附带原上下文及最近最多四轮对话，可展开「发送内容」核对。拖动标题栏移动回复框，双击复位。可在「订阅」中关闭拖动。点击调用链标题栏的 ⇄ 可交换调用链和代码详情的位置。

仅在有权分享的项目中启用。文件和改动块解读可能包含相关调用、项目概览和源码。自动遮盖可能遗漏敏感信息。生成内容会消耗订阅额度或产生 API 费用。对话仅在当前分析期间保留在内存中。

### 选择比较范围

| 审查目标 | 左侧（分析分支） | 右侧（比较基准） | 包含工作区 |
| --- | --- | --- | --- |
| 审查 AI 改完代码后工作区里的所有未提交变更 | `HEAD` | `HEAD` | 开启 |
| 留在 `main` 上审查同事的分支 | `origin/feature` | `main` | 关闭 |
| 查看当前功能分支已提交的改动 | 当前分支 | `origin/main` | 关闭 |
| 比较最近一次提交与它的第一个父提交 | `HEAD` | `HEAD~1` | 关闭 |

点击任一分支名可搜索本地分支和远端跟踪分支，点 **⇄** 可互换左右两侧。图中展示左侧分支自双方共同祖先以来的改动。BranchTrace 读取本机已有的分支信息，如需查看远端最新提交，请先执行 `git fetch`。

左侧选中当前检出的分支或 `HEAD` 时，才可勾选「包含工作区」，同时查看已暂存、未暂存和未跟踪的改动。切回当前分支时会恢复之前的勾选状态。

文件列表和调用图遵循当前工作区各级 `.gitignore`、`.git/info/exclude` 和 Git 全局忽略规则，已跟踪但命中规则的文件也会隐藏。Git 工作台仍会完整列出待暂存或待提交的改动，方便操作前核对。

### 阅读调用图

左侧默认打开「文件」，按目录分组并显示各目录下的变更文件数。文件夹默认展开，点击即可折叠或重新展开。搜索会展开匹配的目录，清空搜索后恢复原来的折叠状态。点击「入口」可按接口和方法浏览。

1. **找入口。** 「入口」列表按每个接口调用链上的新增与删除行数之和降序排列，皇冠标出改动行数最多的接口。按 `⌘F` 可搜索路由、函数或文件。
2. **看差异。** 绿色边框表示有改动，灰色边框表示未改动，文件引用用虚线表示。点节点可查看差异和源码。「节点改动」展示与当前节点相关的差异块，「文件差异」展示该文件的全部差异块。拖动画布空白处可平移，缩放按钮可调整视野。
3. **检查其余改动。** 在「独立改动」中查看未关联到入口的变更，或切到「文件」查看变更文件列表。按 `⌘R` 刷新，按 `⌘0` 回到起始页。

<details>
<summary>默认比较基准和接口排序规则</summary>

应用优先识别 `origin` 的默认分支和常用主分支名。当前已在主分支上或无法识别主分支时，默认选 `HEAD~1`。没有父提交时选 `HEAD`，没有任何提交时从空目录开始比较。

同一个接口内，每个节点只统计一次，即使多条路径经过它或存在循环调用。增删行数相同时，先比较改动方法数，再比较改动节点数。搜索会保留原排名。

</details>

## 语言插件

点「语言插件」可查看内置的七种分析器。插件在本地读取源码，无需为每种语言安装运行环境。没有匹配插件的文本文件仍可查看差异。

| 语言 | 支持的常见写法 |
| --- | --- |
| Java（`.java`） | Spring MVC、JAX-RS 接口，带类型的字段和参数调用，能唯一定位的接口实现 |
| Go（`.go`） | `net/http`、Gin、Echo 路由注册，带接收者的方法，跨包调用和导入别名 |
| Python（`.py`） | FastAPI 和 Flask 装饰器，Django 的 `path` 和 `re_path`，异步函数、类方法和显式导入 |
| PHP / Laravel | 路由分组、控制器、服务方法和常见管道写法 |
| JavaScript | 函数、路由调用和本地模块导入 |
| TypeScript | 带类型的方法、装饰器和本地模块导入 |
| Vue | `<script>` 和 `<script setup>` 中的 JavaScript 与 TypeScript |

支持追踪简单赋值、传参和返回值。动态拼接路径、运行时依赖注入、无法区分的重载和复杂解构可能无法完整识别。

要支持新语言，可在 [Web/plugins](Web/plugins) 中添加插件，注册扩展名并提供定义和引用的识别规则，再重新构建应用。详见[插件开发指南](PLUGINS.md)。

## 在 Mac 上安装

[macOS ZIP](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/BranchTrace-macOS.zip) · [SHA-256 校验值](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/SHA256SUMS) · [全部版本](https://github.com/yangyanlei-jiang/BranchTrace/releases)

支持 **macOS 13 及以上版本**，一个安装包兼容 **Apple Silicon 和 Intel**。分析本地仓库需要系统 Git。如果 `/usr/bin/git --version` 执行失败，请运行 `xcode-select --install` 并按提示完成安装。

1. 打开 [DMG 安装包](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/BranchTrace-Install-macOS.dmg)，把左侧的 **BranchTrace** 拖到右侧的「应用程序」文件夹，等复制完成后再推出磁盘映像。也可以下载 [ZIP 压缩包](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/BranchTrace-macOS.zip)，解压后把 **BranchTrace.app** 移入「应用程序」。
2. 从「应用程序」打开 BranchTrace，点击 **Try example** 体验示例，或将本地 Git 项目拖入窗口。界面默认英文，点击地球图标可切换为简体中文，应用会记住选择。

**首次打开**时，macOS 可能提示无法验证开发者。应用采用临时签名，未经 Apple 公证。运行 `shasum -a 256 ~/Downloads/BranchTrace-Install-macOS.dmg`，与 [DMG 校验值](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/BranchTrace-Install-macOS.dmg.sha256) 核对。如果从「应用程序」启动时被拦截，请先关闭提示。仅在确认来源可信后，前往「系统设置 → 隐私与安全性」，找到 BranchTrace，选择「仍要打开」并确认。详见 [Apple 官方指引](https://support.apple.com/zh-cn/102445)。

### 使用 Homebrew 安装

已安装 [Homebrew](https://brew.sh/zh-cn/) 的用户可以将本仓库添加为软件源，然后安装应用。

```sh
brew tap yangyanlei-jiang/branchtrace https://github.com/yangyanlei-jiang/BranchTrace.git
brew install --cask yangyanlei-jiang/branchtrace/branchtrace
```

更新时先运行 `brew update`，再运行 `brew upgrade --cask yangyanlei-jiang/branchtrace/branchtrace`。首次打开时也请参考上方说明。

## 在 Windows 上安装

1. 支持 Windows 10、11 的 x64 版本。请安装 [Git for Windows](https://git-scm.com/download/win) 和 [Microsoft Edge WebView2 运行时](https://developer.microsoft.com/zh-cn/microsoft-edge/webview2/)。安装包自带 .NET 运行时。
2. 下载 [BranchTrace-Windows-x64.zip](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/BranchTrace-Windows-x64.zip)，将整个 **BranchTrace** 目录解压到可写位置。保留与 `BranchTrace.exe` 同级的 `Web` 目录及 `LICENSE`。
3. 双击 **BranchTrace.exe**。此版尚未进行 Windows 代码签名。可用 PowerShell 运行 `Get-FileHash .\BranchTrace-Windows-x64.zip -Algorithm SHA256`，与同版本 [`SHA256SUMS`](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/SHA256SUMS) 核对。

## 检查更新

从 0.1.3 起，应用启动时默认会访问 GitHub 公开发布接口检查新版，不发送本地代码或仓库路径。在起始页或使用说明中也可点击「检查更新」。确认更新后，应用下载对应平台的 ZIP，核对 GitHub 提供的文件大小和 SHA-256，安装并重启。重启会清空当前追踪列表。请将应用放在可写位置。用 Homebrew 安装时，建议通过上面的升级命令保持版本记录同步。使用 0.1.3 之前版本的用户请手动安装最新版。
自 v0.2.4 起，更新窗口会显示当前版本、目标版本、更新内容和下载大小。点击「下载更新并重启」后显示进度，下载和校验期间可以取消。失败时可重新检查或打开发布页。


## 在 IDE 中定位代码

点击「代码详情」标题栏的「代码全屏」，可在左侧搜索和切换变更文件。点击侧栏按钮可隐藏或重新打开文件列表。全屏时仍可用 Codex 解读文件、改动块或选区，查看逐行说明并追问。点击底部「相邻节点」可收起或重新展开列表。按 Esc 可依次关闭菜单、回复和全屏视图。

用代码区的 **− / +** 按钮缩放源码和差异，调用图大小保持不变。也可以在代码上双指捏合，或按住 **⌘**（macOS）或 **Ctrl**（Windows）配合加减键或滚轮缩放。点击百分比恢复设置中的字号。应用会记住缩放比例。

双击代码选词，右键选择「复制」或「询问 AI」。未选中时，这两项只处理右键点击的那一行。「在 IDE 中打开」会定位到工作区文件的对应行。审查其他分支时，工作区的内容和行号可能与所选分支不同。删除行会定位到附近仍存在的行。示例文件和已删除的文件无法打开。点击代码标签旁的 **IDE**，可选择系统默认应用或指定编辑器，设置会保留。支持 VS Code、Cursor、JetBrains 系列和 Sublime Text，macOS 另支持 Xcode。如果系统默认应用无法按行跳转，请改选支持的 IDE。

## 追踪方法、变量和常量

- 选择文件后，用图上方的菜单切换入口和方法。橙色虚线表示可能的版本分派，无法据此确定实际请求使用的版本。
- 点击节点查看新增、修改的方法，再选方法查看变量和直接调用方。蓝色边框标出调用方。点击画布右上角的全屏按钮进入全屏，按 Esc 退出。
- 选择变量加入追踪列表，查看赋值、参数传递、改名和使用位置。点击色块可独立修改颜色，点击记录跳转到对应代码行。切换仓库后清空追踪。变量标记为修改也可能表示使用位置有变化，静态分析无法确定运行时的值。
- 在方法浮层或代码详情中选中常量，可查看定义、引用和简单的值传递。每项追踪可单独选色。图上用虚线标注常量引用。支持 PHP 类常量、Java 的 `static final`、Go 的 `const`、Python 模块常量和 JavaScript、TypeScript 的 `const` 等常见写法。

## Git 工作台

左侧选择当前检出的分支或 HEAD，勾选「包含工作区」，点击底部「Git 工作台」。仅对可信仓库启用。工作台使用本机 Git，可能执行已配置的过滤器、凭据助手和钩子。示例仓库保持只读。

- 「文件」用浅色卡片区分变更类型，支持按状态和位置筛选。同一文件可同时显示已提交、已暂存和工作区。列表以分支净差异为准，点击「暂存区」旁的计数可检查整个暂存区，包括在比较中相互抵消的改动。
- 右键单击文件卡片或点「…」，选择「复制文件路径」即可复制不含行号的本地完整路径。已提交的文件也支持复制。菜单还提供文件定位、暂存、取消暂存和丢弃未暂存改动等操作。「移除文件」暂存删除并保留本地副本。「忽略文件」只为未跟踪文件添加本仓库的 `.git/info/exclude` 规则。首次写入前需要启用 Git 操作。
- 右侧差异块左边两列分别是旧行号和新行号。点标题右侧的「暂存区块」或「放弃区块」只处理选中的工作区改动。重叠的已暂存与未暂存改动请打开「分块操作」分别处理。文件未再次更改时，可在下一次写操作或切换会话前恢复上个块。对干净文件的已提交块可生成反向修改。新增、删除、二进制、仅权限变化或超大改动请按文件处理。
- 「提交」包含整个暂存区。「推送」将已核对的提交非强制推送到一个远程分支，已关联时会显示当前上游，只有需要更改跟踪关系时才选择新的上游。建议使用 HTTPS 或 SSH。HTTP 可能泄露代码和凭据，每次推送都需要单独确认。请预先配置 Git 凭据。推送被拒绝时先用 Git 同步远端。
- 「GitLab MR」支持 HTTPS 实例。核对服务器和项目路径后，输入具备 API 权限的个人访问令牌。令牌仅保留在当前会话。可在同一项目内匹配或新建 MR、指定评审人、评论、查看 CI 和审批、重试失败的流水线，并核对提交后确认合并。权限由 GitLab 服务端校验。使用后可断开关联。
- 「排版」可调整三栏顺序、暂存区和操作栏的位置。拖动分隔线调整栏宽。

## 隐私与分析边界

- 分析在本机完成，无需登录 GitHub。默认分析只读，不拉取远端、不上传源码。启用工作台后，可主动修改文件、暂存区和分支，推送提交并向选择的 GitLab 实例发送请求。起始页最多记录六个最近打开的仓库路径，可点「清空记录」移除。
- 只加载随应用构建的插件。分析时禁用 Git 外部差异工具、文本转换和自定义清理过滤器。使用 Git LFS 或自定义过滤器时，结果可能与终端中的 Git 差异有出入。
- 连线由静态分析推断。动态调用、依赖注入、同名方法和复杂路径别名可能导致遗漏或误判。多个方法也可能共用同一段 Git 补丁。找不到入口的改动可在「独立改动」或「文件」中查看。
- 默认跳过常见依赖和构建目录中的未跟踪文件及未修改源码。每次最多展示 3,000 个变更文件，含上下文共扫描最多 12,000 个文件。单个源码文件上限 4 MiB，源码总字节数不限，内存用量会随项目规模增加。补丁上限为每个 4 MiB、合计 32 MiB。底部提示会列出跳过的文件路径和原因。

## 反馈问题

发现调用链漏掉了一步，或连到了错误的方法？欢迎[提交 Issue](https://github.com/yangyanlei-jiang/BranchTrace/issues/new)，附上应用版本、操作系统、语言和框架、预期与实际的调用路径。请用最小的脱敏示例复现，避免贴出私有代码、仓库路径或凭据。

## 从源码构建

### macOS

先安装 Go 1.23 或更高版本和 Xcode 或 Xcode 命令行工具，然后执行

```sh
git clone https://github.com/yangyanlei-jiang/BranchTrace.git
cd BranchTrace
./build.sh
open build/BranchTrace.app
```

### Windows

从源码构建时，请安装 Go 1.23 或更高版本、.NET 10 SDK 和 PowerShell 7，在仓库根目录运行 `./Windows/package.ps1`，便携版 ZIP 会生成到 `build/`。

### 打包与发布

macOS 打包需要 Python 3.11 或更高版本和 pip。构建后运行 `./package.sh`，脚本会在临时目录下载[固定版本的打包工具](Tools/installer-requirements.txt)，创建拖拽安装窗口，验证两个安装包中的应用，并在 `build/` 生成 DMG、ZIP 和 `SHA256SUMS`。

推送与 [Info.plist](Resources/Info.plist) 和 [Windows 项目](Windows/BranchTrace.csproj) 版本号一致的标签（如 `v0.2.4`）会触发[自动发布流程](.github/workflows/release.yml)。在 Actions 页面点击 **Run workflow** 只会验证打包，不会发布。发布后，用新版本的 `SHA256SUMS` 更新 [Homebrew 配置](Casks/branchtrace.rb) 中的版本号和 ZIP 校验值。

## 许可

BranchTrace 按 [MIT + NO CLAUDE（MITNC-1.0）](LICENSE) 公开源码。该许可证在标准 MIT 条款基础上增加了特定主体的使用限制及再分发要求，属于源码可见（source-available）许可，不符合 OSI 的开源定义。使用和再分发前请阅读完整许可条款。
