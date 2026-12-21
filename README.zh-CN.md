# BranchTrace

[English](README.md) · **简体中文**

**[下载 macOS 安装包（DMG）](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/BranchTrace-Install-macOS.dmg)** · **[下载 Windows x64 版](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/BranchTrace-Windows-x64.zip)** · [macOS ZIP](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/BranchTrace-macOS.zip) · [ZIP 校验值](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/SHA256SUMS) · [全部版本](https://github.com/yangyanlei-jiang/BranchTrace/releases)

**从接口出发，沿着调用链查看所选 Git 分支的改动。** BranchTrace 是一款在 macOS 和 Windows 上本地运行的代码审查工具。

例如，下单接口本身没改，折扣计算和库存预留却都变了。打开内置示例，选择 `POST /api/orders`，就能沿着 `OrderController.store()` 找到 `OrderService.create()`，再分别查看 `discount()` 和 `reserve()` 的差异。图中会保留串联这些改动的未修改方法。

![BranchTrace 示例](docs/preview.png)

## 在 Mac 上安装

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

### 从源码构建

先安装 Xcode 或 Xcode 命令行工具，然后执行

```sh
git clone https://github.com/yangyanlei-jiang/BranchTrace.git
cd BranchTrace
./build.sh
open build/BranchTrace.app
```

打包需要 Python 3.11 或更高版本和 pip。构建后运行 `./package.sh`，脚本会在临时目录下载[固定版本的打包工具](Tools/installer-requirements.txt)，创建拖拽安装窗口，验证两个安装包中的应用，并在 `build/` 生成 DMG、ZIP 和 `SHA256SUMS`。推送与 [Info.plist](Resources/Info.plist) 和 [Windows 项目](Windows/BranchTrace.csproj) 版本号一致的标签（如 `v0.1.5`）会触发[自动发布流程](.github/workflows/release.yml)。在 Actions 页面点击 **Run workflow** 只会验证打包，不会发布。发布后，用新版本的 `SHA256SUMS` 更新 [Homebrew 配置](Casks/branchtrace.rb) 中的版本号和 ZIP 校验值。

## 在 Windows 上安装

1. 支持 Windows 10、11 的 x64 版本。请安装 [Git for Windows](https://git-scm.com/download/win) 和 [Microsoft Edge WebView2 运行时](https://developer.microsoft.com/zh-cn/microsoft-edge/webview2/)。安装包自带 .NET 运行时。
2. 下载 [BranchTrace-Windows-x64.zip](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/BranchTrace-Windows-x64.zip)，将整个 **BranchTrace** 目录解压到可写位置。保留与 `BranchTrace.exe` 同级的 `Web` 目录及 `LICENSE`。
3. 双击 **BranchTrace.exe**。此版尚未进行 Windows 代码签名。可用 PowerShell 运行 `Get-FileHash .\BranchTrace-Windows-x64.zip -Algorithm SHA256`，与同版本 `SHA256SUMS` 核对。

从源码构建时，请安装 .NET 10 SDK 和 PowerShell 7，在仓库根目录运行 `./Windows/package.ps1`，便携版 ZIP 会生成到 `build/`。

## 检查更新

从 0.1.3 起，应用启动时会访问 GitHub 公开发布接口检查新版，不发送本地代码或仓库路径。在起始页或使用说明中也可点击「检查更新」。确认更新后，应用下载对应平台的 ZIP，核对 GitHub 提供的文件大小和 SHA-256，安装并重启。重启会清空当前追踪列表。请将应用放在可写位置。用 Homebrew 安装时，建议通过上面的升级命令保持版本记录同步。使用 0.1.3 之前版本的用户请手动安装最新版。

## 查看一条链路

Windows 上请把下文的 ⌘ 换成 Ctrl。按 `Ctrl+Shift+O` 可选择单个文件。

1. 在起始页点「体验示例」，或用 `⌘O` **关联本地 Git 仓库**。可直接拖入可信的项目目录或其中的文件。应用自动定位 Git 根目录，并选中有改动的目标文件。点击顶栏项目名可直接切换最近的仓库，也可选择「新增项目」。按 Esc 关闭菜单并保留当前调用图。
2. **选择左右分支**。左侧是要分析的分支，右侧是比较基准。点击任一名称可搜索本地分支或远端跟踪分支，点中间的 **⇄** 即可互换。图中显示左侧分支从共同祖先以来的改动。例如，检出 `main` 时，左选 `origin/feature`、右选 `main` 就能审查同事的改动，当前检出的分支保持不变。
3. 左侧选中当前检出的分支或 `HEAD` 时，可勾选「**包含工作区**」，同时查看已暂存、未暂存和未跟踪的修改。选其他分支时只分析该分支已提交的内容，切回来自动恢复勾选偏好。双击代码在 IDE 中打开的是本地文件，内容和行号可能与所选分支不同。
4. 在左侧**选择入口**。接口按整条调用链的新增行数与删除行数之和降序排列，金色小皇冠标记改动最多的接口。同一接口内的共享调用和循环调用只统计一次。行数相同时，先比较改动方法数，再比较改动节点数。搜索会保留原排名。用 `⌘F` 搜索接口、函数和文件。拖动画布空白处平移，用缩放按钮调整视野。
5. **点击节点**，在右侧查看对应的差异与源码。绿色边框标出有改动的节点，灰色边框标出未改动的节点，虚线表示文件引用。也可以切换到左侧「文件」，按变更文件逐个检查。修改代码后按 `⌘R` 重新分析，按 `⌘0` 返回起始页。

| 想看什么 | 比较基准 | 包含工作区 |
| --- | --- | --- |
| 当前分支相对主分支已提交的改动 | `main` 或 `origin/main` | 关闭 |
| 最近一次提交相对第一父提交的改动 | `HEAD~1` | 关闭 |
| 仅看尚未提交的改动 | `HEAD` | 开启 |

应用优先识别 `origin` 的默认分支和常用主分支名。当前已在主分支上或无法识别主分支时，默认选 `HEAD~1`。没有父提交时选 `HEAD`，没有任何提交时从空目录开始比较。

## 在 IDE 中定位代码

双击源码或差异中的一行，即可打开工作区文件并跳转到对应行。删除行会定位到附近仍存在的行。示例文件和已删除的文件无法打开。点击代码标签旁的 **IDE**，可选择系统默认应用或指定编辑器，设置会保留。支持 VS Code、Cursor、JetBrains 系列和 Sublime Text，macOS 另支持 Xcode。如果系统默认应用无法按行跳转，请改选支持的 IDE。

## 追踪方法、变量和常量

- 在方法浮层或代码详情中选中常量，可查看定义、引用和简单的值传递。每项追踪可单独选色。图上用虚线标注常量引用。支持 PHP 类常量、Java 的 `static final`、Go 的 `const`、Python 模块常量和 JavaScript、TypeScript 的 `const` 等常见写法。

- 选择文件后，用图上方的菜单切换入口和方法。橙色虚线表示可能的版本分派，无法据此确定实际请求使用的版本。
- 点击节点查看新增、修改的方法，再选方法查看变量和直接调用方。蓝色边框标出调用方。点击画布右上角的全屏按钮进入全屏，按 Esc 退出。
- 选择变量加入追踪列表，查看赋值、参数传递、改名和使用位置。点击色块可独立修改颜色，点击记录跳转到对应代码行。切换仓库后清空追踪。变量标记为修改也可能表示使用位置有变化，静态分析无法确定运行时的值。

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

## 隐私与分析边界

- 分析在本机完成，无需登录 GitHub。应用只读访问仓库，不拉取远端、不上传源码、不修改工作区或暂存区。起始页最多记录六个最近打开的仓库路径，可点「清空记录」移除。
- 只加载随应用构建的插件。分析时禁用 Git 外部差异工具、文本转换和自定义清理过滤器。使用 Git LFS 或自定义过滤器时，结果可能与终端中的 Git 差异有出入。
- 连线由静态分析推断。动态调用、依赖注入、同名方法和复杂路径别名可能导致遗漏或误判。多个方法也可能共用同一段 Git 补丁。找不到入口的改动可在「独立改动」或「文件」中查看。
- 默认跳过常见依赖和构建目录中的未跟踪文件及未修改源码。每次最多展示 3,000 个变更文件，含上下文共扫描最多 12,000 个文件。单个源码文件上限 4 MiB，源码总字节数不限，内存用量会随项目规模增加。补丁上限为每个 4 MiB、合计 32 MiB。底部提示会列出跳过的文件路径和原因。

## 许可

BranchTrace 按 [MIT + NO CLAUDE（MITNC-1.0）](LICENSE) 公开源码。该许可证在标准 MIT 条款基础上增加了特定主体的使用限制及再分发要求，属于源码可见（source-available）许可，不符合 OSI 的开源定义。使用和再分发前请阅读完整许可条款。
