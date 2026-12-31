import Foundation

/// Atomic autosave draft storage per document key (under `<DataDir>/autosaves/`).
final class AutosaveStore {
    static let shared = AutosaveStore()

    private let lock = NSLock()
    private let fm = FileManager.default

    private init() {}

    private func fileURL(forKey key: String) -> URL? {
        guard let dir = DataDirectoryStore.shared.subDirectory("autosaves") else { return nil }
        let safe = key.replacingOccurrences(of: #"[^a-zA-Z0-9_\-]"#, with: "_", options: .regularExpression)
        let clipped = String((safe.isEmpty ? "default" : safe).prefix(80))
        return dir.appendingPathComponent(clipped + ".json")
    }

    func write(key: String, payloadJSON: String) -> String {
        lock.lock()
        defer { lock.unlock() }
        guard let url = fileURL(forKey: key) else { return "" }
        do {
            try payloadJSON.write(to: url, atomically: true, encoding: .utf8)
            return url.path
        } catch {
            return ""
        }
    }

    func read(key: String) -> String? {
        lock.lock()
        defer { lock.unlock() }
        guard let url = fileURL(forKey: key), fm.fileExists(atPath: url.path) else { return nil }
        return try? String(contentsOf: url, encoding: .utf8)
    }

    func clear(key: String) {
        lock.lock()
        defer { lock.unlock() }
        guard let url = fileURL(forKey: key), fm.fileExists(atPath: url.path) else { return }
        try? fm.removeItem(at: url)
    }
}
