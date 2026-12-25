import Foundation
import CryptoKit

/// Reads public GitHub metadata without credentials, cookies or repository data.
struct UpdateClient {
    struct Release {
        let version: String
        let url: URL
        let digest: String
        let size: Int
        let notes: String
        let published: String
    }

    private static let repository = "yangyanlei-jiang/BranchTrace"
    private static let archive = "BranchTrace-macOS.zip"
    private static let endpoint = URL(string: "https://api.github.com/repos/\(repository)/releases/latest")!

    private struct Metadata: Decodable {
        struct Asset: Decodable {
            let name: String
            let state: String
            let browserDownloadUrl: String
            let size: Int
            let digest: String?
        }
        let body: String?
        let publishedAt: String?
        let tagName: String
        let draft: Bool
        let prerelease: Bool
        let assets: [Asset]
    }

    private static func components(_ version: String) -> [UInt]? {
        let parts = version.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 3 else { return nil }
        let numbers = parts.compactMap { UInt($0) }
        guard numbers.count == 3, numbers.map(String.init).joined(separator: ".") == version else { return nil }
        return numbers
    }

    static func isNewer(_ remote: String, than installed: String) -> Bool {
        guard let newer = components(remote), let current = components(installed) else { return false }
        return current.lexicographicallyPrecedes(newer)
    }

    private static func assetURL(_ version: String) -> String {
        "https://github.com/\(repository)/releases/download/v\(version)/\(archive)"
    }

    private static func parse(_ data: Data) throws -> Release {
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        let metadata = try decoder.decode(Metadata.self, from: data)
        let version = String(metadata.tagName.dropFirst())
        let matches = metadata.assets.filter { $0.name == archive }
        guard !metadata.draft, !metadata.prerelease, metadata.tagName.first == "v",
              components(version) != nil, matches.count == 1, let asset = matches.first,
              asset.state == "uploaded", asset.size > 0, asset.browserDownloadUrl == assetURL(version),
              let url = URL(string: asset.browserDownloadUrl),
              let digest = asset.digest, digest.hasPrefix("sha256:"), digest.utf8.count == 71,
              digest.dropFirst(7).allSatisfy({ $0.isHexDigit }) else { throw URLError(.cannotParseResponse) }
        return Release(version: version, url: url, digest: String(digest.dropFirst(7)).lowercased(), size: asset.size,
                       notes: String((metadata.body ?? "").prefix(16000)), published: String((metadata.publishedAt ?? "").prefix(10)))
    }

    // Only the canonical asset request can redirect, once, to GitHub's release CDN.
    private final class Redirects: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
            guard response.url?.host == "github.com", let url = request.url,
                  url.absoluteString.hasPrefix("https://release-assets.githubusercontent.com/github-production-release-asset/")
            else { completionHandler(nil); return }
            completionHandler(URLRequest(url: url))
        }
    }

    private static func session(timeout: TimeInterval) -> URLSession {
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.urlCache = nil
        config.httpAdditionalHeaders = ["User-Agent": "BranchTrace"]
        config.timeoutIntervalForRequest = 20
        config.timeoutIntervalForResource = timeout
        return URLSession(configuration: config, delegate: Redirects(), delegateQueue: nil)
    }

    static func latest() async throws -> Release {
        let client = session(timeout: 30)
        defer { client.invalidateAndCancel() }
        var request = URLRequest(url: endpoint)
        request.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        let (data, response) = try await client.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200, response.url == endpoint else {
            throw URLError(.badServerResponse)
        }
        return try parse(data)
    }

    private static func verify(_ file: URL, against release: Release) throws {
        let data = try Data(contentsOf: file, options: .mappedIfSafe)
        guard data.count == release.size,
              SHA256.hash(data: data).map({ String(format: "%02x", $0) }).joined() == release.digest
        else { throw URLError(.cannotDecodeContentData) }
    }

    static func download(_ release: Release, into directory: URL,
                         progress: @escaping @Sendable (Int) -> Void) async throws -> URL {
        guard directory.isFileURL, components(release.version) != nil, release.size > 0,
              release.url.absoluteString == assetURL(release.version) else { throw URLError(.badURL) }
        let client = session(timeout: 600)
        defer { client.invalidateAndCancel() }
        let (bytes, response) = try await client.bytes(from: release.url)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        let destination = directory.appendingPathComponent(archive)
        try Data().write(to: destination, options: .withoutOverwriting)
        let file = try FileHandle(forWritingTo: destination)
        defer { try? file.close() }
        var chunk = Data(), received = 0, last = -1
        for try await byte in bytes {
            guard received < release.size else { throw URLError(.cannotDecodeContentData) }
            chunk.append(byte)
            received += 1
            if chunk.count == 65536 {
                try Task.checkCancellation()
                try file.write(contentsOf: chunk)
                chunk.removeAll(keepingCapacity: true)
                let percent = Int(Double(received) / Double(release.size) * 100)
                if percent > last { progress(received); last = percent }
            }
        }
        try file.write(contentsOf: chunk)
        try file.close()
        try Task.checkCancellation()
        progress(release.size)
        try verify(destination, against: release)
        return destination
    }
}
