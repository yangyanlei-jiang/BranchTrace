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
    private static let fileLimit = 256 * 1024
    private static let sourceLimit = 12 * mib
    private static let patchLimit = 8 * mib
    private static let changeLimit = 1200
    private static let countLimit = 3500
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
        "-c", "core.quotePath=false", "-c", "core.bigFileThreshold=1m",
        "-c", "diff.submodule=short", "-c", "diff.relative=false"
    ]

    /// No shell, fetch, pager or inherited GIT_DIR/GIT_WORK_TREE. Drain stdout as the
    /// process runs and feed batch requests concurrently so neither pipe can stall.
    private func git(_ args: [String], input: Data? = nil, allowMissing: Bool = false,
                     limit: Int = 24 * mib) throws -> Data {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/git")
        process.arguments = config + args
        process.currentDirectoryURL = root
        process.environment = [
            "PATH": "/usr/bin:/bin", "LC_ALL": "C", "HOME": NSHomeDirectory(),
            "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_NO_LAZY_FETCH": "1", "GIT_ALLOW_PROTOCOL": "", "GIT_TERMINAL_PROMPT": "0"
        ]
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

    static func snapshot(directory: URL, base: String?, includeWorking: Bool,
                         extensions: Set<String> = ["php", "js", "jsx", "mjs", "cjs", "ts", "tsx", "mts", "cts", "vue"]) throws -> [String: Any] {
        var repo = Repository(root: directory.resolvingSymlinksInPath(), extensions: extensions)
        return try repo.load(base: base, working: includeWorking)
    }

    private mutating func load(base: String?, working: Bool) throws -> [String: Any] {
        guard root.isFileURL, FileManager.default.isExecutableFile(atPath: "/usr/bin/git") else {
            throw Failure.problem("请安装 Git 并选择本地仓库文件夹。")
        }
        guard let path = try? line(["rev-parse", "--show-toplevel"]), !path.isEmpty else {
            throw Failure.problem("无法打开 Git 工作区。请选择本地仓库目录，并确认已安装 Git 且允许访问该目录。")
        }
        root = URL(fileURLWithPath: path, isDirectory: true).resolvingSymlinksInPath()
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
        let selected = head.isEmpty ? "HEAD" : (base ?? auto)
        guard let target = ids[selected] else {
            throw Failure.problem("比较基准已不存在，请重新选择仓库或基准分支。")
        }
        // All revision arguments below are resolved object IDs, never UI strings.
        let ancestor: String
        if head.isEmpty {
            ancestor = try line(["hash-object", "-t", "tree", "--stdin"]) // No -w.
            ids = ["HEAD": ""]
            warnings.append("当前分支还没有提交，使用空目录作为比较基准。")
        } else if target == head || selected == "HEAD~1" {
            ancestor = target
        } else {
            ancestor = try line(["merge-base", head, target], allowMissing: true)
            guard !ancestor.isEmpty else {
                throw Failure.problem("两个分支没有可用的共同祖先，请选择其他基准或检查浅克隆历史。")
            }
        }
        var files: [File] = []
        if working || !head.isEmpty {
            files = try changes(from: ancestor, to: working ? nil : head)
            if working { try addUntracked(to: &files) }
            if !files.isEmpty {
                try addContext(to: &files, revision: working ? nil : head)
                try readContents(&files, working: working)
            }
        }
        return [
            "root": root.path, "name": root.lastPathComponent, "branch": branch.isEmpty ? String(head.prefix(8)) : branch,
            "head": String(head.prefix(8)), "base": selected, "refs": ids.keys.sorted(),
            "mergeBase": head.isEmpty ? "" : String(ancestor.prefix(8)), "includeWorking": working,
            "files": files.filter { $0.status != " " || !$0.content.isEmpty }.map { $0.json }, "warnings": warnings
        ]
    }

    private struct File {
        let path: String
        var status: String
        var oldPath: String?
        var object = ""
        var additions = 0
        var deletions = 0
        var patch = ""
        var content = ""
        var note: String?

        var json: [String: Any] {
            var value: [String: Any] = [
                "path": path, "status": status, "changed": status != " ",
                "additions": additions, "deletions": deletions, "patch": patch, "content": content
            ]
            value["oldPath"] = oldPath
            value["note"] = note
            return value
        }
    }

    // --raw -z gives exact UTF-8 paths (including tabs, quotes and newlines),
    // modes and blob IDs. Match the following --numstat and patch in Git order.
    private mutating func changes(from start: String, to end: String?) throws -> [File] {
        let args = ["diff", "--no-ext-diff", "--no-textconv", "--no-color", "--ignore-submodules=dirty",
                    "--raw", "--no-abbrev", "--numstat", "-z", "-M", "-l250", "--src-prefix=a/", "--dst-prefix=b/"]
        let revisions = [start] + (end.map { [$0] } ?? []) + ["--"]
        let data: Data
        do { data = try git(args + ["--patch", "--unified=3"] + revisions) }
        catch Failure.overflow {
            warnings.append("Git 输出超过 24 MiB，已保留文件和行数统计，省略补丁。")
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
            if mode == "120000" { file.note = "符号链接，仅展示链接本身" }
            if mode == "160000" { file.note = "Git 子模块" }
            files.append(file)
        }
        for i in files.indices {
            let stat = try next().split(separator: "\t", maxSplits: 2, omittingEmptySubsequences: false)
            guard stat.count == 3 else { throw Failure.problem("无法解析 Git 行数统计。") }
            if stat[2].isEmpty { _ = try next() }
            let path = stat[2].isEmpty ? try next() : String(stat[2])
            guard path == files[i].path else { throw Failure.problem("Git 文件统计与变更列表不匹配。") }
            if stat[0] == "-" { files[i].note = "二进制文件或超过 1 MiB 的文件" }
            files[i].additions = Int(stat[0]) ?? 0
            files[i].deletions = Int(stat[1]) ?? 0
        }
        if files.count > Self.changeLimit {
            warnings.append("仅展示前 \(Self.changeLimit) 个变更文件，部分链路可能缺失。")
            files = Array(files.prefix(Self.changeLimit))
        }
        guard let split else { return files }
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
            if length > 0, length <= min(remaining, 512 * 1024),
               let patch = String(data: data[begin..<offset], encoding: .utf8) {
                files[i].patch = patch
                remaining -= length
            } else {
                files[i].note = "补丁过大或不是 UTF-8，已省略"
                omitted += 1
            }
        }
        if omitted > 0 { warnings.append("\(omitted) 个补丁超过 512 KiB、总计 8 MiB 或编码异常，已省略。") }
        return files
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
            files.append(File(path: path, status: "?"))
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
            for i in files.indices where conflicts.contains(files[i].path) && files[i].status != "D" {
                files[i].status = "U"
            }
            warnings.append("工作区有 \(conflicts.count) 个未解决的合并冲突，调用链可能不完整。")
        }
    }

    private mutating func readContents(_ files: inout [File], working: Bool) throws {
        var budget = Self.sourceLimit
        var patchBudget = Self.patchLimit - files.reduce(0) { $0 + $1.patch.utf8.count }
        var skipped = 0
        let rootFD = open(root.path, O_RDONLY | O_DIRECTORY | O_CLOEXEC)
        guard rootFD >= 0 else { throw Failure.problem("无法读取仓库目录。") }
        defer { close(rootFD) }
        let objects = files.indices.filter { (!working || files[$0].status == "D") && files[$0].note == nil }
        let blobs = try readBlobs(objects.map { files[$0].object })
        for i in files.indices where files[i].note == nil {
            let data: Data?
            if working && files[i].status != "D" {
                data = Self.readLocal(rootFD, path: files[i].path)
            } else {
                data = blobs[files[i].object]
            }
            guard let data, data.count <= budget else {
                files[i].note = "文件过大、无法读取或已达到扫描上限"
                skipped += 1
                continue
            }
            guard !data.contains(0), let content = String(data: data, encoding: .utf8) else {
                files[i].note = "二进制文件或非 UTF-8 文本"
                continue
            }
            budget -= data.count
            files[i].content = content
            if files[i].status == "?" {
                let path = files[i].path.replacingOccurrences(of: "\n", with: "\\n")
                let lines = data.split(separator: 10, omittingEmptySubsequences: false)
                let count = lines.count - (lines.last?.isEmpty == true ? 1 : 0)
                files[i].additions = count
                guard count > 0 else { files[i].note = "空文件"; continue }
                var patch = "diff --git a/\(path) b/\(path)\nnew file mode 100644\n--- /dev/null\n+++ b/\(path)\n@@ -0,0 +1,\(count) @@\n"
                for line in lines.prefix(count) { patch += "+" + String(decoding: line, as: UTF8.self) + "\n" }
                if data.last != 10 { patch += "\\ No newline at end of file\n" }
                if patch.utf8.count <= min(512 * 1024, patchBudget) {
                    patchBudget -= patch.utf8.count
                    files[i].patch = patch
                } else {
                    files[i].note = "补丁超过展示上限"
                    skipped += 1
                }
            }
        }
        if skipped > 0 {
            warnings.append("\(skipped) 个文件未完整读取。源码上限为每个 256 KiB、总计 12 MiB，跳过链接和不可读文件。")
        }
    }

    // Reject symlinks in every component, including a parent replaced during scanning.
    private static func readLocal(_ rootFD: Int32, path: String) -> Data? {
        guard !path.hasPrefix("/"), !path.split(separator: "/").contains("..") else { return nil }
        let fd = openat(rootFD, path, O_RDONLY | O_NOFOLLOW_ANY | O_NONBLOCK | O_CLOEXEC)
        guard fd >= 0 else { return nil }
        let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        defer { try? handle.close() }
        var info = stat()
        guard fstat(fd, &info) == 0, info.st_mode & S_IFMT == S_IFREG,
              info.st_size <= Self.fileLimit else { return nil }
        if info.st_size == 0 { return Data() }
        return try? handle.read(upToCount: Self.fileLimit)
    }

    /// Size-check historical blobs before a single bounded batch read. Never pass
    /// paths or repository-controlled revision expressions to cat-file.
    private func readBlobs(_ ids: [String]) throws -> [String: Data] {
        let unique = NSOrderedSet(array: ids).array.compactMap { $0 as? String }
        guard !unique.isEmpty else { return [:] }
        func batch(_ mode: String, _ keys: [String]) throws -> Data {
            try git(["cat-file", mode], input: Data((keys.joined(separator: "\n") + "\n").utf8))
        }
        let sizes = try batch("--batch-check", unique)
        var keys: [String] = []
        var remaining = Self.sourceLimit
        for record in sizes.split(separator: 10) {
            let info = String(decoding: record, as: UTF8.self).split(separator: " ")
            guard info.count == 3, info[1] == "blob", let size = Int(info[2]),
                  size <= min(Self.fileLimit, remaining) else { continue }
            keys.append(String(info[0]))
            remaining -= size
        }
        guard !keys.isEmpty else { return [:] }
        let bytes = try batch("--batch", keys)
        var result: [String: Data] = [:]
        var offset = 0
        for key in keys {
            guard let end = bytes[offset...].firstIndex(of: 10) else { break }
            let fields = String(decoding: bytes[offset..<end], as: UTF8.self).split(separator: " ")
            guard fields.count == 3, fields[0] == key, let size = Int(fields[2]),
                  end + 1 + size < bytes.count else { break }
            result[key] = bytes[(end + 1)..<(end + 1 + size)]
            offset = end + 2 + size
        }
        return result
    }
}
