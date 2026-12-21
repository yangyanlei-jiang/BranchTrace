import AppKit
import WebKit

// Only the bundled UI can talk to this bridge. No repository files are
// loaded as documents, scripts or plugins.
final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    private var window: NSWindow!
    private var web: WKWebView!
    private let resource = Bundle.main.resourceURL!.appendingPathComponent("Web")
    private var index: URL { resource.appendingPathComponent("index.html") }
    private var root: URL?
    private var paths = Set<String>()
    private var sourceExtensions = Set<String>()
    private var recent = UserDefaults.standard.stringArray(forKey: "recentRoots") ?? []
    private var loading = false
    private var pending: URL?

    func applicationDidFinishLaunching(_ notification: Notification) {
        setupMenus()
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.userContentController.add(self, name: "branchtrace")
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.allowsMagnification = false
        let frame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let content = NSRect(x: 0, y: 0, width: min(1490, frame.width - 46), height: min(945, frame.height - 78))
        window = NSWindow(contentRect: content, styleMask: [.titled, .resizable, .closable, .miniaturizable],
                          backing: .buffered, defer: false)
        window.title = "BranchTrace"
        window.appearance = NSAppearance(named: .aqua)
        window.contentMinSize = NSSize(width: 940, height: 570)
        window.contentView = web
        window.isReleasedWhenClosed = false
        window.center()
        window.setFrameAutosaveName("BranchTraceWindow")
        window.makeKeyAndOrderFront(nil)
        web.loadFileURL(index, allowingReadAccessTo: resource)
        NSApp.activate(ignoringOtherApps: true)
        if CommandLine.arguments.count == 2, let arg = CommandLine.arguments.last, arg.hasPrefix("/") {
            pending = URL(fileURLWithPath: arg)
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    private func setupMenus() {
        let bar = NSMenu()
        NSApp.mainMenu = bar
        func menu(_ title: String) -> NSMenu {
            let item = bar.addItem(withTitle: title, action: nil, keyEquivalent: "")
            let menu = NSMenu(title: title)
            item.submenu = menu
            return menu
        }
        let app = menu("BranchTrace")
        app.addItem(withTitle: "关于 BranchTrace", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: "隐藏 BranchTrace", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: "退出 BranchTrace", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let file = menu("仓库")
        file.addItem(withTitle: "关联本地仓库…", action: #selector(choose), keyEquivalent: "o").target = self
        file.addItem(withTitle: "刷新分析", action: #selector(refresh), keyEquivalent: "r").target = self
        file.addItem(withTitle: "返回起始页", action: #selector(home), keyEquivalent: "0").target = self
        file.addItem(.separator())
        file.addItem(withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        let edit = menu("编辑")
        for (label, action, key) in [("剪切", "cut:", "x"), ("复制", "copy:", "c"), ("粘贴", "paste:", "v"), ("全选", "selectAll:", "a")] {
            edit.addItem(withTitle: label, action: NSSelectorFromString(action), keyEquivalent: key)
        }
        edit.addItem(withTitle: "搜索入口或文件", action: #selector(search), keyEquivalent: "f").target = self
        let win = menu("窗口")
        NSApp.windowsMenu = win
        win.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        win.addItem(withTitle: "缩放", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        let help = menu("帮助")
        help.addItem(withTitle: "使用说明", action: #selector(guide), keyEquivalent: "?").target = self
    }

    @objc private func refresh() { emit("refresh") }
    @objc private func search() { emit("search") }
    @objc private func guide() { emit("help") }
    @objc private func home() { emit("home") }

    @objc private func choose() {
        guard !loading, !sourceExtensions.isEmpty, window.attachedSheet == nil else { return }
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.allowsMultipleSelection = false
        panel.canCreateDirectories = false
        panel.directoryURL = root
        panel.message = "请选择可信的本地 Git 仓库或其中的文件夹。代码仅在本机分析。"
        panel.prompt = "关联仓库"
        panel.beginSheetModal(for: window) { [weak self] response in
            if response == .OK, let url = panel.url { self?.load(url) }
        }
    }

    private func emit(_ event: String, _ payload: Any = "") {
        web.callAsyncJavaScript("return window.hostEvent(event, payload)",
            arguments: ["event": event, "payload": payload], in: nil, in: .page) { result in
            if case .failure(let error) = result { NSLog("BranchTrace WebKit: %@", error.localizedDescription) }
        }
    }

    private func load(_ directory: URL, base: String? = nil, working: Bool = true) {
        guard !loading, !sourceExtensions.isEmpty else { return }
        loading = true
        emit("loading")
        let extensions = sourceExtensions
        DispatchQueue.global(qos: .userInitiated).async {
            let result = Result {
                try Repository.snapshot(directory: directory, base: base, includeWorking: working, extensions: extensions)
            }
            DispatchQueue.main.async {
                self.loading = false
                switch result {
                case .success(let snapshot):
                    guard let path = snapshot["root"] as? String else { self.emit("error", "无法识别仓库路径。"); return }
                    self.root = URL(fileURLWithPath: path)
                    self.paths = Set((snapshot["files"] as? [[String: Any]] ?? []).compactMap { $0["path"] as? String })
                    self.recent = Array(([path] + self.recent.filter { $0 != path }).prefix(6))
                    UserDefaults.standard.set(self.recent, forKey: "recentRoots")
                    self.emit("recent", self.recent)
                    self.emit("snapshot", snapshot)
                case .failure(let error):
                    self.emit("error", error.localizedDescription)
                }
            }
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.webView === web,
              web.url?.standardizedFileURL.path == index.standardizedFileURL.path,
              let body = message.body as? [String: Any], let action = body["action"] as? String else { return }
        switch action {
        case "ready":
            do {
                let plugins = try FileManager.default.contentsOfDirectory(at: resource.appendingPathComponent("plugins"),
                    includingPropertiesForKeys: nil, options: .skipsHiddenFiles)
                    .filter { $0.pathExtension == "js" }.sorted { $0.lastPathComponent < $1.lastPathComponent }
                let scripts = [resource.appendingPathComponent("analyzer.js")] + plugins
                let code = try scripts.map { try String(contentsOf: $0, encoding: .utf8) }.joined(separator: "\n;\n")
                emit("init", ["recent": recent, "engine": code])
            } catch { emit("error", "无法载入分析插件。请检查应用包是否完整。") }
        case "extensions":
            guard let names = body["names"] as? [String] else { return }
            sourceExtensions = Set(names)
            if let url = pending { pending = nil; load(url) }
        case "choose": choose()
        case "recent":
            if let i = body["index"] as? Int, recent.indices.contains(i) {
                load(URL(fileURLWithPath: recent[i]))
            }
        case "clear":
            recent = []
            UserDefaults.standard.removeObject(forKey: "recentRoots")
            emit("recent", recent)
        case "refresh":
            if let root = root, let working = body["working"] as? Bool {
                load(root, base: body["base"] as? String, working: working)
            }
        case "reveal":
            guard let root = root, let path = body["path"] as? String, paths.contains(path) else { return }
            let file = root.appendingPathComponent(path).resolvingSymlinksInPath()
            if file.path.hasPrefix(root.resolvingSymlinksInPath().path + "/"),
               FileManager.default.fileExists(atPath: file.path) {
                NSWorkspace.shared.activateFileViewerSelecting([file])
            } else { emit("error", "当前工作区没有可定位的文件。") }
        case "copy":
            if let value = body["value"] as? String, value.utf8.count < 8192 {
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(value, forType: .string)
            }
        default: break
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let ok = action.targetFrame?.isMainFrame == true && action.request.url?.isFileURL == true
            && action.request.url?.standardizedFileURL.path == index.standardizedFileURL.path
        decisionHandler(ok ? .allow : .cancel)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        pending = root
        webView.reload()
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.setActivationPolicy(.regular)
app.delegate = delegate
app.run()
