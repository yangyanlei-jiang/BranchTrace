import AppKit
import UniformTypeIdentifiers

@MainActor
enum Editor {
    private static let preference = "BranchTrace.editor"
    private static let workspace = NSWorkspace.shared
    private static let jetBrains = [
        "com.jetbrains.PhpStorm", "com.jetbrains.WebStorm", "com.jetbrains.intellij", "com.jetbrains.intellij.ce",
        "com.jetbrains.pycharm", "com.jetbrains.pycharm.ce", "com.jetbrains.goland", "com.jetbrains.CLion",
        "com.jetbrains.RubyMine", "com.jetbrains.rider", "com.jetbrains.AppCode", "com.google.android.studio"
    ]
    private static let known = [
        "com.microsoft.VSCode", "com.microsoft.VSCodeInsiders", "com.todesktop.230313mzl4w4u92", "com.cursor.Cursor",
        "com.apple.dt.Xcode", "com.sublimetext.4", "com.sublimetext.3"
    ] + jetBrains
    private static var saved: URL? {
        UserDefaults.standard.string(forKey: preference).map { URL(fileURLWithPath: $0) }
    }

    static func configure(window: NSWindow, chinese: Bool) {
        guard window.attachedSheet == nil else { return }
        let alert = NSAlert(), picker = NSPopUpButton(frame: NSRect(x: 0, y: 0, width: 320, height: 28))
        alert.messageText = chinese ? "代码编辑器" : "Code editor"
        alert.informativeText = chinese
            ? "右键选择「在 IDE 中打开」时使用此编辑器。系统默认会按文件类型选择应用。列表显示已安装的常用编辑器。"
            : "Right-click a line and choose Open in IDE to use this editor. System default follows the file type. The list shows detected editors."
        picker.addItem(withTitle: chinese ? "系统默认" : "System default")
        var apps: [URL] = []
        func append(_ app: URL) {
            guard !apps.contains(where: { $0.path == app.path }) else { return }
            apps.append(app)
            picker.menu?.addItem(withTitle: app.deletingPathExtension().lastPathComponent, action: nil, keyEquivalent: "")
            picker.lastItem?.toolTip = app.path
        }
        for id in known {
            if let app = workspace.urlForApplication(withBundleIdentifier: id) { append(app) }
        }
        if let selected = saved {
            append(selected)
            if let index = apps.firstIndex(where: { $0.path == selected.path }) { picker.selectItem(at: index + 1) }
        }
        alert.accessoryView = picker
        alert.addButton(withTitle: chinese ? "保存" : "Save")
        alert.addButton(withTitle: chinese ? "取消" : "Cancel")
        alert.addButton(withTitle: chinese ? "选择其他应用…" : "Choose another app…")
        alert.beginSheetModal(for: window) { result in
            if result == .alertFirstButtonReturn {
                let index = picker.indexOfSelectedItem
                UserDefaults.standard.set(index > 0 ? apps[index - 1].path : nil, forKey: preference)
            } else if result == .alertThirdButtonReturn {
                let panel = NSOpenPanel()
                panel.allowedContentTypes = [.applicationBundle]
                panel.directoryURL = URL(fileURLWithPath: "/Applications", isDirectory: true)
                panel.message = chinese ? "请选择可信的代码编辑器。" : "Choose a trusted code editor."
                panel.prompt = chinese ? "使用此应用" : "Use this app"
                panel.beginSheetModal(for: window) { response in
                    guard response == .OK, let app = panel.url, app.pathExtension == "app",
                          let id = Bundle(url: app)?.bundleIdentifier, id != Bundle.main.bundleIdentifier else { return }
                    UserDefaults.standard.set(app.path, forKey: preference)
                }
            }
        }
    }

    private enum Request {
        case document(URL)
        case arguments([String])
        case tool(URL, [String])
        case fileOnly
    }

