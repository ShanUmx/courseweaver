import Foundation

/// Persists the Word-style "最近打开" (Recent Files) list (up to 20 entries) under DataDirectoryStore.
final class RecentFilesStore {
    static let shared = RecentFilesStore()

    private let lock = NSLock()
    private let fm = FileManager.default
    private let dateFormatter: DateFormatter = {
        let df = DateFormatter()
        df.locale = Locale(identifier: "en_US_POSIX")
        df.dateFormat = "yyyy-MM-dd HH:mm"
        return df
    }()

    private init() {}

    private var storeURL: URL? {
        guard let root = DataDirectoryStore.shared.getDataDir() else { return nil }
        return URL(fileURLWithPath: root, isDirectory: true).appendingPathComponent("recent_files.json")
    }

    private func readListUnlocked() -> [[String: Any]] {
        guard let url = storeURL,
              let data = try? Data(contentsOf: url),
              let arr = (try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]] else {
            return []
        }
        return arr
    }

    private func writeListUnlocked(_ list: [[String: Any]]) {
        guard let url = storeURL else { return }
        try? fm.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        let json = JSONHelpers.serialize(list)
        try? json.write(to: url, atomically: true, encoding: .utf8)
    }

    func record(path rawPath: String) {
        let path = JSONHelpers.normalizeMacPath(rawPath)
        guard !path.isEmpty, fm.fileExists(atPath: path) else { return }
        let full = URL(fileURLWithPath: path).standardizedFileURL.path

        lock.lock()
        defer { lock.unlock() }
        var list = readListUnlocked()
        list.removeAll { item in
            let existing = (item["path"] as? String) ?? ""
            return existing == full
        }
        let entry: [String: Any] = [
            "path": full,
            "name": URL(fileURLWithPath: full).lastPathComponent,
            "lastOpened": dateFormatter.string(from: Date())
        ]
        list.insert(entry, at: 0)
        if list.count > 20 {
            list = Array(list.prefix(20))
        }
        writeListUnlocked(list)
    }

    func listJSON() -> String {
        lock.lock()
        var list = readListUnlocked()
        lock.unlock()

        for i in 0..<list.count {
            let p = (list[i]["path"] as? String) ?? ""
            list[i]["exists"] = !p.isEmpty && fm.fileExists(atPath: p)
        }
        return JSONHelpers.serialize(list)
    }

    func remove(path rawPath: String) {
        let path = JSONHelpers.normalizeMacPath(rawPath)
        guard !path.isEmpty else { return }

        lock.lock()
        defer { lock.unlock() }
        var list = readListUnlocked()
        list.removeAll { item in
            ((item["path"] as? String) ?? "") == path
        }
        writeListUnlocked(list)
    }

    func clear() {
        lock.lock()
        defer { lock.unlock() }
        writeListUnlocked([])
    }

    func openFileJSON(path rawPath: String) -> String {
        let path = JSONHelpers.normalizeMacPath(rawPath)
        guard !path.isEmpty, fm.fileExists(atPath: path) else {
            return JSONHelpers.serialize([
                "ok": false,
                "error": "文件不存在或已被移动",
                "name": path.isEmpty ? "" : URL(fileURLWithPath: path).lastPathComponent
            ])
        }
        let full = URL(fileURLWithPath: path).standardizedFileURL.path
        let content = HTMLDecoder.readFileWithRetry(atPath: full, retries: 5)
        record(path: full)
        return JSONHelpers.serialize([
            "ok": true,
            "name": URL(fileURLWithPath: full).lastPathComponent,
            "path": full,
            "content": content
        ])
    }
}
