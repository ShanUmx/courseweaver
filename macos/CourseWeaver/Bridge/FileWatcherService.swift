import Foundation
import Darwin

/// Watches target export directory and `~/Downloads` for newly saved AI-revised HTML files.
/// Uses Apple's `DispatchSourceFileSystemObject` (kqueue `EVFILT_VNODE`) plus a light periodic
/// scan to reliably catch atomic rename writes across filesystems.
final class FileWatcherService {
    typealias FileReturnedCallback = (_ path: String, _ name: String, _ content: String) -> Void

    private let queue = DispatchQueue(label: "io.github.shanumx.courseweaver.filewatcher")
    private let fm = FileManager.default
    private var sources: [DispatchSourceFileSystemObject] = []
    private var pollTimer: DispatchSourceTimer?
    private var watchedDirs: [String] = []
    private var knownModTimes: [String: Date] = [:]
    private var pendingTimers: [String: DispatchWorkItem] = [:]
    private var ignorePath: String = ""
    private var onFileReturned: FileReturnedCallback?

    private(set) var currentWatchDir: String = ""

    deinit {
        stop()
    }

    func start(dir rawDir: String, ignorePath rawIgnore: String, extraDir rawExtra: String, callback: @escaping FileReturnedCallback) {
        stop()

        let downloadsPath = fm.urls(for: .downloadsDirectory, in: .userDomainMask).first?.path
            ?? (NSHomeDirectory() + "/Downloads")

        var dir = JSONHelpers.normalizeMacPath(rawDir)
        var extra = JSONHelpers.normalizeMacPath(rawExtra)
        if rawExtra == "__DOWNLOADS__" {
            extra = downloadsPath
            if dir.isEmpty { dir = downloadsPath }
        }
        if !dir.isEmpty && !fm.fileExists(atPath: dir) {
            try? fm.createDirectory(atPath: dir, withIntermediateDirectories: true)
        }

        queue.sync {
            self.currentWatchDir = dir
            self.ignorePath = rawIgnore.isEmpty ? "" : URL(fileURLWithPath: JSONHelpers.normalizeMacPath(rawIgnore)).standardizedFileURL.path
            self.onFileReturned = callback
            self.knownModTimes.removeAll()
            self.watchedDirs.removeAll()

            var dirsToWatch: [String] = []
            for candidate in [dir, extra] where !candidate.isEmpty {
                let std = URL(fileURLWithPath: candidate).standardizedFileURL.path
                var isDir: ObjCBool = false
                if self.fm.fileExists(atPath: std, isDirectory: &isDir), isDir.boolValue {
                    if !dirsToWatch.contains(std) {
                        dirsToWatch.append(std)
                    }
                }
            }
            self.watchedDirs = dirsToWatch

            // Record baseline of existing HTML files so only NEW / UPDATED files trigger notifications.
            for d in dirsToWatch {
                self.recordBaseline(in: d)
                self.installKqueueSource(for: d)
            }

            // Fallback timer (1.5s) ensures APFS atomic swaps or Finder drops never miss a write event.
            let timer = DispatchSource.makeTimerSource(queue: self.queue)
            timer.schedule(deadline: .now() + 1.5, repeating: 1.5)
            timer.setEventHandler { [weak self] in
                self?.scanAllWatchedDirs()
            }
            timer.resume()
            self.pollTimer = timer
        }
    }

    func stop() {
        queue.sync {
            self.pollTimer?.cancel()
            self.pollTimer = nil
            for src in self.sources {
                src.cancel()
            }
            self.sources.removeAll()
            for (_, item) in self.pendingTimers {
                item.cancel()
            }
            self.pendingTimers.removeAll()
            self.watchedDirs.removeAll()
            self.knownModTimes.removeAll()
            self.onFileReturned = nil
        }
    }

    private func installKqueueSource(for dirPath: String) {
        let fd = open(dirPath, O_EVTONLY)
        guard fd >= 0 else { return }
        let src = DispatchSource.makeFileSystemObjectSource(
            fileDescriptor: fd,
            eventMask: [.write, .rename, .extend],
            queue: queue
        )
        src.setEventHandler { [weak self] in
            self?.scanDirectory(dirPath)
        }
        src.setCancelHandler {
            close(fd)
        }
        src.resume()
        sources.append(src)
    }

    private func htmlFiles(in dirPath: String) -> [String] {
        guard let entries = try? fm.contentsOfDirectory(atPath: dirPath) else { return [] }
        return entries.compactMap { name in
            let lower = name.lowercased()
            guard lower.hasSuffix(".html") || lower.hasSuffix(".htm") else { return nil }
            return URL(fileURLWithPath: dirPath).appendingPathComponent(name).standardizedFileURL.path
        }
    }

    private func recordBaseline(in dirPath: String) {
        for full in htmlFiles(in: dirPath) {
            if let attrs = try? fm.attributesOfItem(atPath: full),
               let mdate = attrs[.modificationDate] as? Date {
                knownModTimes[full] = mdate
            }
        }
    }

    private func scanAllWatchedDirs() {
        for d in watchedDirs {
            scanDirectory(d)
        }
    }

    private func scanDirectory(_ dirPath: String) {
        for full in htmlFiles(in: dirPath) {
            let name = URL(fileURLWithPath: full).lastPathComponent
            let lower = name.lowercased()
            if name.hasPrefix("_AI任务_") || lower.contains("_ai_task_r") { continue }
            if name.hasPrefix("~$") || name.hasPrefix("._") || lower.contains(".tmp") || lower.hasSuffix(".crdownload") || lower.hasSuffix(".download") {
                continue
            }
            if !ignorePath.isEmpty && full == ignorePath { continue }

            guard let attrs = try? fm.attributesOfItem(atPath: full),
                  let mdate = attrs[.modificationDate] as? Date else { continue }

            if let prev = knownModTimes[full], mdate.timeIntervalSince(prev) < 2.0 {
                continue
            }
            knownModTimes[full] = mdate

            // Debounce by 1.2s so browser/AI downloads finish flushing before we read.
            pendingTimers[full]?.cancel()
            let work = DispatchWorkItem { [weak self] in
                guard let self = self else { return }
                self.pendingTimers.removeValue(forKey: full)
                let content = HTMLDecoder.readFileWithRetry(atPath: full, retries: 10, minLength: 30)
                guard !content.isEmpty, let cb = self.onFileReturned else { return }
                DispatchQueue.main.async {
                    cb(full, name, content)
                }
            }
            pendingTimers[full] = work
            queue.asyncAfter(deadline: .now() + 1.2, execute: work)
        }
    }
}
