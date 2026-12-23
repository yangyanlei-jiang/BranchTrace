import Foundation
import Darwin

/// Builds one read-only comparison. Run on a background queue.
struct Repository {
    private enum Failure: LocalizedError {
        case problem(String)
        case overflow

        var errorDescription: String? {
            switch self {
            case .problem(let detail): return detail
            case .overflow: return "仓库数据超过读取上限，请选择范围更小的比较基准。"
            }
        }
    }

    private static let mib = 1_048_576
    private static let fileLimit = 4 * mib
    private static let blobBatchSize = 16 * mib
    private static let singlePatchLimit = 4 * mib
    private static let patchLimit = 32 * mib
    private static let changeLimit = 3000
    private static let countLimit = 12000
    private static let excluded: Set<Substring> = [
        ".git", ".cache", ".next", ".nuxt", ".venv", ".yarn", "__pycache__", "vendor",
        "node_modules", "venv", "dist", "build", "target", "coverage", "Pods", "DerivedData"
    ]

    private var root: URL
    private let extensions: Set<String>
    private var warnings: [String] = []
    private var config: [String] = [
        "--no-pager", "--no-optional-locks", "--no-replace-objects",
        "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false",
        "-c", "core.quotePath=false", "-c", "core.bigFileThreshold=8m",
        "-c", "diff.submodule=short", "-c", "diff.relative=false"
    ]

    private static let excludesQuery = ["config", "--path", "--get", "core.excludesFile"]

    /// No shell, fetch, pager or inherited GIT_DIR/GIT_WORK_TREE. Drain stdout as the
    /// process runs and feed batch requests concurrently so neither pipe can stall.
    private func git(_ args: [String], input: Data? = nil, allowMissing: Bool = false,
                     limit: Int = 96 * mib) throws -> Data {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/git")
        process.arguments = config + args
        process.currentDirectoryURL = root
        process.environment = [
            "PATH": "/usr/bin:/bin", "LC_ALL": "C", "HOME": NSHomeDirectory(),
            "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_NO_LAZY_FETCH": "1", "GIT_ALLOW_PROTOCOL": "", "GIT_TERMINAL_PROMPT": "0"
        ]
        // Only this read-only lookup sees the user's config. Do not inherit global
        // filters, diff drivers or hooks when inspecting repository contents.
        let env = ProcessInfo.processInfo.environment
        process.environment?["XDG_CONFIG_HOME"] = env["XDG_CONFIG_HOME"]
        if args == Self.excludesQuery { process.environment?["GIT_CONFIG_GLOBAL"] = env["GIT_CONFIG_GLOBAL"] }
        let output = Pipe()
        let pipe = Pipe()
        process.standardInput = input == nil ? FileHandle.nullDevice : pipe
        process.standardOutput = output
        process.standardError = FileHandle.nullDevice
        let finished = DispatchSemaphore(value: 0)
        process.terminationHandler = { _ in finished.signal() }
        do { try process.run() }
        catch { throw Failure.problem("无法启动 Git。请安装 Apple 命令行工具，并检查文件夹访问权限。") }

        let timeout = DispatchWorkItem { [weak process] in
            if let process, process.isRunning { kill(process.processIdentifier, SIGKILL) }
        }
        DispatchQueue.global().asyncAfter(deadline: .now() + 25, execute: timeout)
        defer { timeout.cancel() }
        if let input {
            let writer = pipe.fileHandleForWriting
            _ = fcntl(writer.fileDescriptor, F_SETNOSIGPIPE, 1)
            DispatchQueue.global().async {
                try? writer.write(contentsOf: input)
                try? writer.close()
            }
        }
        var result = Data()
        let reader = output.fileHandleForReading
        defer { try? reader.close() }
        while let chunk = try reader.read(upToCount: 65536), !chunk.isEmpty {
            if result.count + chunk.count > limit {
                if process.isRunning { kill(process.processIdentifier, SIGKILL) }
                finished.wait()
                throw Failure.overflow
            }
            result.append(chunk)
        }
        finished.wait()
        if process.terminationReason == .uncaughtSignal {
            throw Failure.problem("Git 读取超时或被中断。请选择更小的比较范围再试。")
        }
        if allowMissing && process.terminationStatus == 1 { return Data() }
        guard process.terminationStatus == 0 else {
            throw Failure.problem("Git 无法执行 \(args.first ?? "")。请检查仓库权限、分支和本地对象是否完整。")
        }
        return result
    }

