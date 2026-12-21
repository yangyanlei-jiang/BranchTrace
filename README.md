# BranchTrace

**English** · [简体中文](README.zh-CN.md)

**[Download for macOS (.dmg)](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/BranchTrace-Install-macOS.dmg)** · **[Download for Windows x64](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/BranchTrace-Windows-x64.zip)** · [macOS ZIP](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/BranchTrace-macOS.zip) · [ZIP checksums](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/SHA256SUMS) · [All releases](https://github.com/yangyanlei-jiang/BranchTrace/releases)

**Review Git changes by following calls from an API endpoint.** BranchTrace is a local macOS and Windows app that maps the changes on a selected branch to the functions and methods they affect.

Suppose an order endpoint stays the same, but a branch changes both coupon discounts and stock reservations. In the built-in example, start at `POST /api/orders`, follow `OrderController.store()` to `OrderService.create()`, then click `discount()` or `reserve()` to inspect each diff. Unchanged methods stay in the graph so you can follow the whole path.

![An order endpoint branching into discount and stock changes, with the selected method’s diff on the right](docs/preview.png)

## Install on macOS

BranchTrace runs on **macOS 13 or later** on both **Apple Silicon and Intel**. To analyze local repositories it uses Apple’s Git. If `/usr/bin/git --version` fails, run `xcode-select --install` and finish the installation.

1. Open the [DMG](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/BranchTrace-Install-macOS.dmg) and drag **BranchTrace** on the left onto **Applications** on the right. Wait for the copy to finish, then eject the disk image. If you prefer the [ZIP](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/BranchTrace-macOS.zip), unzip it and move **BranchTrace.app** to **Applications**.
2. Open BranchTrace from **Applications**. Choose **Try example** or drop a local Git project into the window. The app starts in English. Use the globe button to switch to Simplified Chinese. It remembers your choice.

**First launch** — The app is ad hoc signed and has not been notarized by Apple. Compare `shasum -a 256 ~/Downloads/BranchTrace-Install-macOS.dmg` with the [DMG checksum](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/BranchTrace-Install-macOS.dmg.sha256). If macOS blocks the first launch from Applications, dismiss the alert. Only if you trust the download, open **System Settings → Privacy & Security**, choose **Open Anyway** for BranchTrace and confirm. [Apple’s first-launch guide](https://support.apple.com/en-us/102445)

### Install with Homebrew

If you use [Homebrew](https://brew.sh/), add this repository as a tap and install the cask.

```sh
brew tap yangyanlei-jiang/branchtrace https://github.com/yangyanlei-jiang/BranchTrace.git
brew install --cask yangyanlei-jiang/branchtrace/branchtrace
```

To update, run `brew update` and then `brew upgrade --cask yangyanlei-jiang/branchtrace/branchtrace`. The same first-launch guidance applies.

### Build from source

Install Xcode or the Xcode Command Line Tools, then run

```sh
git clone https://github.com/yangyanlei-jiang/BranchTrace.git
cd BranchTrace
./build.sh
open build/BranchTrace.app
```

Packaging requires Python 3.11+ and pip. Run `./package.sh` to fetch [pinned packaging tools](Tools/installer-requirements.txt) into a temporary folder and create the drag-to-Applications installer. It verifies the app inside both archives and writes the DMG, ZIP and `SHA256SUMS` to `build/`. Pushing a tag such as `v0.1.5` matching both [Info.plist](Resources/Info.plist) and the [Windows project](Windows/BranchTrace.csproj) starts the [release workflow](.github/workflows/release.yml). Use **Run workflow** on the Actions page to check packaging without publishing. After publishing, update the version and ZIP checksum in the [Homebrew cask](Casks/branchtrace.rb) using the new release’s `SHA256SUMS`.

## Install on Windows

1. Use Windows 10 or 11 x64 with [Git for Windows](https://git-scm.com/download/win) and the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/). The ZIP includes the .NET runtime.
2. Download [BranchTrace-Windows-x64.zip](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/BranchTrace-Windows-x64.zip). Extract the entire **BranchTrace** folder to a location you can write to. Keep `Web` and `LICENSE` beside `BranchTrace.exe`.
3. Open **BranchTrace.exe**. This build is unsigned. To verify the download, compare `Get-FileHash .\BranchTrace-Windows-x64.zip -Algorithm SHA256` in PowerShell with `SHA256SUMS` from the same release.

To build from source on Windows with the .NET 10 SDK and PowerShell 7, run `./Windows/package.ps1` from the repository root. The portable ZIP is written to `build/`.

## Updates

Starting with 0.1.3, BranchTrace checks the public GitHub Releases API at startup. Select **Check for updates** on the start screen or in Help to check again. You decide whether to download, verify the file size and SHA-256 from GitHub, then install and restart. Restarting clears session watches. The app must be in a writable folder. For Homebrew, use the upgrade command above to keep its recorded version in sync. If you use a version earlier than 0.1.3, install the latest release manually.

## Explore a change

On Windows, use Ctrl in place of ⌘. Press `Ctrl+Shift+O` for a single file.

1. **Open a repository.** Click **Try example**, press `⌘O`, or drop a trusted project folder or file onto the window. BranchTrace finds the Git root and focuses a dropped file if it changed. Click the project name in the toolbar to switch to a recent repository or choose **Add project**. Press Escape to keep the current graph.
2. **Choose either branch.** The left side is the source, and the right side is the base. Click either name to search local and remote-tracking branches. Click **⇄** to swap them. The graph shows the left branch’s changes since the common ancestor. Your checkout stays in place. For example, to review a colleague’s work while on `main`, choose `origin/feature` on the left and `main` on the right.
3. **Set the scope.** When the checked-out branch or `HEAD` is on the left, **Working tree** includes staged, unstaged and untracked edits. Choose another source to review its committed files. Switching back restores your checkbox preference. Double-clicking a line opens your IDE at the local file, which can differ from the selected branch.
4. **Find an entry point.** Endpoints are ranked by lines added and removed across each call graph. A gold crown marks the most changed endpoint. Each reachable node counts once per endpoint, even in cycles. Ties favor more changed methods, then more changed nodes. Filtering preserves the ranking. Select one under **Traces** or press `⌘F` to search for a route, function or file. Drag the canvas to pan and use the zoom controls to change the scale.
5. **Inspect a node.** Click a node to see its diff and source on the right. Green borders mark changes, gray borders mark unchanged steps and dashed lines indicate file references. Switch to **Files** to review all changed files. Press `⌘R` to refresh or `⌘0` to return to the start screen.

| Review goal | Base | Working tree |
| --- | --- | --- |
| Committed changes on a feature branch since it diverged from main | `main` or `origin/main` | Off |
| Latest commit against its first parent | `HEAD~1` | Off |
| Uncommitted changes only | `HEAD` | On |

BranchTrace checks the default branch of `origin` and common main branch names. If you're already on the main branch, or none is recognized, it defaults to `HEAD~1`. With no parent commit it uses `HEAD`. An empty repository starts from an empty tree.

## Jump to the IDE

Double-click a source or diff line to open the corresponding file in the current working tree. Deleted lines point to the nearest remaining location. A deleted file or demo file cannot be opened. Choose **IDE** next to the code tabs to use the system default or select an editor. The choice is remembered. VS Code, Cursor, JetBrains IDEs and Sublime Text support line navigation, as does Xcode on macOS. If the system default cannot jump to lines, select a supported editor.

## Follow a method, variable or constant

- Select a constant in the method inspector or code panel to watch its definition, references and simple value transfers. Each watch has its own color. A dashed constant link distinguishes a reference from a method call. Examples include PHP class constants, Java `static final`, Go `const`, Python module constants and JavaScript or TypeScript `const` bindings.

- In **Files**, select a changed file and use the menus above the graph to switch callers and methods. Amber dashed lines show possible runtime dispatch. They do not determine which version served a real request.
- Click a node to see added and modified methods. Select a method to see its variables and direct callers. Blue outlines identify callers. Use the upper-right expand button to enter full screen and press Escape to exit.
- Select a variable to watch its assignments, parameter passing, aliases and uses. Click its color to customize it or select a step to jump to the matching line. Watches are local to this repository session. A modified variable may have changed uses. Static tracing cannot determine runtime values.

## Language plugins

Open **Plugins** to check the seven bundled analyzers. They read source text locally, so you do not need to install a runtime for each language. Other text files still have a diff view.

| Language | What BranchTrace can follow |
| --- | --- |
| Java (`.java`) | Spring MVC and JAX-RS endpoints, calls through typed fields and parameters, and a single identifiable interface implementation |
| Go (`.go`) | `net/http`, Gin and Echo route registrations, receiver methods, package imports and aliases |
| Python (`.py`) | FastAPI and Flask decorators, Django `path` and `re_path`, async functions, class methods and explicit imports |
| PHP / Laravel | Route groups, controllers, service methods and common pipeline patterns |
| JavaScript | Functions, router calls and local module imports |
| TypeScript | Typed methods, decorators and local module imports |
| Vue | JavaScript and TypeScript in `<script>` and `<script setup>` |

BranchTrace follows simple assignments, parameter passing and return values. It may skip dynamic route paths, runtime dependency injection, ambiguous overloads or complex destructuring.

To add a language, place a plugin in [Web/plugins](Web/plugins), register its file extensions, define how to find symbols and references, and rebuild the app. The [plugin guide](PLUGINS.md) includes a working example and an API reference in Chinese.

## Privacy and analysis limits

- Analysis runs locally without a GitHub account. The update check sends no repository paths or code to GitHub. BranchTrace reads the repository without fetching remote changes, uploading code or modifying the working tree or index. It remembers up to six recent repository paths. Choose **Clear history** on the start screen to remove them.
- Only plugins bundled with the app run. BranchTrace disables Git external diff tools, text conversion and custom clean filters. Repositories using Git LFS or custom filters may show different diffs from the Git CLI.
- The graph uses static analysis. Dynamic calls, dependency injection, duplicate names and complex path aliases can produce missing or incorrect links. Multiple methods may share one Git diff hunk. Look under **Unlinked changes** or **Files** for changes without an identified entry point.
- The scan skips untracked files and unchanged source in common dependency and build directories. It displays up to 3,000 changed files and scans up to 12,000 files including context. Each source file can be up to 4 MiB. There is no aggregate source byte limit. Memory use increases with project size. Patches are limited to 4 MiB per file and 32 MiB per comparison. Check the status bar for skipped paths and reasons.

## License

BranchTrace is available under [MIT + NO CLAUDE (MITNC-1.0)](LICENSE). The license adds exclusions for specific parties and conditions on redistribution. These restrictions place it outside the OSI Open Source Definition. Read the full terms before using or redistributing the source.
