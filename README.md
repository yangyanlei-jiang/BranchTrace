# BranchTrace

**English** · [简体中文](README.zh-CN.md)

**Review Git changes by following calls from an API endpoint.** BranchTrace is a local macOS app that maps the changes on your current branch to the functions and methods they affect.

Suppose an order endpoint stays the same, but a branch changes both coupon discounts and stock reservations. In the built-in example, start at `POST /api/orders`, follow `OrderController.store()` to `OrderService.create()`, then click `discount()` or `reserve()` to inspect each diff. Unchanged methods stay in the graph so you can follow the whole path.

![An order endpoint branching into discount and stock changes, with the selected method’s diff on the right](docs/preview.png)

## Run on macOS

BranchTrace requires macOS 13 or later. Xcode or the Xcode Command Line Tools provide Git and the Swift compiler. To install the command line tools, run `xcode-select --install` first.

```sh
git clone https://github.com/yangyanlei-jiang/BranchTrace.git
cd BranchTrace
./build.sh
open build/BranchTrace.app
```

The build produces a universal app for Apple Silicon and Intel Macs. It uses a local ad hoc signature and has no Apple notarization. The first release supports macOS only. The app interface is in Simplified Chinese.

## Explore a change

1. **Open a repository.** Click **体验示例** to explore the example, or press `⌘O` to select a trusted local Git repository or a folder inside it.
2. **Choose a base.** Click the name to the right of your current branch. Select a local branch or an existing remote-tracking branch. BranchTrace compares from the common ancestor and leaves your current branch checked out.
3. **Set the scope.** With **包含工作区** enabled, the comparison includes the combined result of commits, staged changes, unstaged edits and untracked files. Turn it off to stop at `HEAD`.
4. **Find an entry point.** Select one under **入口** or press `⌘F` to search for a route, function or file. Drag the canvas to pan and use the zoom controls to change the scale.
5. **Inspect a node.** Click a node to see its diff and source on the right. Green borders mark changes, gray borders mark unchanged steps and dashed lines indicate file references. Switch to **文件** to review all changed files. Press `⌘R` to refresh or `⌘0` to return to the start screen.

| Review goal | Base | Include working tree (包含工作区) |
| --- | --- | --- |
| Committed changes on a feature branch since it diverged from main | `main` or `origin/main` | Off |
| Latest commit against its first parent | `HEAD~1` | Off |
| Uncommitted changes only | `HEAD` | On |

BranchTrace checks the default branch of `origin` and common main branch names. If you're already on the main branch, or none is recognized, it defaults to `HEAD~1`. With no parent commit it uses `HEAD`. An empty repository starts from an empty tree.

## Language plugins

The app includes plugins for **PHP / Laravel, JavaScript, TypeScript and Vue**. The Vue plugin reads both `<script>` and `<script setup>`. Open **语言插件** to see which plugins loaded. You can still inspect file diffs for text files without a matching plugin.

To add a language, place a plugin in [Web/plugins](Web/plugins), register its file extensions, define how to find symbols and references, and rebuild the app. The [plugin guide](PLUGINS.md) includes a working example and an API reference in Chinese.

## Privacy and analysis limits

- Analysis runs locally without a GitHub account. BranchTrace reads the repository without fetching remote changes, uploading code or modifying the working tree or index. It remembers up to six recent repository paths. Choose **清空记录** on the start screen to remove them.
- Only plugins bundled with the app run. BranchTrace disables Git external diff tools, text conversion and custom clean filters. Repositories using Git LFS or custom filters may show different diffs from the Git CLI.
- The graph uses static analysis. Dynamic calls, dependency injection, duplicate names and complex path aliases can produce missing or incorrect links. Multiple methods may share one Git diff hunk. Look under **独立改动** or **文件** for changes without an identified entry point.
- The scan skips untracked files and unchanged source in common dependency and build directories. It displays up to 1,200 changed files and scans up to 3,500 files including context. Source is limited to 256 KiB per file and 12 MiB total. Patches are limited to 512 KiB per file and 8 MiB total. Check the status bar for truncation warnings.

## License

BranchTrace is available under [MIT + NO CLAUDE (MITNC-1.0)](LICENSE). The license adds exclusions for specific parties and conditions on redistribution. These restrictions place it outside the OSI Open Source Definition. Read the full terms before using or redistributing the source.
