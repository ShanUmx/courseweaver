import Foundation
import CryptoKit

/// Resolves local files, `file://` URLs, CSS stylesheets (with inner `url(...)`), and remote HTTP(S)
/// assets into inline `data:` URIs with disk caching under `<DataDir>/asset_cache/`.
final class AssetResolverService {
    static let shared = AssetResolverService()

    private let fm = FileManager.default
    private let cacheLock = NSLock()
    private var memoryCache: [String: String] = [:]

    private init() {}

    func resolveAssetsJSON(urls: [String], baseDir rawBaseDir: String) -> String {
        let baseDir = JSONHelpers.normalizeMacPath(rawBaseDir)
        var resultMap: [String: Any] = [:]

        for raw in urls {
            let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty || trimmed.lowercased().hasPrefix("data:") { continue }
            let u = trimmed.trimmingCharacters(in: CharacterSet(charactersIn: "\"'"))
            let lower = u.lowercased()
            let isCSS = lower.hasSuffix(".css") || lower.contains(".css?")

            let isRemote = lower.hasPrefix("http://") || lower.hasPrefix("https://")
            var localFullPath: String?

            if !isRemote {
                localFullPath = resolveLocalPath(u, baseDir: baseDir)
                guard let full = localFullPath, fm.fileExists(atPath: full) else {
                    resultMap[raw] = NSNull()
                    continue
                }
                if let attrs = try? fm.attributesOfItem(atPath: full),
                   let sz = attrs[.size] as? NSNumber,
                   let mdate = attrs[.modificationDate] as? Date {
                    let cacheKey = "\(full)|\(sz.int64Value)|\(Int64(mdate.timeIntervalSince1970 * 1000))"
                    cacheLock.lock()
                    let hit = memoryCache[cacheKey]
                    cacheLock.unlock()
                    if let hit = hit {
                        resultMap[raw] = hit
                        continue
                    }
                }
            }

            let (bytes, cacheKey) = loadBytes(u, baseDir: baseDir, localFullPath: localFullPath, isCSS: isCSS)
            guard let data = bytes, !data.isEmpty else {
                resultMap[raw] = NSNull()
                continue
            }

            let resolvedValue: String
            if isCSS {
                var cssText = HTMLDecoder.decode(data)
                let cssBaseDir = localFullPath.map { URL(fileURLWithPath: $0).deletingLastPathComponent().path } ?? baseDir
                cssText = rewriteCSSURLs(cssText, cssBaseDir: cssBaseDir)
                resolvedValue = cssText
            } else {
                let mime = mimeType(forPath: localFullPath ?? u, data: data)
                resolvedValue = "data:\(mime);base64,\(data.base64EncodedString())"
            }

            if let ck = cacheKey, ck.contains("|") {
                cacheLock.lock()
                if memoryCache.count > 600 { memoryCache.removeAll() }
                memoryCache[ck] = resolvedValue
                cacheLock.unlock()
            }
            resultMap[raw] = resolvedValue
        }

        return JSONHelpers.serialize([
            "ok": true,
            "map": resultMap
        ])
    }

    private func resolveLocalPath(_ u: String, baseDir: String) -> String? {
        var cleaned = u.removingPercentEncoding ?? u
        cleaned = cleaned.replacingOccurrences(of: "\\", with: "/")
        if cleaned.lowercased().hasPrefix("file://") {
            if let url = URL(string: u) ?? URL(string: cleaned) {
                return url.path
            }
        }
        if cleaned.hasPrefix("/") {
            return URL(fileURLWithPath: cleaned).standardizedFileURL.path
        }
        if !baseDir.isEmpty {
            return URL(fileURLWithPath: baseDir).appendingPathComponent(cleaned).standardizedFileURL.path
        }
        return nil
    }