    private static func request(id: String, app: URL, file: URL, line: Int) -> Request {
        let key = id.lowercased()
        if jetBrains.contains(where: { $0.lowercased() == key }) {
            return .arguments(["--line", String(line), file.path])
        }
        switch key {
        case "com.apple.dt.xcode":
            return .tool(URL(fileURLWithPath: "/usr/bin/xed"), ["-l", String(line), file.path])
        case "com.sublimetext.4", "com.sublimetext.3":
            return .tool(app.appendingPathComponent("Contents/SharedSupport/bin/subl"), ["\(file.path):\(line):1"])
        case "com.microsoft.vscode", "com.microsoft.vscodeinsiders", "com.todesktop.230313mzl4w4u92", "com.cursor.cursor":
            var url = URLComponents()
            url.scheme = key == "com.microsoft.vscode" ? "vscode" : key == "com.microsoft.vscodeinsiders" ? "vscode-insiders" : "cursor"
            url.host = "file"
            url.path = "\(file.path):\(line):1"
            if let link = url.url { return .document(link) }
            return .fileOnly
        default: return .fileOnly
        }
    }

    static func open(file: URL, line: Int, window: NSWindow, chinese: Bool) {
        guard window.attachedSheet == nil, file.isFileURL, line > 0 else { return }
        guard let app = saved ?? workspace.urlForApplication(toOpen: file), app.pathExtension == "app",
              let id = Bundle(url: app)?.bundleIdentifier, id != Bundle.main.bundleIdentifier,
              !["com.apple.Terminal", "com.googlecode.iterm2", "com.apple.ScriptEditor2"].contains(id) else {
            failure(window, chinese)
            return
        }
        let action = request(id: id, app: app, file: file, line: line)
        Task {
            let options = NSWorkspace.OpenConfiguration()
            do {
                switch action {
                case .document(let link):
                    _ = try await workspace.open([link], withApplicationAt: app, configuration: options)
                case .arguments(let args):
                    // JetBrains' launcher forwards the location to any existing IDE instance.
                    options.createsNewApplicationInstance = true
                    options.arguments = args
                    _ = try await workspace.openApplication(at: app, configuration: options)
                case .tool(let tool, let args):
                    let process = Process()
                    process.executableURL = tool
                    process.arguments = args
                    if tool.path == "/usr/bin/xed" {
                        process.environment = ["DEVELOPER_DIR": app.appendingPathComponent("Contents/Developer").path,
                                               "PATH": "/usr/bin:/bin", "HOME": NSHomeDirectory()]
                    }
                    process.terminationHandler = { result in
                        if result.terminationStatus != 0 {
                            Task { @MainActor in failure(window, chinese) }
                        }
                    }
                    try process.run()
                case .fileOnly:
                    let alert = NSAlert(), name = app.deletingPathExtension().lastPathComponent
                    alert.messageText = chinese ? "用 \(name) 打开文件？" : "Open this file in \(name)?"
                    alert.informativeText = chinese
                        ? "BranchTrace 无法在此应用中跳转到第 \(line) 行。可以只打开文件，或选择其他编辑器。"
                        : "BranchTrace can open the file but cannot jump to line \(line) in this app. You can choose another editor."
                    alert.addButton(withTitle: chinese ? "仅打开文件" : "Open file only")
                    alert.addButton(withTitle: chinese ? "取消" : "Cancel")
                    alert.addButton(withTitle: chinese ? "选择编辑器…" : "Choose editor…")
                    switch await alert.beginSheetModal(for: window) {
                    case .alertFirstButtonReturn: _ = try await workspace.open([file], withApplicationAt: app, configuration: options)
                    case .alertThirdButtonReturn: configure(window: window, chinese: chinese)
                    default: break
                    }
                }
            } catch { failure(window, chinese) }
        }
    }

    private static func failure(_ window: NSWindow, _ chinese: Bool) {
        guard window.attachedSheet == nil else { return }
        let alert = NSAlert()
        alert.messageText = chinese ? "无法使用当前编辑器打开文件" : "Could not open this file in the selected editor"
        alert.addButton(withTitle: chinese ? "选择编辑器…" : "Choose editor…")
        alert.addButton(withTitle: chinese ? "取消" : "Cancel")
        alert.beginSheetModal(for: window) { result in
            if result == .alertFirstButtonReturn { configure(window: window, chinese: chinese) }
        }
    }
}