    private func line(_ args: [String], allowMissing: Bool = false) throws -> String {
        var bytes = try git(args, allowMissing: allowMissing)
        if bytes.last == 10 { bytes.removeLast() }
        guard let value = String(data: bytes, encoding: .utf8) else {
            throw Failure.problem("Git 仓库路径或分支名不是 UTF-8。")
        }
        return value
    }

    static func snapshot(directory: URL, base: String?, includeWorking: Bool, source: String? = nil,
                         extensions: Set<String> = ["php", "phtml", "inc", "js", "jsx", "mjs", "cjs", "ts", "tsx", "mts", "cts", "vue",
                                                    "java", "go", "py"]) throws -> [String: Any] {
        var repo = Repository(root: directory.resolvingSymlinksInPath(), extensions: extensions)
        return try repo.load(source: source, base: base, workingPreference: includeWorking)
    }

    private mutating func load(source: String?, base: String?, workingPreference: Bool) throws -> [String: Any] {
        guard root.isFileURL, FileManager.default.isExecutableFile(atPath: "/usr/bin/git") else {
            throw Failure.problem("请安装 Git 并选择本地仓库文件夹。")
        }
        guard let path = try? line(["rev-parse", "--show-toplevel"]), !path.isEmpty else {
            throw Failure.problem("无法打开 Git 工作区。请选择本地仓库目录，并确认已安装 Git 且允许访问该目录。")
        }
        root = URL(fileURLWithPath: path, isDirectory: true).resolvingSymlinksInPath()
        if let excludes = try? line(Self.excludesQuery, allowMissing: true), !excludes.isEmpty {
            config += ["-c", "core.excludesFile=" + excludes]
        }
        // A worktree diff can otherwise run clean/process filters from .git/config.
        let filters = try git(["config", "-z", "--name-only", "--get-regexp",
                               #"^filter\..*\.(process|clean|required)$"#], allowMissing: true, limit: 32768)
        for key in Set(filters.split(separator: 0)) {
            guard let name = String(data: key, encoding: .utf8), !name.contains("=") else {
                throw Failure.problem("仓库的 Git 过滤器配置无法安全禁用。")
            }
            config += ["-c", name + (name.hasSuffix(".required") ? "=false" : "=")]
        }
        let head = try line(["rev-parse", "--verify", "-q", "HEAD^{commit}"], allowMissing: true)
        let branch = try line(["symbolic-ref", "--quiet", "--short", "HEAD"], allowMissing: true)
        var ids = ["HEAD": head]
        var remoteDefault = ""
        let refs = try line(["for-each-ref", "--format=%(refname)%09%(objectname)%09%(symref)",
                             "refs/heads", "refs/remotes"])
        for record in refs.split(separator: "\n") {
            let fields = record.components(separatedBy: "\t")
            guard fields.count == 3 else { continue }
            if fields[0] == "refs/remotes/origin/HEAD" {
                remoteDefault = String(fields[2].dropFirst("refs/remotes/".count))
            }
            guard fields[2].isEmpty else { continue }
            let prefix = fields[0].hasPrefix("refs/heads/") ? "refs/heads/" : "refs/remotes/"
            let name = String(fields[0].dropFirst(prefix.count))
            ids[ids[name] == nil ? name : fields[0]] = fields[1]
        }
        if !head.isEmpty {
            let parent = try line(["rev-parse", "--verify", "-q", head + "~1"], allowMissing: true)
            if !parent.isEmpty { ids["HEAD~1"] = parent }
        }
        let main = [remoteDefault, "main", "origin/main", "master", "origin/master", "develop",
                    "origin/develop", "trunk"].first { ids[$0] != nil }
        let fallback = ids["HEAD~1"] == nil ? "HEAD" : "HEAD~1"
        let auto = main.flatMap { $0 == branch || $0 == "origin/" + branch ? nil : $0 } ?? fallback
        if head.isEmpty { ids = ["HEAD": ""] }
        let current = ids[branch] == head ? branch : "HEAD"
        let left = source ?? current
        guard let tip = ids[left] else {
            throw Failure.problem("分析分支已不存在，请重新选择分支。")
        }
        // Another ref pointing at the same commit must not inherit local edits.
        let canIncludeWorking = left == "HEAD" || left == current
        let working = workingPreference && canIncludeWorking
        let selected = head.isEmpty ? "HEAD" : (base ?? auto)
        guard let target = ids[selected] else {
            throw Failure.problem("比较基准已不存在，请重新选择仓库或基准分支。")
        }
        // All revision arguments below are resolved object IDs, never UI strings.
        let ancestor: String
        if tip.isEmpty {
            ancestor = try line(["hash-object", "-t", "tree", "--stdin"]) // No -w.
            warnings.append("当前分支还没有提交，使用空目录作为比较基准。")
        } else if target == tip {
            ancestor = target
        } else {
            ancestor = try line(["merge-base", tip, target], allowMissing: true)
            guard !ancestor.isEmpty else {
                throw Failure.problem("两个分支没有可用的共同祖先，请选择其他基准或检查浅克隆历史。")
            }
        }
        var files: [File] = []
        if working || !tip.isEmpty {
            let revision = working ? nil : tip
            files = try changes(from: ancestor, to: revision)
            if working {
                try addUntracked(to: &files)
                do { try addScopes(to: &files, from: ancestor, tip: tip) }
                catch { warnings.append("未能读取部分文件的改动位置，仍可查看整体差异。") }
            } else {
                for i in files.indices { files[i].scopes = ["committed"] }
            }
            if !files.isEmpty {
                try addContext(to: &files, revision: revision)
                // Ignore matching tracked paths too, including unchanged source added for context.
                let ignored = try ignoredPaths(files)
                files.removeAll { ignored.contains($0.path) }
                if files.contains(where: { $0.status != " " }) {
                    try readContents(&files, working: working)
                }
            }
        }
        return [
            "root": root.path, "name": root.lastPathComponent, "branch": branch.isEmpty ? String(head.prefix(8)) : branch,
            "source": left, "head": String(tip.prefix(8)), "base": selected, "refs": ids.keys.sorted(),
            "mergeBase": tip.isEmpty ? "" : String(ancestor.prefix(8)), "includeWorking": working,
            "canIncludeWorking": canIncludeWorking, "workingPreference": workingPreference,
            "baseAhead": !tip.isEmpty && tip == ancestor && target != ancestor,
            "files": files.filter { $0.status != " " || !$0.content.isEmpty }.map { $0.json }, "warnings": warnings,
            "skipped": files.compactMap(\.skipped)
        ]
    }

    private enum Skip: String { case size, link, io, encoding, patch }

    private struct File {
        let path: String
        var status: String
        var scopes: [String] = []
        var oldPath: String?
        var object = ""
        var additions = 0
        var deletions = 0
        var patch = ""
        var content = ""
        var note: String?
        var skip: Skip?
        var bytes: Int?

        var skipped: [String: Any]? {
            guard let skip else { return nil }
            var value: [String: Any] = ["path": path, "reason": skip.rawValue, "changed": status != " "]
            value["bytes"] = bytes
            return value
        }

        var json: [String: Any] {
            var value: [String: Any] = [
                // A conflicted deletion still needs the pre-deletion source view.
                "path": path, "status": status != "D" && scopes.contains("conflict") ? "U" : status, "changed": status != " ",
                "additions": additions, "deletions": deletions, "patch": patch, "content": content
            ]
            if status != " " { value["scopes"] = scopes }
            value["oldPath"] = oldPath
            value["note"] = note
            return value
        }
    }

    private static let diff = ["diff", "--no-ext-diff", "--no-textconv", "--no-color",
                               "--ignore-submodules=dirty", "-M", "-l250"]

    private struct Layer {
        var paths = Set<String>()
        var renamedTo: [String: String] = [:]
        var renamedFrom: [String: String] = [:]
        var conflicts = Set<String>()
    }

    // Only the combined comparison needs patches. Keep names NUL-delimited
    // for each individual layer, including both sides of a rename.
    private func layer(_ revisions: [String]) throws -> Layer {
        let bytes = try git(Self.diff + ["--name-status", "-z"] + revisions + ["--"])
        var fields = bytes.split(separator: 0).makeIterator()
        func path() throws -> String {
            guard let field = fields.next(), let value = String(data: field, encoding: .utf8) else {
                throw Failure.problem("无法解析 Git 文件状态。")
            }
            return value
        }
        var result = Layer()
        while let field = fields.next() {
            let status = String(decoding: field, as: UTF8.self).prefix(1)
            let old = status == "R" || status == "C" ? try path() : nil
            let name = try path()
            result.paths.insert(name)
            if status == "U" { result.conflicts.insert(name) }
            if status == "R", let old {
                result.renamedTo[old] = name
                result.renamedFrom[name] = old
            }
        }
        return result
    }

    private func addScopes(to files: inout [File], from ancestor: String, tip: String) throws {
        let staged = try layer(["--cached", tip.isEmpty ? ancestor : tip])
        // An unresolved file can be identical to the base in the working tree.
        // It still needs a conflict card even when it has no combined patch.
        if !staged.conflicts.isEmpty {
            let missing = staged.conflicts.subtracting(files.map(\.path))
            for path in missing.sorted().prefix(Self.changeLimit - files.count) {
                files.append(File(path: path, status: "U", scopes: ["conflict"]))
            }
        }
        guard files.contains(where: { $0.status != "?" && $0.status != "U" }) else { return }
        let committed = tip.isEmpty || tip == ancestor ? Layer() : try layer([ancestor, tip])
        let working = try layer([])
        let layers = [("committed", committed), ("staged", staged), ("working", working)]
        let reversed = Array(layers.reversed())
        for i in files.indices where files[i].status != "?" {
            var path = files[i].path
            if staged.conflicts.contains(path) || working.conflicts.contains(path) {
                files[i].scopes = ["conflict"]
                continue
            }
            // Deletions are named at the base, everything else at the tip.
            // Follow renames across layers, never a copy's independent source.
            let deleted = files[i].status == "D"
            for (scope, layer) in deleted ? layers : reversed {
                if deleted { path = layer.renamedTo[path] ?? path }
                if layer.paths.contains(path) { files[i].scopes.append(scope) }
                if !deleted { path = layer.renamedFrom[path] ?? path }
            }
            if !deleted { files[i].scopes.reverse() }
        }
    }

    // --raw -z gives exact UTF-8 paths (including tabs, quotes and newlines),
    // modes and blob IDs. Match the following --numstat and patch in Git order.
    private mutating func changes(from start: String, to end: String?) throws -> [File] {
        let args = Self.diff + ["--raw", "--no-abbrev", "--numstat", "-z", "-C", "--find-copies-harder",
                                "--src-prefix=a/", "--dst-prefix=b/"]
        let revisions = [start] + (end.map { [$0] } ?? []) + ["--"]
        let data: Data
        do { data = try git(args + ["--patch", "--unified=3"] + revisions) }
        catch Failure.overflow {
            warnings.append("Git 输出超过 96 MiB，已保留文件和行数统计，省略补丁。")
            data = try git(args + revisions)
        }
        guard !data.isEmpty else { return [] }
        let split = data.range(of: Data([0, 0]))
        let records = data[..<(split?.lowerBound ?? data.endIndex)].split(separator: 0)
        var index = 0
        func next() throws -> String {
            guard index < records.count, let value = String(data: records[index], encoding: .utf8) else {
                throw Failure.problem("无法解析 Git 差异，请确认变更文件名使用 UTF-8。")
            }
            index += 1
            return value
        }
        var files: [File] = []
        while index < records.count && records[index].first == 58 {
            let fields = try next().dropFirst().split(separator: " ")
            guard fields.count == 5 else { throw Failure.problem("无法解析 Git 文件状态。") }
            let status = String(fields[4].prefix(1))
            let oldPath = ["R", "C"].contains(status) ? try next() : nil
            let path = try next()
            let deleted = status == "D"
            var file = File(path: path, status: status, oldPath: oldPath, object: String(fields[deleted ? 2 : 3]))
            let mode = fields[deleted ? 0 : 1]
            if mode == "120000" {
                file.note = "符号链接，仅展示链接本身"
                file.skip = .link
            }
            if mode == "160000" { file.note = "Git 子模块" }
            files.append(file)
        }
        for i in files.indices {
            let stat = try next().split(separator: "\t", maxSplits: 2, omittingEmptySubsequences: false)
            guard stat.count == 3 else { throw Failure.problem("无法解析 Git 行数统计。") }
            if stat[2].isEmpty { _ = try next() }
            let path = stat[2].isEmpty ? try next() : String(stat[2])
            guard path == files[i].path else { throw Failure.problem("Git 文件统计与变更列表不匹配。") }
            if stat[0] == "-", files[i].note == nil {
                files[i].note = "二进制文件或超过 8 MiB 的文件"
                files[i].skip = .encoding
            }
            files[i].additions = Int(stat[0]) ?? 0
            files[i].deletions = Int(stat[1]) ?? 0
        }
        if files.count > Self.changeLimit {
            warnings.append("仅展示前 \(Self.changeLimit) 个变更文件，部分链路可能缺失。")
            files = Array(files.prefix(Self.changeLimit))
        }
        guard let split else {
            for i in files.indices where files[i].note == nil { files[i].skip = .patch }
            return files
        }
        var offset = split.upperBound
        let delimiter = Data("\ndiff --git ".utf8)
        var remaining = Self.patchLimit
        var omitted = 0
        for i in files.indices {
            let begin = offset
            // Git emits a deletion and an addition for a type change.
            for _ in 0..<(files[i].status == "T" ? 2 : 1) {
                offset = data.range(of: delimiter, in: offset..<data.endIndex).map { $0.lowerBound + 1 } ?? data.endIndex
            }
            let length = offset - begin
            if length > 0, length <= min(remaining, Self.singlePatchLimit),
               let patch = String(data: data[begin..<offset], encoding: .utf8) {
                files[i].patch = patch
                remaining -= length
            } else {
                if files[i].note == nil {
                    files[i].note = "补丁过大或不是 UTF-8，已省略"
                    files[i].skip = length > min(remaining, Self.singlePatchLimit) ? .patch : .encoding
                }
                omitted += 1
            }
        }
        if omitted > 0 { warnings.append("\(omitted) 个补丁超过 4 MiB、总计 32 MiB 或编码异常，已省略。") }
        return files
    }

    private func ignoredPaths(_ files: [File]) throws -> Set<String> {
        // Prefix with ./ to protect literal names starting with pathspec magic (:).
        let paths = files.map { "./" + $0.path + "\0" }.joined()
        let output: Data
        do {
            output = try git(["check-ignore", "--no-index", "-z", "--stdin"],
                             input: Data(paths.utf8), allowMissing: true)
            return Set(output.split(separator: 0).compactMap { String(data: $0.dropFirst(2), encoding: .utf8) })
        } catch {
            // A different revision may contain paths below a current symlink or submodule.
            let tracked = try git(["ls-files", "--cached", "--ignored", "--exclude-standard", "-z"])
            return Set(tracked.split(separator: 0).compactMap { String(data: $0, encoding: .utf8) })
        }
    }

    private static func eligible(_ path: String) -> Bool {
        let parts = path.split(separator: "/", omittingEmptySubsequences: false)
        return !parts.contains { $0.isEmpty || $0 == "." || $0 == ".." || excluded.contains($0) }
    }

    private mutating func addUntracked(to files: inout [File]) throws {
        let data = try git(["ls-files", "--others", "--exclude-standard", "-z", "--"])
        let known = Set(files.map(\.path))
        var duplicate = false
        for bytes in data.split(separator: 0) {
            guard let path = String(data: bytes, encoding: .utf8), Self.eligible(path) else { continue }
            if known.contains(path) { duplicate = true; continue }
            if files.count >= Self.changeLimit {
                warnings.append("变更文件上限为 \(Self.changeLimit)，已跳过多余的未跟踪文件。")
                break
            }
            files.append(File(path: path, status: "?", scopes: ["working"]))
        }
        if duplicate { warnings.append("有已从暂存区移除又在本地新增的同名文件，仅显示已跟踪部分。") }
    }

    private mutating func addContext(to files: inout [File], revision: String?) throws {
        let args = revision.map { ["ls-tree", "-rz", "--full-tree", $0] } ?? ["ls-files", "--stage", "-z", "--"]
        let tree = try git(args)
        var known = Set(files.map(\.path))
        var conflicts = Set<String>()
        var limited = false
        for record in tree.split(separator: 0) {
            guard let tab = record.firstIndex(of: 9), tab > record.startIndex,
                  let path = String(data: record[(tab + 1)...], encoding: .utf8) else { continue }
            // Index stages 1–3 correspond to unresolved merges. A worktree
            // diff against a commit would otherwise simply label them modified.
            if revision == nil, record[tab - 1] != 48 {
                conflicts.insert(path)
                continue
            }
            guard !limited, record.starts(with: "100".utf8),
                  let dot = path.lastIndex(of: "."), extensions.contains(path[path.index(after: dot)...].lowercased()),
                  Self.eligible(path), !path.hasSuffix(".min.js"), !path.hasSuffix(".d.ts"),
                  known.insert(path).inserted else { continue }
            if files.count >= Self.countLimit {
                warnings.append("仅扫描前 \(Self.countLimit) 个文件，部分入口或调用可能缺失。")
                limited = true
                continue
            }
            let info = String(decoding: record[..<tab], as: UTF8.self).split(separator: " ")
            guard info.count == 3 else { continue }
            files.append(File(path: path, status: " ", object: String(info[2])))
        }
        if !conflicts.isEmpty {
            for i in files.indices where conflicts.contains(files[i].path) {
                files[i].scopes = ["conflict"]
            }
            warnings.append("工作区有 \(conflicts.count) 个未解决的合并冲突，调用链可能不完整。")
        }
    }

    private func readContents(_ files: inout [File], working: Bool) throws {
        var patchBudget = Self.patchLimit - files.reduce(0) { $0 + $1.patch.utf8.count }
        let rootFD = open(root.path, O_RDONLY | O_DIRECTORY | O_CLOEXEC)
        guard rootFD >= 0 else { throw Failure.problem("无法读取仓库目录。") }
        defer { close(rootFD) }

        // A binary diff still gets a size check. An omitted patch never prevents
        // analysis of a source file that fits the per-file limit.
        var objects: [String: [Int]] = [:]
        var requested = Set<String>()
        for i in files.indices {
            guard files[i].note == nil || files[i].skip == .encoding || files[i].skip == .patch else { continue }
            let read = files[i].skip != .encoding
            if working && files[i].status != "D" {
                let source = Self.readLocal(rootFD, path: files[i].path, read: read)
                source.apply(to: &files[i])
                if files[i].status == "?", let text = source.text {
                    Self.addPatch(to: &files[i], text: text, budget: &patchBudget)
                }
            } else {
                let id = files[i].object
                objects[id, default: []].append(i)
                if read { requested.insert(id) }
            }
        }
        try readBlobs(Array(objects.keys), requested: requested) { id, source in
            for index in objects[id] ?? [] { source.apply(to: &files[index]) }
        }
    }

    // Count added lines without splitting a newline-heavy file into millions
    // of individual slices. Check the exact patch size before constructing it.
    private static func addPatch(to file: inout File, text: String, budget: inout Int) {
        let utf8 = text.utf8
        guard !utf8.isEmpty else { file.note = "空文件"; return }
        let terminated = utf8.last == 10
        let count = utf8.reduce(terminated ? 0 : 1) { $1 == 10 ? $0 + 1 : $0 }
        file.additions = count
        let path = file.path.replacingOccurrences(of: "\n", with: "\\n")
        let header = "diff --git a/\(path) b/\(path)\nnew file mode 100644\n--- /dev/null\n+++ b/\(path)\n@@ -0,0 +1,\(count) @@\n"
        let suffix = terminated ? "" : "\n\\ No newline at end of file\n"
        let size = header.utf8.count + utf8.count + count + suffix.utf8.count
        guard size <= min(Self.singlePatchLimit, budget) else {
            file.note = "补丁超过展示上限"
            file.skip = .patch
            return
        }
        var bytes = Data(header.utf8)
        bytes.reserveCapacity(size)
        var start = true
        for byte in utf8 {
            if start { bytes.append(43) }
            bytes.append(byte)
            start = byte == 10
        }
        bytes.append(contentsOf: suffix.utf8)
        budget -= bytes.count
        file.patch = String(decoding: bytes, as: UTF8.self)
    }

    private struct Source {
        var size: Int?
        var text: String?
        var skip: Skip?

        static func decode(_ data: Data) -> Source {
            guard !data.contains(0), let text = String(data: data, encoding: .utf8) else {
                return Source(size: data.count, skip: .encoding)
            }
            return Source(size: data.count, text: text)
        }

        func apply(to file: inout File) {
            file.bytes = size
            if let skip {
                file.skip = skip
                file.note = file.note ?? (skip == .encoding ? "二进制文件或非 UTF-8 文本" : "文件过大、无法读取或已达到扫描上限")
            } else if let text, file.skip != .encoding {
                file.content = text
            }
        }
    }

    // Reject symlinks in every component, including a parent replaced during scanning.
    private static func readLocal(_ rootFD: Int32, path: String, read: Bool) -> Source {
        guard !path.hasPrefix("/"), !path.split(separator: "/").contains("..") else { return Source(skip: .io) }
        let fd = openat(rootFD, path, O_RDONLY | O_NOFOLLOW_ANY | O_NONBLOCK | O_CLOEXEC)
        guard fd >= 0 else { return Source(skip: errno == ELOOP ? .link : .io) }
        let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        defer { try? handle.close() }
        var info = stat()
        guard fstat(fd, &info) == 0, info.st_mode & S_IFMT == S_IFREG else { return Source(skip: .io) }
        let size = Int(info.st_size)
        guard size <= Self.fileLimit else { return Source(size: size, skip: .size) }
        guard read else { return Source(size: size) }
        if size == 0 { return Source(size: 0, text: "") }
        guard let data = try? handle.read(upToCount: size), data.count == size else {
            return Source(size: size, skip: .io)
        }
        return .decode(data)
    }

    /// Size-check unique historical blobs, then decode each batch directly into
    /// the snapshot. The batch size bounds transient buffers, not total source.
    private func readBlobs(_ ids: [String], requested: Set<String>,
                           consume: (String, Source) -> Void) throws {
        guard !ids.isEmpty else { return }
        func batch(_ mode: String, _ keys: [String]) throws -> Data {
            try git(["cat-file", mode], input: Data((keys.joined(separator: "\n") + "\n").utf8))
        }
        func load(_ keys: [String]) throws {
            let bytes = try batch("--batch", keys)
            var offset = 0
            for key in keys {
                guard let end = bytes[offset...].firstIndex(of: 10) else {
                    consume(key, Source(skip: .io))
                    continue
                }
                let fields = String(decoding: bytes[offset..<end], as: UTF8.self).split(separator: " ")
                offset = end + 1
                guard fields.count == 3, fields[0] == key, fields[1] == "blob",
                      let size = Int(fields[2]), (0...Self.fileLimit).contains(size),
                      offset + size < bytes.count else {
                    consume(key, Source(skip: .io))
                    continue
                }
                consume(key, .decode(bytes[offset..<(offset + size)]))
                offset += size + 1
            }
        }
        let sizes = try batch("--batch-check", ids).split(separator: 10)
        var keys: [String] = []
        var bytes = 0
        for (index, key) in ids.enumerated() {
            let info = index < sizes.count ? String(decoding: sizes[index], as: UTF8.self).split(separator: " ") : []
            guard info.count == 3, info[0] == key, info[1] == "blob", let size = Int(info[2]), size >= 0 else {
                consume(key, Source(skip: .io))
                continue
            }
            if size > Self.fileLimit { consume(key, Source(size: size, skip: .size)); continue }
            if !requested.contains(key) { consume(key, Source(size: size)); continue }
            if bytes + size > Self.blobBatchSize {
                try autoreleasepool { try load(keys) }
                keys.removeAll(keepingCapacity: true)
                bytes = 0
            }
            keys.append(key)
            bytes += size
        }
        if !keys.isEmpty { try load(keys) }
    }
}
