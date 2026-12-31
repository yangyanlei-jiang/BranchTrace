<h1 align="center">BranchTrace</h1>

<p align="center">
  <strong>See which API calls a Git diff affects.</strong><br>
  Follow a request through the call graph, open the diff at any step, and ask Codex why a line changed.
</p>

<p align="center">
  <a href="https://yangyanlei-jiang.github.io/BranchTrace/?lang=en"><strong>Try the interactive demo →</strong></a> ·
  <a href="https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/BranchTrace-Install-macOS.dmg">Download for macOS</a> ·
  <a href="https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/BranchTrace-Windows-x64.zip">Windows x64</a> ·
  <a href="#install-with-homebrew">Homebrew</a> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>

[![BranchTrace showing changed files by folder, a call graph from POST /api/orders to two services, and sample Codex notes beside the diff.](docs/preview.png)](https://yangyanlei-jiang.github.io/BranchTrace/?lang=en)

## Why does a coupon change affect stock?

The route and controller stayed the same. In [`OrderService.create()`](https://yangyanlei-jiang.github.io/BranchTrace/?lang=en&step=order), checkout now calls two services. Open either change to see what you’d want to test.

| Open the diff | What to check |
| --- | --- |
| [`discount()`](https://yangyanlei-jiang.github.io/BranchTrace/?lang=en&step=discount) | If the coupon is worth more than the cart, does the total stop at zero? |
| [`reserve()`](https://yangyanlei-jiang.github.io/BranchTrace/?lang=en&step=stock) | When two customers order the last item, where does the second transaction wait? |

Toggle **Codex sample notes** to compare the code with and without explanations. The read-only demo uses a bundled repository and prewritten notes. It needs no login and makes no AI requests.

## Review your own branch

- **Find the affected endpoints.** Compare branches locally without switching checkouts. Browse changed files by folder or start with the endpoint that has the most changed lines. [Follow a variable or constant](#follow-a-method-variable-or-constant) across calls.
- **[New in v0.2.9](https://github.com/yangyanlei-jiang/BranchTrace/releases/tag/v0.2.9)** · [Zoom code independently](#jump-to-the-ide) and switch changed files without leaving full screen.
- **Ask about a specific change.** Click **Codex** for the file, or **Why?** for a hunk or selection. Read notes beside the lines they explain and ask follow-up questions.
- **Prepare the commit.** [Stage or discard individual hunks](#git-workspace), review the index, commit, push and manage a GitLab merge request.

The graph and diff work locally. [Optional Codex features](#ask-codex-about-a-change) share context with OpenAI through a ChatGPT subscription or a separately billed API key.

[macOS setup](#install-on-macos) · [Windows setup](#install-on-windows) · [Seven language plugins](#language-plugins) for PHP/Laravel, JavaScript, TypeScript, Vue, Java, Go and Python · [Analysis limits](#privacy-and-analysis-limits)

## Explore a change

Drop a trusted project folder or file onto BranchTrace, or press `⌘O`. BranchTrace finds the Git root and focuses a dropped file if it changed. Click the project name to switch to a recent repository or choose **Add project**. Press Escape to keep the current graph. On Windows, use Ctrl in place of ⌘ and `Ctrl+Shift+O` to open a single file.

By default, BranchTrace reopens the most recent available repository. An explicitly opened file or folder takes priority. If no recent repository is available, the start screen lets you choose one.

Click the gear in the toolbar or press `⌘,` on macOS or `Ctrl+,` on Windows to open **Settings**. **General** controls language, reopening projects and update checks. In **Appearance**, choose **Classic** (default) or **macOS**. Both are available on each platform and share your fonts and diff colors. **Fonts** and **Diff** preview code fonts, line spacing, wrapping, tab width, line numbers, syntax highlighting and colors. Changes apply immediately and stay on this device. **Restore page defaults** resets only the current page. **Tools** opens the IDE picker and plugin list.

### Ask Codex about a change

Open **Settings → Subscription** and choose a connection. Each mode remembers its own model selection.

- **ChatGPT subscription**. Sign in to a recent [Codex CLI](https://developers.openai.com/codex/cli/) with ChatGPT and choose **Connect Codex**. The settings show remaining limits and reset times. Automatic project overviews are on by default for ChatGPT. Turn them off before connecting if you prefer manual control.
- **OpenAI API key**. Choose **Bind API key**, enter your key and click **Verify & bind**. BranchTrace checks the model list and saves the key in macOS Keychain or Windows Credential Manager. API mode uses the [Responses API](https://developers.openai.com/api/docs/guides/text/) with separate billing and works without the CLI. Binding turns off automatic overviews. Disconnect to remove the stored key before reconnecting with ChatGPT.

Automatic overviews send a sample of relative paths, directory and extension counts, symbols and calls to OpenAI for the current project and each project you open later. They exclude source bodies. BranchTrace stores summaries as plain text on this device per account, repository and language. Generate or refresh them manually under **Subscription → Project overview**. Disconnecting clears local summaries and keeps the CLI signed in.

1. Click **Codex** in Code details to explain the file diff or **Why?** for one hunk. Select code first and click **Why?** on its hunk to share only the selection, diff signs, relative path and hunk number.
2. Click **Line by line** to see explanations to the right of the corresponding code. **Back to answer** restores the conversation and your draft. The explanation skips common declarations, comments, blank lines and standalone delimiters. Deleted lines use their original numbers. Even if the summary uses excerpts, this checks the entire scope in batches of up to 32 lines. Choose **Stop after batch** or close the panel to stop subsequent requests. Requests already sent can still incur charges.
3. Press Enter for a follow-up or Shift+Enter for a new line. Follow-ups include the original context and up to four recent turns. Expand **Request data** to inspect them. Drag the title bar to move a reply, double-click to reset or disable dragging in Subscription. Click ⇄ in the graph header to swap the graph and code panels.

Use Codex only with projects you can share. File and hunk explanations may include source, related calls and the project summary. Automatic masking can miss sensitive data. Generations use subscription limits or incur API charges. Conversations stay in memory for the current snapshot.

### Choose what to compare

| Review goal | Left (source) | Right (base) | Working tree |
| --- | --- | --- | --- |
| Check uncommitted edits after an AI coding session | `HEAD` | `HEAD` | On |
| Review a teammate’s branch while staying on `main` | `origin/feature` | `main` | Off |
| Review commits on your current feature branch | Current branch | `origin/main` | Off |
| Inspect the latest commit against its first parent | `HEAD` | `HEAD~1` | Off |

Click either branch name to search local and remote-tracking branches. **⇄** swaps the two sides. The graph shows changes on the left since the branches’ common ancestor. BranchTrace uses local Git data. Run `git fetch` first if you need newer remote commits.

**Working tree** adds staged, unstaged and untracked edits. It is available only when the left side is the checked-out branch or `HEAD`. Returning to that branch restores your checkbox preference.

The file list and graph respect the current working tree’s `.gitignore` files, `.git/info/exclude` and global Git ignore rules, even for tracked paths. The Git workspace still lists all changes that would be staged or committed for review.

### Read the graph

The sidebar opens on **Files**. Folders start expanded and show the number of changed files inside. Click a folder to collapse or expand it. Searching reveals matching paths without changing your original layout. Switch to **Traces** to browse entry points.

1. **Choose an endpoint.** The **Traces** list ranks endpoints by lines added and removed along each call graph. A crown marks the endpoint with the most changed lines. Press `⌘F` to find a route, function or file.
2. **Follow a call.** Green borders mark changes and gray borders mark unchanged steps. Dashed lines can indicate file references. Click a node to see its diff or source. **Node diff** shows the diff hunks associated with that node. **File diff** shows all hunks in the file. Drag the canvas to pan and use the zoom controls to change the scale.
3. **Check the remaining files.** Look under **Unlinked changes** for edits without an identified entry point. Open **Files** for the full list of changed files. Press `⌘R` to refresh or `⌘0` to return to the start screen.

<details>
<summary>How BranchTrace chooses a base and ranks endpoints</summary>

BranchTrace checks the default branch of `origin` and common main branch names. If you're already on the main branch, or none is recognized, it defaults to `HEAD~1`. With no parent commit it uses `HEAD`. An empty repository starts from an empty tree.

Each reachable node counts once per endpoint, even in cycles. Ties favor more changed methods, then more changed nodes. Filtering preserves the ranking.

</details>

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

## Install on macOS

[macOS ZIP](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/BranchTrace-macOS.zip) · [SHA-256 checksums](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/SHA256SUMS) · [All releases](https://github.com/yangyanlei-jiang/BranchTrace/releases)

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

## Install on Windows

1. Use Windows 10 or 11 x64 with [Git for Windows](https://git-scm.com/download/win) and the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/). The ZIP includes the .NET runtime.
2. Download [BranchTrace-Windows-x64.zip](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/BranchTrace-Windows-x64.zip). Extract the entire **BranchTrace** folder to a location you can write to. Keep `Web` and `LICENSE` beside `BranchTrace.exe`.
3. Open **BranchTrace.exe**. This build is unsigned. To verify the download, compare `Get-FileHash .\BranchTrace-Windows-x64.zip -Algorithm SHA256` in PowerShell with [`SHA256SUMS`](https://github.com/yangyanlei-jiang/BranchTrace/releases/latest/download/SHA256SUMS) from the same release.

## Updates

Starting with 0.1.3, BranchTrace checks the public GitHub Releases API at startup by default. Select **Check for updates** on the start screen or in Help to check again. If you choose to update, BranchTrace downloads the ZIP, checks its size and SHA-256 against GitHub’s values, installs it and restarts. Restarting clears session watches. The app must be in a writable folder. For Homebrew, use the upgrade command above to keep its recorded version in sync. If you use a version earlier than 0.1.3, install the latest release manually.
The update window shows both versions, release notes and download size. Select **Download and restart** to begin. You can cancel during download or verification. If an update fails, try again or open the GitHub release. The new window is available once v0.2.4 is installed.


## Jump to the IDE

**Full-screen code** keeps changed files on the left. Search or switch files without leaving full screen, or use the sidebar button to hide and reopen the list. Codex explanations, line notes and follow-ups remain available. Click **Related nodes** at the bottom to collapse or reopen the list. Press Escape to dismiss a menu or reply, then exit full screen.

Zoom source and diffs independently of the graph with the **− / +** buttons. Hold **⌘** on macOS or **Ctrl** on Windows and press **+** or **−**, or hold the same key and scroll over the code. Trackpad pinch also works. Click the percentage to return to the font size in Settings. BranchTrace remembers the zoom level.

Double-click to select a word. Right-click the selection to **Copy** or **Ask AI**. With no selection, these actions use the clicked line. **Open in IDE** opens the current working tree file at that line. When reviewing another branch, the contents and line numbers may differ. Deleted lines point to the nearest remaining location. A deleted file or demo file cannot be opened. Choose **IDE** next to the code tabs to use the system default or select an editor. The choice is remembered. VS Code, Cursor, JetBrains IDEs and Sublime Text support line navigation, as does Xcode on macOS. If the system default cannot jump to lines, select a supported editor.

## Follow a method, variable or constant

- In **Files**, select a changed file and use the menus above the graph to switch callers and methods. Amber dashed lines show possible runtime dispatch. They do not determine which version served a real request.
- Click a node to see added and modified methods. Select a method to see its variables and direct callers. Blue outlines identify callers. Use the upper-right expand button to enter full screen and press Escape to exit.
- Select a variable to watch its assignments, parameter passing, aliases and uses. Click its color to customize it or select a step to jump to the matching line. Watches are local to this repository session. A modified variable may have changed uses. Static tracing cannot determine runtime values.
- Select a constant in the method inspector or code panel to watch its definition, references and simple value transfers. Each watch has its own color. A dashed constant link distinguishes a reference from a method call. Examples include PHP class constants, Java `static final`, Go `const`, Python module constants and JavaScript or TypeScript `const` bindings.

## Git workspace

Choose the checked-out branch or HEAD on the left, turn on **Include working tree**, then click **Git workspace** in the status bar. Enable it only for a trusted repository. Git operations use the installed Git client and may run the repository’s configured filters, credential helpers and hooks. The demo remains read-only.

- Use **Files** to filter the colored cards by change type and location. A file can have committed, staged and unstaged changes together. The list shows the net comparison. Open **Staging** to review the entire index, including changes that cancel each other in the comparison.
- Right-click a file or click **•••** and choose **Copy file path** to copy its full local path without a line number. This also works for committed files. The same menu lets you reveal a file, stage or unstage it, and discard unstaged edits when available. **Stop tracking** stages a deletion and keeps the local copy. **Ignore locally** adds an exact rule for an untracked file to `.git/info/exclude`. The first write requires enabling Git operations.
- The diff gutter shows old and new line numbers. Choose **Stage hunk** or **Discard hunk** in a hunk header to act on that unstaged change. For overlapping staged and unstaged edits, open **Git hunks** to review each layer separately. **Restore last block** is available until the next write or session change, provided the file has not changed again. **Reverse** creates a working-tree edit for a committed hunk on a clean file. Use whole-file actions for new, deleted, binary, mode-only or oversized changes.
- **Commit** includes the entire index. **Push** sends the reviewed local commit to a single remote branch without force. BranchTrace shows the existing upstream. Only select a new upstream if you want to change tracking. Prefer HTTPS or SSH. An HTTP remote requires explicit confirmation for each push because the connection can expose code and credentials. Use existing Git credentials. Fetch and synchronize external changes in Git before retrying a rejected push.
- **GitLab MR** connects to an HTTPS GitLab origin using a session-only personal access token with API permission. Verify the host and namespace/project before entering the token. Find or create an MR in the same project, assign a reviewer, comment, review CI and approvals, retry failed pipelines and confirm a merge at the reviewed SHA. The server enforces project permissions. Disconnect when finished.
- Choose **Layout** to rearrange the three panes and move the Git controls. Drag a divider to resize.

## Privacy and analysis limits

- Analysis runs locally without a GitHub account. The update check sends no repository paths or code to GitHub. Read-only analysis does not fetch, upload or change files. The optional workspace can change files, update the Git index and branches, push commits and send requests to your GitLab server. It remembers up to six recent repository paths. Choose **Clear history** on the start screen to remove them.
- Only plugins bundled with the app run. During read-only analysis BranchTrace disables Git external diff tools, text conversion and custom clean filters. Repositories using Git LFS or custom filters may show different diffs from the Git CLI.
- The graph uses static analysis. Dynamic calls, dependency injection, duplicate names and complex path aliases can produce missing or incorrect links. Multiple methods may share one Git diff hunk. Look under **Unlinked changes** or **Files** for changes without an identified entry point.
- The scan skips untracked files and unchanged source in common dependency and build directories. It displays up to 3,000 changed files and scans up to 12,000 files including context. Each source file can be up to 4 MiB. There is no aggregate source byte limit. Memory use increases with project size. Patches are limited to 4 MiB per file and 32 MiB per comparison. Check the status bar for skipped paths and reasons.

## Report a tracing issue

Did BranchTrace miss a call or link to the wrong method? [Open an issue](https://github.com/yangyanlei-jiang/BranchTrace/issues/new) with your app version, operating system, language, framework and the expected and actual call paths. Use a small, sanitized example and omit private code, repository paths and credentials.

## Build from source

### macOS

Install Go 1.23+ and Xcode or the Xcode Command Line Tools, then run

```sh
git clone https://github.com/yangyanlei-jiang/BranchTrace.git
cd BranchTrace
./build.sh
open build/BranchTrace.app
```

### Windows

To build from source on Windows with Go 1.23+, the .NET 10 SDK and PowerShell 7, run `./Windows/package.ps1` from the repository root. The portable ZIP is written to `build/`.

### Packaging and releases

Packaging for macOS requires Python 3.11+ and pip. Run `./package.sh` to fetch [pinned packaging tools](Tools/installer-requirements.txt) into a temporary folder and create the drag-to-Applications installer. It verifies the app inside both archives and writes the DMG, ZIP and `SHA256SUMS` to `build/`.

Pushing a tag such as `v0.2.4` matching both [Info.plist](Resources/Info.plist) and the [Windows project](Windows/BranchTrace.csproj) starts the [release workflow](.github/workflows/release.yml). Use **Run workflow** on the Actions page to check packaging without publishing. After publishing, update the version and ZIP checksum in the [Homebrew cask](Casks/branchtrace.rb) using the new release’s `SHA256SUMS`.

## License

BranchTrace is available under [MIT + NO CLAUDE (MITNC-1.0)](LICENSE). The license adds exclusions for specific parties and conditions on redistribution. These restrictions place it outside the OSI Open Source Definition. Read the full terms before using or redistributing the source.
