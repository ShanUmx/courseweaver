import AppKit
import Darwin

/// Entry point for CourseWeaver macOS.
/// Supports CLI file arguments (`CourseWeaver /path/to/deck.html`), `--new-window`, and
/// `CW_ALLOW_MULTI_INSTANCE=1` for automated test isolation.
private func parseArguments() -> (forceNewWindow: Bool, filePaths: [String]) {
    var forceNewWindow = ProcessInfo.processInfo.environment["CW_SINGLE_INSTANCE"] == "1"
    var files: [String] = []

    let args = Array(CommandLine.arguments.dropFirst())
    var skipNext = false
    for arg in args {
        if skipNext {
            skipNext = false
            continue
        }
        if arg == "--new-window" {
            forceNewWindow = true
            continue
        }
        // Ignore macOS LaunchServices / Xcode runtime flags
        if arg.hasPrefix("-psn_") { continue }
        if arg == "-NSDocumentRevisionsDebugMode" || arg == "-AppleLanguages" {
            skipNext = true
            continue
        }
        if arg.hasPrefix("-") { continue }

        let expanded = (arg as NSString).expandingTildeInPath
        let std = URL(fileURLWithPath: expanded).standardizedFileURL.path
        if FileManager.default.fileExists(atPath: std) {
            files.append(std)
        }
    }
    return (forceNewWindow, files)
}

/// If launched directly from CLI while another CourseWeaver instance is already running
/// (and neither `--new-window` nor `CW_ALLOW_MULTI_INSTANCE=1` is set), hand off the file to that
/// running instance via its local loopback bridge and exit cleanly.
private func tryHandoffToLiveInstance(filePaths: [String]) -> Bool {
    let portsDir = DataDirectoryStore.shared.mcpPortsDirectory
    guard let entries = try? FileManager.default.contentsOfDirectory(at: portsDir, includingPropertiesForKeys: nil) else {
        return false
    }
    let myPid = Int(ProcessInfo.processInfo.processIdentifier)
    for f in entries where f.pathExtension == "json" {
        guard let txt = try? String(contentsOf: f, encoding: .utf8),
              let d = JSONHelpers.parseDict(txt),
              let pid = d["pid"] as? Int, pid != myPid,
              kill(pid_t(pid), 0) == 0,
              let port = d["port"] as? Int, port > 0 else {
            continue
        }
        let targets = filePaths.isEmpty ? [""] : filePaths
        var handedOff = false
        for p in targets {
            let body = JSONHelpers.serialize(["path": p])
            if let resp = WindowCoordinator.httpPostSync(port: port, path: "/open", jsonBody: body, timeout: 2.0),
               resp.contains("\"ok\":true") {
                handedOff = true
            }
        }
        if handedOff { return true }
    }
    return false
}

let (forceNewWindow, initialFiles) = parseArguments()
let allowMultiInstance = ProcessInfo.processInfo.environment["CW_ALLOW_MULTI_INSTANCE"] == "1"

if !forceNewWindow && !allowMultiInstance && !initialFiles.isEmpty {
    if tryHandoffToLiveInstance(filePaths: initialFiles) {
        exit(0)
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = AppDelegate(initialFilePaths: initialFiles)
app.delegate = delegate
app.run()