    private func loadBytes(_ u: String, baseDir: String, localFullPath: String?, isCSS: Bool) -> (Data?, String?) {
        let lower = u.lowercased()
        if lower.hasPrefix("http://") || lower.hasPrefix("https://") {
            guard let url = URL(string: u) else { return (nil, nil) }
            let cacheDir = DataDirectoryStore.shared.subDirectory("asset_cache")
            let hashHex = SHA256.hash(data: Data(u.utf8)).prefix(10).map { String(format: "%02x", $0) }.joined()
            var ext = url.pathExtension.isEmpty ? "" : ("." + url.pathExtension)
            if ext.count > 6 { ext = "" }
            if isCSS { ext = ".css" }
            let cacheFile = cacheDir?.appendingPathComponent(hashHex + ext)

            if let cf = cacheFile, fm.fileExists(atPath: cf.path),
               let attrs = try? fm.attributesOfItem(atPath: cf.path),
               let mdate = attrs[.modificationDate] as? Date,
               Date().timeIntervalSince(mdate) < 7 * 86400,
               let cached = try? Data(contentsOf: cf) {
                return (cached, cf.path)
            }

            var req = URLRequest(url: url, timeoutInterval: 6.0)
            req.setValue("Mozilla/5.0 CourseWeaver", forHTTPHeaderField: "User-Agent")

            let sem = DispatchSemaphore(value: 0)
            var downloaded: Data?
            let task = URLSession.shared.dataTask(with: req) { data, _, _ in
                if let d = data, !d.isEmpty, d.count <= 60 * 1024 * 1024 {
                    downloaded = d
                }
                sem.signal()
            }
            task.resume()
            _ = sem.wait(timeout: .now() + 7.0)
            if let d = downloaded, let cf = cacheFile {
                try? d.write(to: cf, options: [.atomic])
            }
            return (downloaded, cacheFile?.path)
        }

        guard let full = localFullPath, fm.fileExists(atPath: full) else { return (nil, nil) }
        guard let attrs = try? fm.attributesOfItem(atPath: full),
              let sz = attrs[.size] as? NSNumber,
              sz.int64Value <= 80 * 1024 * 1024,
              let mdate = attrs[.modificationDate] as? Date else {
            return (nil, nil)
        }
        let ck = "\(full)|\(sz.int64Value)|\(Int64(mdate.timeIntervalSince1970 * 1000))"
        let data = try? Data(contentsOf: URL(fileURLWithPath: full))
        return (data, ck)
    }

    private func rewriteCSSURLs(_ css: String, cssBaseDir: String) -> String {
        guard let regex = try? NSRegularExpression(pattern: #"url\(\s*(['"]?)([^)'"]+)\1\s*\)"#, options: [.caseInsensitive]) else {
            return css
        }
        let ns = css as NSString
        let matches = regex.matches(in: css, range: NSRange(location: 0, length: ns.length))
        guard !matches.isEmpty else { return css }

        var result = css
        for match in matches.reversed() {
            let inner = ns.substring(with: match.range(at: 2)).trimmingCharacters(in: .whitespacesAndNewlines)
            let low = inner.lowercased()
            if low.hasPrefix("data:") || low.hasPrefix("#") || low.hasPrefix("http://") || low.hasPrefix("https://") {
                continue
            }
            guard let local = resolveLocalPath(inner, baseDir: cssBaseDir),
                  fm.fileExists(atPath: local),
                  let data = try? Data(contentsOf: URL(fileURLWithPath: local)),
                  data.count <= 20 * 1024 * 1024 else {
                continue
            }
            let mime = mimeType(forPath: local, data: data)
            let replacement = "url(\"data:\(mime);base64,\(data.base64EncodedString())\")"
            if let range = Range(match.range, in: result) {
                result.replaceSubrange(range, with: replacement)
            }
        }
        return result
    }

    private func mimeType(forPath path: String, data: Data) -> String {
        let ext = URL(fileURLWithPath: path).pathExtension.lowercased()
        switch ext {
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "gif": return "image/gif"
        case "webp": return "image/webp"
        case "svg": return "image/svg+xml"
        case "bmp": return "image/bmp"
        case "ico": return "image/x-icon"
        case "avif": return "image/avif"
        case "mp4": return "video/mp4"
        case "webm": return "video/webm"
        case "woff2": return "font/woff2"
        case "woff": return "font/woff"
        case "ttf": return "font/ttf"
        case "css": return "text/css"
        default: break
        }
        let b = [UInt8](data.prefix(8))
        if b.count >= 4 {
            if b[0] == 0x89 && b[1] == 0x50 { return "image/png" }
            if b[0] == 0xFF && b[1] == 0xD8 { return "image/jpeg" }
            if b[0] == 0x47 && b[1] == 0x49 { return "image/gif" }
            if b[0] == 0x52 && b[1] == 0x49 { return "image/webp" }
            if b[0] == 0x3C { return "image/svg+xml" }
        }
        return "image/png"
    }
}
