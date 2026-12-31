import Foundation

/// Apple-standard data & runtime directory manager.
///
/// Unlike the Windows single-EXE layout (which extracted runtime files next to the EXE),
/// macOS `.app` bundles are read-only and code-signed. All writable runtime state lives under:
///   - Application Support: `~/Library/Application Support/CourseWeaver/`
///     - `mcp/courseware_workbench_mcp.js`  (synced from bundle on every launch)
///     - `mcp/ports/<tabId>.json`           (per-tab MCP HTTP bridge registry)
///     - `mcp/winnum_locks/winnum_<N>.lock` (flock-based window numbering)
///     - `data_dir.txt`                     (user preference: path, `DEFAULT`, or `NONE`)
///     - `Data/`                            (default autosaves, recent_files.json, asset_cache)
///   - Caches: `~/Library/Caches/<bundle-id>/`
///   - Temporary: `NSTemporaryDirectory()/CourseWeaver_*`
final class DataDirectoryStore {
    static let shared = DataDirectoryStore()

    private let fm = FileManager.default
    private let lock = NSLock()
    private var cachedDir: String?
    private var loaded = false

    private init() {
        ensureBaseDirectories()
    }

    var appSupportRoot: URL {
        let base = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library/Application Support")
        return base.appendingPathComponent("CourseWeaver", isDirectory: true)
    }

    var defaultDataRoot: URL {
        appSupportRoot.appendingPathComponent("Data", isDirectory: true)
    }

    var mcpDirectory: URL {
        appSupportRoot.appendingPathComponent("mcp", isDirectory: true)
    }

    var mcpPortsDirectory: URL {
        mcpDirectory.appendingPathComponent("ports", isDirectory: true)
    }

    var windowLockDirectory: URL {
        mcpDirectory.appendingPathComponent("winnum_locks", isDirectory: true)
    }

    var deployedMCPScriptURL: URL {
        mcpDirectory.appendingPathComponent("courseware_workbench_mcp.js", isDirectory: false)
    }

    var pointerFileURL: URL {
        appSupportRoot.appendingPathComponent("data_dir.txt", isDirectory: false)
    }

    var cachesRoot: URL {
        let base = fm.urls(for: .cachesDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library/Caches")
        let bid = Bundle.main.bundleIdentifier ?? "io.github.shanumx.courseweaver"
        return base.appendingPathComponent(bid, isDirectory: true)
    }

    var transferTempDir: URL {
        fm.temporaryDirectory.appendingPathComponent("CW_TabTransfer", isDirectory: true)
    }

    private func ensureBaseDirectories() {
        try? fm.createDirectory(at: appSupportRoot, withIntermediateDirectories: true)
        try? fm.createDirectory(at: mcpDirectory, withIntermediateDirectories: true)
        try? fm.createDirectory(at: mcpPortsDirectory, withIntermediateDirectories: true)
        try? fm.createDirectory(at: windowLockDirectory, withIntermediateDirectories: true)
        try? fm.createDirectory(at: cachesRoot, withIntermediateDirectories: true)
    }

    /// On macOS, default storage is immediately active in Application Support so no Windows C:-drive nag is needed.
    func hasAsked() -> Bool {
        return true
    }

    /// Returns the active writable data directory path, or `nil` if the user explicitly chose "暂不保存缓存" (`NONE`).
    func getDataDir() -> String? {
        lock.lock()
        defer { lock.unlock() }
        if loaded { return cachedDir }
        loaded = true

        if fm.fileExists(atPath: pointerFileURL.path),
           let raw = try? String(contentsOf: pointerFileURL, encoding: .utf8) {
            let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.caseInsensitiveCompare("NONE") == .orderedSame {
                cachedDir = nil
                return nil
            }
            if !trimmed.isEmpty && trimmed.caseInsensitiveCompare("DEFAULT") != .orderedSame {
                let expanded = (trimmed as NSString).expandingTildeInPath
                var isDir: ObjCBool = false
                if fm.fileExists(atPath: expanded, isDirectory: &isDir), isDir.boolValue {
                    cachedDir = expanded
                    return cachedDir
                }
            }
        }

        // Apple standard default: ~/Library/Application Support/CourseWeaver/Data
        try? fm.createDirectory(at: defaultDataRoot, withIntermediateDirectories: true)
        cachedDir = defaultDataRoot.path
        return cachedDir
    }

    @discardableResult
    func setDataDir(_ newDir: String?) throws -> String? {
        lock.lock()
        defer { lock.unlock() }

        let content: String
        if let raw = newDir?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty {
            let expanded = (raw as NSString).expandingTildeInPath
            let standardized = URL(fileURLWithPath: expanded).standardizedFileURL.path
            try fm.createDirectory(atPath: standardized, withIntermediateDirectories: true)
            cachedDir = standardized
            loaded = true
            content = standardized
        } else {
            cachedDir = nil
            loaded = true
            content = "NONE"
        }

        try fm.createDirectory(at: appSupportRoot, withIntermediateDirectories: true)
        try content.write(to: pointerFileURL, atomically: true, encoding: .utf8)
        return cachedDir
    }

    func subDirectory(_ name: String) -> URL? {
        guard let root = getDataDir() else { return nil }
        let url = URL(fileURLWithPath: root, isDirectory: true).appendingPathComponent(name, isDirectory: true)
        try? fm.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    /// Deploy bundled `mcp/courseware_workbench_mcp.js` into Application Support on every startup
    /// so AI clients always reference a stable, writable MCP folder alongside `ports/`.
    func syncBundledMCPScript() {
        ensureBaseDirectories()
        guard let bundledURL = Bundle.main.url(forResource: "courseware_workbench_mcp", withExtension: "js", subdirectory: "mcp")
            ?? Bundle.main.url(forResource: "courseware_workbench_mcp", withExtension: "js") else {
            return
        }
        guard let srcData = try? Data(contentsOf: bundledURL) else { return }
        let dstURL = deployedMCPScriptURL
        if let existing = try? Data(contentsOf: dstURL), existing == srcData {
            return
        }
        do {
            try srcData.write(to: dstURL, options: [.atomic])
            try? fm.setAttributes([.posixPermissions: 0o755], ofItemAtPath: dstURL.path)
        } catch {
            NSLog("[CourseWeaver] Failed to sync MCP script: %@", error.localizedDescription)
        }
    }

    /// Mounted volumes for storage selection UI.
    func availableVolumes() -> [String] {
        var result: [String] = []
        if let urls = fm.mountedVolumeURLs(includingResourceValuesForKeys: [.volumeIsReadOnlyKey, .volumeIsBrowsableKey], options: [.skipHiddenVolumes]) {
            for url in urls {
                let vals = try? url.resourceValues(forKeys: [.volumeIsReadOnlyKey])
                if vals?.volumeIsReadOnly == true { continue }
                if url.path != "/" {
                    result.append(url.path)
                }
            }
        }
        return result
    }
}
