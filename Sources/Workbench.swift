import Foundation

enum Workbench {
    static func run(_ request: Data, in directory: URL, codex: Bool = false) -> [String: Any] {
        let failure = ["error": codex ? "unavailable" : "Git workbench failed. Refresh before retrying."]
        let task = Process()
        task.currentDirectoryURL = directory
        task.executableURL = Bundle.main.bundleURL.appendingPathComponent("Contents/MacOS/BranchTraceGit")
        if codex { task.arguments = ["--codex"] }
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin"
        task.environment = env
        let input = Pipe(), output = Pipe()
        task.standardInput = input
        task.standardOutput = output
        task.standardError = FileHandle.nullDevice
        do {
            try task.run()
            DispatchQueue.global().async {
                try? input.fileHandleForWriting.write(contentsOf: request)
                try? input.fileHandleForWriting.close()
            }
            let data = output.fileHandleForReading.readDataToEndOfFile()
            task.waitUntilExit()
            guard task.terminationStatus == 0 else { return failure }
            return try JSONSerialization.jsonObject(with: data) as? [String: Any] ?? failure
        } catch { return failure }
    }
}
