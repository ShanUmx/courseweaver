import Foundation
import Darwin

/// Cross-process unique window number allocator (1..999) using POSIX `flock()` exclusive file locks.
/// Automatically released by the kernel if a process crashes or is killed.
final class WindowNumberAllocator {
    static let shared = WindowNumberAllocator()

    private let lock = NSLock()
    private var heldFDs: [Int: Int32] = [:]

    private init() {}

    func acquire() -> Int {
        lock.lock()
        defer { lock.unlock() }

        let dir = DataDirectoryStore.shared.windowLockDirectory
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)

        for n in 1...999 {
            if heldFDs[n] != nil { continue }
            let lockPath = dir.appendingPathComponent("winnum_\(n).lock").path
            let fd = open(lockPath, O_CREAT | O_RDWR, 0o644)
            if fd < 0 { continue }
            if flock(fd, LOCK_EX | LOCK_NB) == 0 {
                heldFDs[n] = fd
                return n
            } else {
                close(fd)
            }
        }
        return Int(ProcessInfo.processInfo.processIdentifier % 900) + 100
    }

    func release(_ n: Int) {
        lock.lock()
        defer { lock.unlock() }
        if let fd = heldFDs.removeValue(forKey: n) {
            flock(fd, LOCK_UN)
            close(fd)
        }
    }

    func releaseAll() {
        lock.lock()
        defer { lock.unlock() }
        for (_, fd) in heldFDs {
            flock(fd, LOCK_UN)
            close(fd)
        }
        heldFDs.removeAll()
    }
}
