import AppKit
import Darwin

struct UpdateInstaller {
    enum Failure: Error { case unsafeLocation, invalidArchive, cannotSwap, launchFailed }
    private static let identifier = "io.github.yangyanlei-jiang.BranchTrace"
    private static let bundleName = "BranchTrace.app"
    private static let executable = "Contents/MacOS/BranchTrace"
    private static let fm = FileManager.default

    @MainActor
    static func install(_ release: UpdateClient.Release, progress: @escaping @Sendable (Int) -> Void,
                        installing: () -> Void) async throws {
        let current = Bundle.main.bundleURL
        guard Bundle.main.bundleIdentifier == identifier,
              Bundle.main.executableURL?.path == current.appendingPathComponent(executable).path,
              let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String,
              UpdateClient.isNewer(release.version, than: version) else { throw Failure.unsafeLocation }

        try await replace(current, version: version, release: release, progress: progress, installing: installing) {
            let options = NSWorkspace.OpenConfiguration()
            options.createsNewApplicationInstance = true
            let launched = try await NSWorkspace.shared.openApplication(at: current, configuration: options)
            guard !launched.isTerminated, launched.processIdentifier != getpid(),
                  launched.bundleIdentifier == identifier else { throw Failure.launchFailed }
        }
        NSApp.terminate(nil)
    }

    @MainActor
    private static func replace(_ current: URL, version: String, release: UpdateClient.Release,
                                progress: @escaping @Sendable (Int) -> Void, installing: () -> Void,
                                launch: () async throws -> Void) async throws {
        let parent = current.deletingLastPathComponent()
        guard current.isFileURL, current.lastPathComponent == bundleName,
              current.path == current.resolvingSymlinksInPath().path,
              !current.pathComponents.contains("AppTranslocation"), !current.pathComponents.contains("Caskroom"),
              fm.isWritableFile(atPath: current.path), fm.isWritableFile(atPath: parent.path),
              (try current.resourceValues(forKeys: [.volumeIsReadOnlyKey])).volumeIsReadOnly == false,
              let inode = try fm.attributesOfItem(atPath: current.path)[.systemFileNumber] as? UInt64
        else { throw Failure.unsafeLocation }

        // Stage alongside the current app so both directories share a volume.
        let stage = parent.appendingPathComponent(".branchtrace-\(UUID().uuidString)", isDirectory: true)
        try fm.createDirectory(at: stage, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
        var keepBackup = false
        defer { if !keepBackup { try? fm.removeItem(at: stage) } }
        let zip = try await UpdateClient.download(release, into: stage, progress: progress)
        let candidate = stage.appendingPathComponent(bundleName)
        try await Task.detached(priority: .userInitiated) {
            try extract(zip, into: stage)
            try verify(candidate, version: release.version)
            try verify(current, version: version)
        }.value
        try Task.checkCancellation()
        guard try fm.attributesOfItem(atPath: current.path)[.systemFileNumber] as? UInt64 == inode else {
            throw Failure.unsafeLocation
        }

        // Exchange atomically. If even rollback fails, never delete the original app.
        installing()
        try swap(current, candidate)
        do { try await launch() }
        catch {
            keepBackup = true
            try swap(current, candidate)
            keepBackup = false
            throw error
        }
    }

    private static func swap(_ a: URL, _ b: URL) throws {
        guard renamex_np(a.path, b.path, UInt32(RENAME_SWAP | RENAME_NOFOLLOW_ANY)) == 0 else {
            throw Failure.cannotSwap
        }
    }

    @discardableResult
    private static func run(_ path: String, _ args: [String]) throws -> Data {
        let process = Process(), output = Pipe()
        process.executableURL = URL(fileURLWithPath: path)
        process.arguments = args
        process.environment = ["PATH": "/usr/bin:/bin", "LC_ALL": "C"]
        process.standardInput = FileHandle.nullDevice
        process.standardOutput = output
        process.standardError = FileHandle.nullDevice
        try process.run()
        let result = output.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        guard process.terminationStatus == 0 else { throw Failure.invalidArchive }
        return result
    }

    private static func extract(_ zip: URL, into stage: URL) throws {
        // Reject links and paths outside the expected bundle before invoking ditto.
        let listing = try run("/usr/bin/tar", ["--numeric-owner", "-tvf", zip.path])
        guard let text = String(data: listing, encoding: .utf8), !text.isEmpty else { throw Failure.invalidArchive }
        for entry in text.split(separator: "\n") {
            let fields = entry.split(separator: " ", maxSplits: 8)
            guard fields.count == 9, entry.first == "d" || entry.first == "-",
                  fields[8].hasPrefix(bundleName + "/"), !fields[8].contains("\\"),
                  !fields[8].contains(":"), !fields[8].split(separator: "/").contains("..")
            else { throw Failure.invalidArchive }
        }
        try run("/usr/bin/ditto", ["-x", "-k", "--norsrc", "--noextattr", zip.path, stage.path])
    }

    private static func verify(_ app: URL, version: String) throws {
        var unreadable = false
        let keys: Set<URLResourceKey> = [.isDirectoryKey, .isRegularFileKey, .isSymbolicLinkKey]
        guard app.path == app.resolvingSymlinksInPath().path,
              let entries = fm.enumerator(at: app, includingPropertiesForKeys: Array(keys),
                                          errorHandler: { _, _ in unreadable = true; return false })
        else { throw Failure.invalidArchive }
        for case let url as URL in entries {
            let item = try url.resourceValues(forKeys: keys)
            guard item.isSymbolicLink == false, item.isDirectory == true || item.isRegularFile == true else {
                throw Failure.invalidArchive
            }
        }
        let plist = try Data(contentsOf: app.appendingPathComponent("Contents/Info.plist"))
        let binary = app.appendingPathComponent(executable)
        guard !unreadable, let info = try PropertyListSerialization.propertyList(from: plist, format: nil) as? [String: Any],
              info["CFBundleIdentifier"] as? String == identifier,
              info["CFBundleShortVersionString"] as? String == version,
              info["CFBundleExecutable"] as? String == "BranchTrace",
              fm.isExecutableFile(atPath: binary.path),
              fm.isExecutableFile(atPath: app.appendingPathComponent("Contents/MacOS/BranchTraceGit").path),
              fm.isReadableFile(atPath: app.appendingPathComponent("Contents/Resources/Web/index.html").path),
              try binary.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true
        else { throw Failure.invalidArchive }
        try run("/usr/bin/codesign", ["--verify", "--deep", "--strict", app.path])
    }
}
