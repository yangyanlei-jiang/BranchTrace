import AppKit
import WebKit

// Only the bundled UI can talk to this bridge. No repository files are
// loaded as documents, scripts or plugins.
final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    private var window: NSWindow!
    private var web: ProjectWebView!
    private let resource = Bundle.main.resourceURL!.appendingPathComponent("Web")
    private var index: URL { resource.appendingPathComponent("index.html") }
    private var root: URL?
    private var paths = Set<String>()
    private var sourceExtensions = Set<String>()
    private var recent = UserDefaults.standard.stringArray(forKey: "recentRoots") ?? []
    private var language = UserDefaults.standard.string(forKey: "language") == "zh" ? "zh" : "en"
    private var preferences = UserDefaults.standard.dictionary(forKey: "preferences") as? [String: String] ?? [:]
    private var workerBusy = true
    private var reading: URL?
    private var pending: URL?
    private var generation = 0
    private var checkingUpdate = false
    private var availableUpdate: UpdateClient.Release?
    private var installation: Task<Void, Never>?
    private var canCancelUpdate = false
    private var gitBusy = false
    private var codexBusy = false
    private var gitEnabled = false
    private var trustedRoot: URL?
    private var canLoad: Bool { installation == nil && !gitBusy && !workerBusy && reading == nil && !sourceExtensions.isEmpty }

    private var canvasOwnsFullScreen = false
    private var enteringFullScreen = false
    private var leaveAfterEntering = false

    private func text(_ english: String, _ chinese: String) -> String {
        language == "zh" ? chinese : english
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.userContentController.add(self, name: "branchtrace")
        web = ProjectWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.allowsMagnification = false
        web.onProjectDrop = { [weak self] url in self?.openProject(url) }
        setupMenus()
        let frame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let content = NSRect(x: 0, y: 0, width: min(1490, frame.width - 46), height: min(945, frame.height - 78))
        window = NSWindow(contentRect: content, styleMask: [.titled, .resizable, .closable, .miniaturizable],
                          backing: .buffered, defer: false)
        window.title = "BranchTrace"
        window.delegate = self
        window.collectionBehavior.insert(.fullScreenPrimary)
        window.appearance = NSAppearance(named: .aqua)
        window.contentMinSize = NSSize(width: 940, height: 570)
        window.contentView = web
        window.isReleasedWhenClosed = false
        window.center()
        window.setFrameAutosaveName("BranchTraceWindow")
        window.makeKeyAndOrderFront(nil)
        web.enableProjectDrops()
        web.loadFileURL(index, allowingReadAccessTo: resource)
        NSApp.activate(ignoringOtherApps: true)
        if pending == nil, CommandLine.arguments.count == 2, let arg = CommandLine.arguments.last, arg.hasPrefix("/") {
            openProject(URL(fileURLWithPath: arg))
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func application(_ application: NSApplication, open urls: [URL]) {
        guard urls.count == 1, let url = urls.first, isLocalProjectURL(url) else {
            NSSound.beep()
            return
        }
        window?.makeKeyAndOrderFront(nil)
        openProject(url)
    }

    // Finder may ask us to open a file before WebKit or the language worker
    // is ready. Keep the latest explicit request while a comparison runs.
    private func openProject(_ url: URL) {
        pending = url
        loadPending()
    }

    private func loadPending() {
        guard canLoad, let url = pending else { return }
        pending = nil
        load(url)
    }

    private func setupMenus() {
        web.dropTitle = text("Drop to open the Git repository", "松开以关联所在的 Git 仓库")
        let bar = NSMenu()
        NSApp.mainMenu = bar
        func menu(_ title: String) -> NSMenu {
            let item = bar.addItem(withTitle: title, action: nil, keyEquivalent: "")
            let menu = NSMenu(title: title)
            item.submenu = menu
            return menu
        }
        let app = menu("BranchTrace")
        app.addItem(withTitle: text("About BranchTrace", "关于 BranchTrace"), action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(withTitle: text("Settings…", "设置…"), action: #selector(showSettings), keyEquivalent: ",").target = self
        app.addItem(withTitle: text("Check for Updates…", "检查更新…"), action: #selector(checkNow), keyEquivalent: "").target = self
        app.addItem(.separator())
        app.addItem(withTitle: text("Hide BranchTrace", "隐藏 BranchTrace"), action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: text("Quit BranchTrace", "退出 BranchTrace"), action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let file = menu(text("Repository", "仓库"))
        file.addItem(withTitle: text("Open Local Repository…", "关联本地仓库…"), action: #selector(choose), keyEquivalent: "o").target = self
        file.addItem(withTitle: text("Refresh Analysis", "刷新分析"), action: #selector(refresh), keyEquivalent: "r").target = self
        file.addItem(withTitle: text("Back to Start", "返回起始页"), action: #selector(home), keyEquivalent: "0").target = self
        file.addItem(.separator())
        file.addItem(withTitle: text("Close Window", "关闭窗口"), action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        let edit = menu(text("Edit", "编辑"))
        for (label, action, key) in [(text("Cut", "剪切"), "cut:", "x"), (text("Copy", "复制"), "copy:", "c"),
                                    (text("Paste", "粘贴"), "paste:", "v"), (text("Select All", "全选"), "selectAll:", "a")] {
            edit.addItem(withTitle: label, action: NSSelectorFromString(action), keyEquivalent: key)
        }
        edit.addItem(withTitle: text("Find Entry or File", "搜索入口或文件"), action: #selector(search), keyEquivalent: "f").target = self
        let win = menu(text("Window", "窗口"))
        NSApp.windowsMenu = win
        win.addItem(withTitle: text("Minimize", "最小化"), action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        win.addItem(withTitle: text("Zoom", "缩放"), action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        let fullScreen = win.addItem(withTitle: text("Toggle Full Screen", "切换全屏"),
                                     action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        fullScreen.keyEquivalentModifierMask = [.control, .command]
        let help = menu(text("Help", "帮助"))
        help.addItem(withTitle: text("User Guide", "使用说明"), action: #selector(guide), keyEquivalent: "?").target = self
    }

    @objc private func checkNow() { emit("updates") }

    @MainActor private func checkForUpdates() {
        guard !checkingUpdate, installation == nil else { return }
        checkingUpdate = true
        availableUpdate = nil
        Task { @MainActor in
            defer { checkingUpdate = false }
            do {
                let release = try await UpdateClient.latest()
                let local = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
                let newer = UpdateClient.isNewer(release.version, than: local)
                if newer { availableUpdate = release }
                emit("update", ["phase": newer ? "available" : "current", "version": release.version,
                                "size": release.size, "notes": release.notes, "date": release.published])
            } catch {
                emit("update", ["phase": "failed", "reason": "check"])
            }
        }
    }

    @MainActor private func installUpdate(_ version: String?) {
        guard installation == nil else { return }
        guard let release = availableUpdate, release.version == version, canLoad, window.attachedSheet == nil else {
            emit("update", ["phase": "failed", "reason": "busy"])
            return
        }
        canCancelUpdate = true
        installation = Task { @MainActor in
            defer {
                canCancelUpdate = false
                installation = nil
                loadPending()
            }
            do {
                try await UpdateInstaller.install(release, progress: { [weak self] bytes in
                    Task { @MainActor in
                        guard let self, self.canCancelUpdate else { return }
                        self.emit("update", ["phase": bytes == release.size ? "verifying" : "downloading",
                                             "received": bytes])
                    }
                }, installing: {
                    self.canCancelUpdate = false
                    self.emit("update", ["phase": "installing"])
                })
            } catch {
                if Task.isCancelled { emit("update", ["phase": "cancelled"]); return }
                let reason: String
                switch error {
                case UpdateInstaller.Failure.unsafeLocation: reason = "location"
                case UpdateInstaller.Failure.invalidArchive: reason = "verify"
                case is URLError:
                    reason = (error as? URLError)?.code == .cannotDecodeContentData ? "verify" : "network"
                case is CocoaError: reason = "location"
                default: reason = "install"
                }
                emit("update", ["phase": "failed", "reason": reason])
            }
        }
    }

    @objc private func refresh() { emit("refresh") }
    @objc private func search() { emit("search") }
    @objc private func showSettings() { emit("settings") }
    @objc private func guide() { emit("help") }
    @objc private func home() { emit("home") }

    @objc private func choose() {
        guard canLoad, window.attachedSheet == nil else { return }
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = true
        panel.allowsMultipleSelection = false
        panel.canCreateDirectories = false
        panel.directoryURL = root
        panel.message = text("Choose a trusted Git repository or any file or folder inside it. Git analysis runs locally. Optional Codex requests go to OpenAI.",
                             "请选择可信的本地 Git 仓库或其中的文件、文件夹。Git 分析在本机完成，可选的 Codex 请求会发送至 OpenAI。")
        panel.prompt = text("Open Repository", "关联仓库")
        panel.beginSheetModal(for: window) { [weak self] response in
            if response == .OK, let url = panel.url { self?.openProject(url) }
        }
    }

    private func emit(_ event: String, _ payload: Any = "") {
        web.callAsyncJavaScript("return window.hostEvent(event, payload)",
            arguments: ["event": event, "payload": payload], in: nil, in: .page) { result in
            if case .failure(let error) = result { NSLog("BranchTrace WebKit: %@", error.localizedDescription) }
        }
    }

    private func loadFailed(_ message: String) {
        emit("error", message)
        reading = nil
        workerBusy = false
        loadPending()
    }

    // WebKit copies every argument across a process boundary. Await each
    // delivery before sending another batch, and release its source text.
    private func transferSnapshot(_ snapshot: [String: Any], generation token: Int) {
        var header = snapshot
        guard let path = header["root"] as? String,
              var files = header.updateValue([[String: Any]](), forKey: "files") as? [[String: Any]] else {
            loadFailed(text("Could not read the repository snapshot.", "无法读取仓库快照。"))
            return
        }
        let byteLimit = 7 * 1024 * 1024
        let fileLimit = 400
        func size(_ file: [String: Any]) -> Int {
            file.values.reduce(192) { $0 + (($1 as? String)?.utf8.count ?? 0) }
        }
        Task { @MainActor in
            @MainActor func send(_ event: String, _ payload: Any = "") async throws {
                guard generation == token else { throw CancellationError() }
                _ = try await web.callAsyncJavaScript("return window.hostEvent(event, payload)",
                    arguments: ["event": event, "payload": payload], in: nil, contentWorld: .page)
            }
            guard generation == token else { return }
            let nextPaths = Set(files.compactMap { $0["path"] as? String })
            do {
                if files.count <= fileLimit && files.reduce(0, { $0 + size($1) }) <= byteLimit {
                    header["files"] = files
                    try await send("snapshot", header)
                } else {
                    try await send("snapshotStart", header)
                    var cursor = 0
                    while cursor < files.count {
                        var batch = [[String: Any]]()
                        var bytes = 0
                        while cursor < files.count && batch.count < fileLimit {
                            let count = size(files[cursor])
                            if !batch.isEmpty && bytes + count > byteLimit { break }
                            batch.append(files[cursor])
                            bytes += count
                            files[cursor] = [:]
                            cursor += 1
                        }
                        try await send("snapshotChunk", batch)
                    }
                    try await send("snapshotEnd")
                }
            } catch {
                guard generation == token else { return }
                loadFailed(text("Could not send the repository to the analysis view. Please try again.",
                                "向分析页面传输仓库数据失败，请重试。"))
                return
            }
            guard generation == token else { return }
            // A failed or interrupted transfer must not replace the active repo.
            root = URL(fileURLWithPath: path)
            if root != trustedRoot { trustedRoot = nil }
            gitEnabled = header["includeWorking"] as? Bool == true
            paths = nextPaths
            recent = Array(([path] + recent.filter { $0 != path }).prefix(6))
            UserDefaults.standard.set(recent, forKey: "recentRoots")
            emit("recent", recent)
            reading = nil
            loadPending()
        }
    }

    private func load(_ item: URL, source: String? = nil, base: String? = nil, working: Bool = true) {
        guard canLoad else { return }
        reading = item
        workerBusy = true
        emit("loading")
        let extensions = sourceExtensions
        let currentGeneration = generation
        let invalidPath = text("This file or folder is unavailable. Check the path and access permissions.",
                               "所选文件或文件夹不可用，请检查路径和访问权限。")
        DispatchQueue.global(qos: .userInitiated).async {
            let result = Result {
                var isDirectory: ObjCBool = false
                guard isLocalProjectURL(item),
                      FileManager.default.fileExists(atPath: item.path, isDirectory: &isDirectory) else {
                    throw NSError(domain: "BranchTrace", code: 1, userInfo: [NSLocalizedDescriptionKey: invalidPath])
                }
                let folder = isDirectory.boolValue ? item : item.deletingLastPathComponent()
                let directory = folder.resolvingSymlinksInPath()
                var snapshot = try Repository.snapshot(directory: directory, base: base,
                                                       includeWorking: working, source: source, extensions: extensions)
                if !isDirectory.boolValue, let rootPath = snapshot["root"] as? String {
                    let prefix = URL(fileURLWithPath: rootPath).pathComponents
                    let components = directory.appendingPathComponent(item.lastPathComponent).pathComponents
                    if components.starts(with: prefix), components.count > prefix.count {
                        snapshot["focusPath"] = components.dropFirst(prefix.count).joined(separator: "/")
                    }
                }
                return snapshot
            }
            DispatchQueue.main.async {
                guard self.generation == currentGeneration else { return }
                switch result {
                case .success(let snapshot):
                    self.transferSnapshot(snapshot, generation: currentGeneration)
                case .failure(let error):
                    self.loadFailed(error.localizedDescription)
                }
            }
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.webView === web,
              web.url?.standardizedFileURL.path == index.standardizedFileURL.path,
              let body = message.body as? [String: Any], let action = body["action"] as? String else { return }
        switch action {
        case "codex":
            guard let id = body["id"] as? Int, let op = body["op"] as? String,
                  let params = body["params"] as? [String: Any] else { return }
            let project = ["overview", "explain", "clear"].contains(op)
            guard !codexBusy, installation == nil,
                  !project || (root != nil && params["root"] as? String == root?.path && reading == nil),
                  let data = try? JSONSerialization.data(withJSONObject: body), data.count < 512 * 1024 else {
                emit("codex", ["id": id, "error": "busy"])
                return
            }
            codexBusy = true
            DispatchQueue.global(qos: .utility).async {
                let response = Workbench.run(data, in: FileManager.default.temporaryDirectory, codex: true)
                DispatchQueue.main.async {
                    self.codexBusy = false
                    self.emit("codex", response.merging(["id": id]) { _, id in id })
                }
            }
        case "workbench":
            guard let id = body["id"] as? Int else { return }
            guard let dir = root, body["root"] as? String == dir.path, installation == nil, !gitBusy, reading == nil, gitEnabled,
                  let op = body["op"] as? String else {
                emit("workbench", ["id": id, "error": "Refresh the current working tree."])
                return
            }
            if op == "enable" {
                let alert = NSAlert()
                alert.messageText = text("Enable Git operations?", "启用 Git 操作？")
                alert.informativeText = dir.path + "\n\n" + text("Only enable this for trusted repositories. Git may run configured filters, helpers and hooks. Changes require your actions.", "仅对可信仓库启用。Git 可能执行已配置的过滤器、凭据助手和钩子。写操作由你主动触发。")
                alert.addButton(withTitle: text("Enable", "启用"))
                alert.addButton(withTitle: text("Cancel", "取消"))
                gitBusy = true
                let enabled = alert.runModal() == .alertFirstButtonReturn
                gitBusy = false
                if enabled { trustedRoot = dir }
                emit("workbench", ["id": id, "data": ["enabled": enabled]])
                loadPending()
                return
            }
            guard trustedRoot == dir, let data = try? JSONSerialization.data(withJSONObject: body) else {
                emit("workbench", ["id": id, "error": "Enable Git for this project first."])
                return
            }
            gitBusy = true
            DispatchQueue.global(qos: .userInitiated).async {
                let response = Workbench.run(data, in: dir)
                DispatchQueue.main.async {
                    self.gitBusy = false
                    self.emit("workbench", response.merging(["id": id]) { _, id in id })
                    self.loadPending()
                }
            }
        case "ready":
            do {
                let plugins = try FileManager.default.contentsOfDirectory(at: resource.appendingPathComponent("plugins"),
                    includingPropertiesForKeys: nil, options: .skipsHiddenFiles)
                    .filter { $0.pathExtension == "js" }.sorted { $0.lastPathComponent < $1.lastPathComponent }
                let scripts = ["analyzer.js", "changes.js", "constant-declarations.js", "constant-imports.js", "constants.js"]
                    .map { resource.appendingPathComponent($0) } + plugins
                let code = try scripts.map { try String(contentsOf: $0, encoding: .utf8) }.joined(separator: "\n;\n")
                let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
                // An explicit Finder/CLI open takes priority. A linked worktree has a .git file.
                if preferences["reopen"] != "off", pending == nil, root == nil, let path = recent.first(where: {
                    $0.hasPrefix("/") && FileManager.default.fileExists(atPath: ($0 as NSString).appendingPathComponent(".git"))
                }) {
                    pending = URL(fileURLWithPath: path, isDirectory: true)
                }
                emit("init", ["recent": recent, "engine": code, "language": language, "version": version,
                              "preferences": preferences, "opening": pending != nil])
            } catch {
                emit("error", text("Could not load language plugins. Check the app bundle.",
                                   "无法载入分析插件。请检查应用包是否完整。"))
            }
        case "extensions":
            guard let names = body["names"] as? [String] else { return }
            sourceExtensions = Set(names)
            loadPending()
        case "busy":
            guard let value = body["value"] as? Bool else { return }
            workerBusy = value
            loadPending()
        case "preferences":
            guard let values = body["value"] as? [String: String], values.count <= 32,
                  values.allSatisfy({ $0.key.count <= 32 && $0.value.count <= 80 }) else { return }
            preferences = values
            UserDefaults.standard.set(values, forKey: "preferences")
        case "language":
            guard let value = body["value"] as? String, ["en", "zh"].contains(value), value != language else { return }
            language = value
            UserDefaults.standard.set(value, forKey: "language")
            setupMenus()
        case "fullscreen":
            if let value = body["value"] as? Bool { setCanvasFullScreen(value) }
        case "choose": choose()
        case "updates": checkForUpdates()
        case "installUpdate": installUpdate(body["version"] as? String)
        case "cancelUpdate": if canCancelUpdate { installation?.cancel() }
        case "releasePage":
            NSWorkspace.shared.open(URL(string: "https://github.com/yangyanlei-jiang/BranchTrace/releases/latest")!)
        case "editorSettings": Editor.configure(window: window, chinese: language == "zh")
        case "openEditor":
            guard let root, let path = body["path"] as? String, paths.contains(path),
                  let line = body["line"] as? Int, (1...4_194_305).contains(line) else { return }
            let file = root.appendingPathComponent(path).standardizedFileURL
            guard file.path.hasPrefix(root.path + "/"), file.path == file.resolvingSymlinksInPath().path,
                  let values = try? file.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey]),
                  values.isRegularFile == true, let size = values.fileSize, size <= 4 * 1_048_576,
                  let bytes = try? Data(contentsOf: file, options: .mappedIfSafe), !bytes.contains(0)
            else {
                emit("error", text("The file is unavailable in this working tree.", "当前工作区没有可定位的文件。"))
                return
            }
            let last = bytes.reduce(1) { $1 == 10 ? $0 + 1 : $0 } - (bytes.last == 10 ? 1 : 0)
            Editor.open(file: file, line: min(line, max(1, last)), window: window, chinese: language == "zh")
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
                load(root, source: body["source"] as? String, base: body["base"] as? String, working: working)
            }
        case "reveal":
            guard let root = root, let path = body["path"] as? String, paths.contains(path) else { return }
            let file = root.appendingPathComponent(path).resolvingSymlinksInPath()
            if file.path.hasPrefix(root.resolvingSymlinksInPath().path + "/"),
               FileManager.default.fileExists(atPath: file.path) {
                NSWorkspace.shared.activateFileViewerSelecting([file])
            } else {
                emit("error", text("The file is unavailable in this working tree.", "当前工作区没有可定位的文件。"))
            }
        case "copy":
            let isCode = body["code"] as? Bool == true
            let result = isCode ? "copyCodeResult" : "copyResult"
            guard let value = body["value"] as? String, !value.isEmpty,
                  value.utf8.count <= (isCode ? 8 * 1_048_576 : 8191) else {
                emit(result, false)
                return
            }
            let clipboard = NSPasteboard.general
            clipboard.clearContents()
            emit(result, clipboard.setString(value, forType: .string))
        default: break
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let ok = action.targetFrame?.isMainFrame == true && action.request.url?.isFileURL == true
            && action.request.url?.standardizedFileURL.path == index.standardizedFileURL.path
        decisionHandler(ok ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        self.web.enableProjectDrops()
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        generation += 1
        pending = pending ?? reading ?? root
        reading = nil
        workerBusy = true
        sourceExtensions.removeAll()
        setCanvasFullScreen(false)
        webView.reload()
    }

    // A canvas opened inside an already full-screen window never owns that
    // window state. AppKit transitions are asynchronous, including Escape.
    private func setCanvasFullScreen(_ enabled: Bool) {
        if enabled {
            leaveAfterEntering = false
            guard !window.styleMask.contains(.fullScreen), !enteringFullScreen else { return }
            canvasOwnsFullScreen = true
            enteringFullScreen = true
            window.toggleFullScreen(nil)
        } else if canvasOwnsFullScreen {
            if enteringFullScreen { leaveAfterEntering = true; return }
            canvasOwnsFullScreen = false
            if window.styleMask.contains(.fullScreen) { window.toggleFullScreen(nil) }
        }
    }

    func windowWillEnterFullScreen(_ notification: Notification) { enteringFullScreen = true }

    func windowDidEnterFullScreen(_ notification: Notification) {
        enteringFullScreen = false
        if leaveAfterEntering {
            leaveAfterEntering = false
            setCanvasFullScreen(false)
        }
    }

    func windowDidFailToEnterFullScreen(_ window: NSWindow) {
        enteringFullScreen = false
        leaveAfterEntering = false
        canvasOwnsFullScreen = false
    }

    func windowWillExitFullScreen(_ notification: Notification) { canvasOwnsFullScreen = false }

    func windowDidExitFullScreen(_ notification: Notification) {
        emit("fullscreenExit")
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.setActivationPolicy(.regular)
app.delegate = delegate
app.run()
