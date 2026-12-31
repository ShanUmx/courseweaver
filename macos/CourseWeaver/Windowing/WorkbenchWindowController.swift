import AppKit
import UniformTypeIdentifiers
import WebKit

/// Native `NSWindow` subclass ensuring macOS tab bar `+` button always routes cleanly
/// through `WorkbenchWindowController.newWindowForTab(_:)`.
final class WorkbenchWindow: NSWindow {
    @objc override func newWindowForTab(_ sender: Any?) {
        if let wc = windowController as? WorkbenchWindowController {
            wc.newWindowForTab(sender)
        } else {
            WindowCoordinator.shared.createTab(inTabGroupOf: WindowCoordinator.shared.activeTab, filePath: nil, htmlContent: nil)
        }
    }
}

/// One native macOS `NSWindowController` per tab, following Apple's standard tabbed-window architecture
/// (`NSWindow.tabbingMode = .preferred` + `NSWindowTabGroup`).
///
/// Each tab owns its own `WKWebView` (full isolation of undo stack, notes, DOM, scroll, and zoom) and
/// its own loopback `LocalHTTPBridgeServer` for strict per-tab MCP targeting.
final class WorkbenchWindowController: NSWindowController,
    NSWindowDelegate,
    WKNavigationDelegate,
    WKUIDelegate,
    WKScriptMessageHandler,
    WKDownloadDelegate
{
    static let tabbingIdentifier = NSWindow.TabbingIdentifier("CourseWeaverWorkbench")

    let tabId: String
    var winNum: Int = 1
    var hostWinId: String = "w1-0000"

    private(set) var webView: CourseWeaverWebView!
    private var router: WebBridgeRouter!
    private var bridgeServer: LocalHTTPBridgeServer?
    let fileWatcher = FileWatcherService()

    var docTitle: String = "新标签页"
    var customTitle: String?
    var initialFile: String?
    var currentSavePath: String?
    var currentProjectPath: String?
    var lastSaveDir: String?
    var lastOpenDir: String?

    private var pendingOpenContent: String?
    private var pendingOpenName: String?
    private var pendingOpenPath: String?
    private var pendingOpenConfirm: Bool = false

    private(set) var isBridgeReady: Bool = false
    private(set) var isNavDone: Bool = false
    private(set) var isClosing: Bool = false
    var discardApproved: Bool = false
    var forceClose: Bool = false
    var tabExitPromptActive: Bool = false
    var windowExitPromptActive: Bool = false

    private var pendingMCPCalls: [String: (String) -> Void] = [:]
    private var queuedMCPPayloads: [String] = []
    private let mcpLock = NSLock()

    private var titleObservation: NSKeyValueObservation?
    private var tabGroupObservation: NSKeyValueObservation?
    private var tabGroupWindowsObservation: NSKeyValueObservation?
    private var activeDownloads: [ObjectIdentifier: URL] = [:]

    var isBridgeRunning: Bool { bridgeServer?.isRunning ?? false }
    var bridgePort: Int { bridgeServer?.port ?? 0 }

    var displayTitle: String {
        if let custom = customTitle?.trimmingCharacters(in: .whitespacesAndNewlines), !custom.isEmpty {
            return custom
        }
        return docTitle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "新标签页" : docTitle
    }

    init(tabId: String, initialFile: String? = nil, htmlContent: String? = nil, htmlTitle: String? = nil) {
        self.tabId = tabId
        self.initialFile = initialFile.map { URL(fileURLWithPath: $0).standardizedFileURL.path }

        if let initial = self.initialFile {
            self.docTitle = URL(fileURLWithPath: initial).lastPathComponent
        } else if let t = htmlTitle, !t.isEmpty {
            self.docTitle = t
        }

        if let content = htmlContent {
            self.pendingOpenContent = content
            self.pendingOpenName = htmlTitle ?? self.docTitle
            self.pendingOpenPath = self.initialFile ?? ""
            self.pendingOpenConfirm = false
        }

        let desktop = FileManager.default.urls(for: .desktopDirectory, in: .userDomainMask).first?.path ?? NSHomeDirectory()
        self.lastSaveDir = desktop
        self.lastOpenDir = desktop

        let screenFrame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let w = min(screenFrame.width - 40, max(1120, 1280))
        let h = min(screenFrame.height - 40, max(720, 820))
        let rect = NSRect(
            x: screenFrame.midX - w / 2,
            y: screenFrame.midY - h / 2,
            width: w,
            height: h
        )

        let window = WorkbenchWindow(
            contentRect: rect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.minSize = NSSize(width: 860, height: 560)
        window.appearance = NSAppearance(named: .aqua)
        window.titlebarSeparatorStyle = .line
        window.tabbingMode = .preferred
        window.tabbingIdentifier = Self.tabbingIdentifier
        window.collectionBehavior.insert(.fullScreenPrimary)
        window.isReleasedWhenClosed = false
        window.backgroundColor = NSColor(calibratedRed: 237/255, green: 241/255, blue: 239/255, alpha: 1)

        super.init(window: window)
        window.delegate = self

        let webRoot = Self.resolveWebRootURL()
        let config = CourseWeaverWebView.makeConfiguration(webRootURL: webRoot, messageHandler: self)
        let wv = CourseWeaverWebView(frame: window.contentView?.bounds ?? rect, configuration: config)
        wv.autoresizingMask = [.width, .height]
        wv.navigationDelegate = self
        wv.uiDelegate = self
        wv.allowsMagnification = false
        wv.onHTMLFilesDropped = { [weak self] urls in
            self?.handleDroppedHTMLFiles(urls)
        }
        self.webView = wv
        self.router = WebBridgeRouter(controller: self)

        window.contentView = wv

        // Observe WKWebView document title for native window & tab title synchronization.
        titleObservation = wv.observe(\.title, options: [.new]) { [weak self] webView, _ in
            guard let self = self else { return }
            self.updateTitleFromDocumentTitle(webView.title ?? "")
        }

        // Observe tabGroup & its windows array so dragging/reordering/tearing tabs updates winNum & ports/*.json immediately.
        let attachTabGroupWindowsObserver: (NSWindowTabGroup?) -> Void = { [weak self] tg in
            self?.tabGroupWindowsObservation?.invalidate()
            self?.tabGroupWindowsObservation = tg?.observe(\.windows, options: [.new]) { _, _ in
                DispatchQueue.main.async {
                    WindowCoordinator.shared.reconcileTabGroups()
                }
            }
        }
        attachTabGroupWindowsObserver(window.tabGroup)
        tabGroupObservation = window.observe(\.tabGroup, options: [.new]) { win, _ in
            DispatchQueue.main.async {
                attachTabGroupWindowsObserver(win.tabGroup)
                WindowCoordinator.shared.reconcileTabGroups()
            }
        }

        // Preload initial file bytes if specified
        if let filePath = self.initialFile, FileManager.default.fileExists(atPath: filePath) {
            if let data = try? Data(contentsOf: URL(fileURLWithPath: filePath)) {
                self.pendingOpenContent = HTMLDecoder.decode(data)
                self.pendingOpenName = URL(fileURLWithPath: filePath).lastPathComponent
                self.pendingOpenPath = filePath
                self.pendingOpenConfirm = false
                self.docTitle = URL(fileURLWithPath: filePath).lastPathComponent
                let dir = URL(fileURLWithPath: filePath).deletingLastPathComponent().path
                self.lastOpenDir = dir
                self.lastSaveDir = dir
                self.currentSavePath = filePath
                RecentFilesStore.shared.record(path: filePath)
            }
        }

        updateWindowAndTabTitles()
        startBridge(preferredPort: 17863)

        let version = (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "1.8.6"
        if let appURL = URL(string: "\(CourseWeaverWebView.schemeName)://\(CourseWeaverWebView.virtualHost)/app.html?v=\(version)") {
            wv.load(URLRequest(url: appURL))
        }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    deinit {
        titleObservation?.invalidate()
        tabGroupObservation?.invalidate()
        tabGroupWindowsObservation?.invalidate()
        fileWatcher.stop()
        stopBridge()
    }

    private static func resolveWebRootURL() -> URL {
        if let resURL = Bundle.main.resourceURL {
            let webDir = resURL.appendingPathComponent("web", isDirectory: true)
            if FileManager.default.fileExists(atPath: webDir.appendingPathComponent("app.html").path) {
                return webDir
            }
            if FileManager.default.fileExists(atPath: resURL.appendingPathComponent("app.html").path) {
                return resURL
            }
        }
        // Fallback during developer CLI runs
        return URL(fileURLWithPath: FileManager.default.currentDirectoryPath).appendingPathComponent("build", isDirectory: true)
    }

    // MARK: - Window & Tab Titles

    func updateWindowAndTabTitles() {
        let disp = displayTitle
        let winTitle = (disp == "新标签页" || disp == "HTML 工作台")
            ? "课件工作台 [窗口 \(winNum)]"
            : "\(disp) - 课件工作台 [窗口 \(winNum)]"

        if window?.title != winTitle {
            window?.title = winTitle
        }
        window?.tab.title = disp
        if let path = currentSavePath, !path.isEmpty {
            window?.representedFilename = path
        }
    }

    private func updateTitleFromDocumentTitle(_ rawTitle: String) {
        var clean = rawTitle.trimmingCharacters(in: .whitespacesAndNewlines)
        if let range = clean.range(of: " · 课件工作台") {
            clean = String(clean[..<range.lowerBound]).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        if clean.hasSuffix(" - 课件工作台") {
            clean = String(clean.dropLast(" - 课件工作台".count)).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        if clean == "HTML 工作台" || clean == "课件工作台" {
            clean = "新标签页"
        }

        let cleanIsGeneric = clean.isEmpty || clean == "新标签页"
        if cleanIsGeneric && !docTitle.isEmpty && docTitle != "新标签页" {
            if pendingOpenContent != nil || initialFile != nil { return }
        }
        docTitle = cleanIsGeneric ? "新标签页" : clean
        updateWindowAndTabTitles()
        writeRegistryFile()
    }

    func setCustomTitle(_ newName: String) {
        let trimmed = newName.trimmingCharacters(in: .whitespacesAndNewlines)
        customTitle = trimmed.isEmpty ? nil : trimmed
        updateWindowAndTabTitles()
        writeRegistryFile()
        let js = "window.__cwTabCustomTitle = \(JSONHelpers.serializeStringLiteral(customTitle ?? ""));"
        webView.evaluateJavaScript(js, completionHandler: nil)
    }

    func notifyHostIdentityToWeb() {
        let js = """
        window.__cwTabId = \(JSONHelpers.serializeStringLiteral(tabId));
        window.__cwWindowNum = \(winNum);
        try { if (window.__multiWindowApi && window.__multiWindowApi.refreshBadge) window.__multiWindowApi.refreshBadge(); } catch(e) {}
        """
        webView.evaluateJavaScript(js, completionHandler: nil)
    }

    // MARK: - Web Messaging

    func handleWebReady() {
        isBridgeReady = true
        flushPendingOpen()
        notifyHostIdentityToWeb()
        writeRegistryFile()
        flushQueuedMCPPayloads()
    }

    private func flushQueuedMCPPayloads() {
        guard isBridgeReady, !isClosing, !queuedMCPPayloads.isEmpty else { return }
        let queued = queuedMCPPayloads
        queuedMCPPayloads.removeAll()
        // Wait one micro-tick so wb_mcp_client.js (which loads right after wb_core.js in the same IIFE) has attached its listener.
        DispatchQueue.main.async { [weak self] in
            guard let self = self, !self.isClosing else { return }
            for payload in queued {
                self.postMessageToWeb(rawJSON: payload)
            }
        }
    }

    func openFileContent(path: String, confirmOverwrite: Bool) {
        let std = URL(fileURLWithPath: path).standardizedFileURL.path
        guard FileManager.default.fileExists(atPath: std),
              let data = try? Data(contentsOf: URL(fileURLWithPath: std)) else { return }
        let content = HTMLDecoder.decode(data)
        let name = URL(fileURLWithPath: std).lastPathComponent
        RecentFilesStore.shared.record(path: std)
        currentSavePath = std
        lastOpenDir = URL(fileURLWithPath: std).deletingLastPathComponent().path
        lastSaveDir = lastOpenDir
        docTitle = name
        updateWindowAndTabTitles()

        pendingOpenContent = content
        pendingOpenName = name
        pendingOpenPath = std
        pendingOpenConfirm = confirmOverwrite
        flushPendingOpen()
    }

    private func flushPendingOpen() {
        guard isBridgeReady, let content = pendingOpenContent else { return }
        let name = pendingOpenName ?? "untitled.html"
        let path = pendingOpenPath ?? ""
        let flag = pendingOpenConfirm
        pendingOpenContent = nil
        pendingOpenName = nil
        pendingOpenPath = nil
        postActionToWeb(action: "openHtml", name: name, flag: flag, kind: "", extra: path, content: content)
    }

    func postActionToWeb(action: String, name: String, flag: Bool, kind: String, extra: String, content: String? = nil) {
        var payload: [String: Any] = [
            "action": action,
            "name": name,
            "flag": flag,
            "kind": kind,
            "extra": extra
        ]
        if let content = content {
            payload["content"] = content
        }
        postMessageToWeb(rawJSON: JSONHelpers.serialize(payload))
    }

    func postMessageToWeb(rawJSON: String) {
        let dispatchBlock = { [weak self] in
            guard let self = self, !self.isClosing else { return }
            let js = "window.__cwHostDispatch && window.__cwHostDispatch(\(JSONHelpers.serializeStringLiteral(rawJSON)));"
            self.webView.evaluateJavaScript(js, completionHandler: nil)
        }
        if Thread.isMainThread {
            dispatchBlock()
        } else {
            DispatchQueue.main.async(execute: dispatchBlock)
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == CourseWeaverWebView.bridgeHandlerName, !isClosing else { return }
        router.handleRawMessage(message.body)
    }

    // MARK: - Finder Drop Handling

    private func handleDroppedHTMLFiles(_ urls: [URL]) {
        guard let first = urls.first else { return }
        openFileContent(path: first.path, confirmOverwrite: true)
        for extra in urls.dropFirst() {
            WindowCoordinator.shared.createTab(inTabGroupOf: self, filePath: extra.path, htmlContent: nil)
        }
    }

    // MARK: - File Watching (Web AI Loop)

    func startWatching(dir: String, ignorePath: String, extraDir: String) {
        fileWatcher.start(dir: dir, ignorePath: ignorePath, extraDir: extraDir) { [weak self] path, name, content in
            guard let self = self, !self.isClosing else { return }
            let payload: [String: Any] = [
                "action": "aiFileReturned",
                "path": path,
                "name": name,
                "content": content
            ]
            self.postMessageToWeb(rawJSON: JSONHelpers.serialize(payload))
        }
    }

    // MARK: - Per-Tab MCP HTTP Bridge

    @discardableResult
    func startBridge(preferredPort: Int = 17863) -> Bool {
        if let srv = bridgeServer, srv.isRunning { return true }
        let server = LocalHTTPBridgeServer(
            healthProvider: { [weak self] in
                guard let self = self else { return ["ok": false] }
                var result: [String: Any] = [:]
                let build = {
                    let isActive = (self.window?.tabGroup?.selectedWindow === self.window) || (self.window?.isKeyWindow ?? false)
                    result = [
                        "ok": true,
                        "app": "课件工作台",
                        "platform": "macos",
                        "bridge": true,
                        "port": self.bridgePort,
                        "windowId": self.tabId,
                        "tabId": self.tabId,
                        "winNum": self.winNum,
                        "hostWinId": self.hostWinId,
                        "isActiveTab": isActive,
                        "pid": Int(ProcessInfo.processInfo.processIdentifier),
                        "title": self.displayTitle
                    ]
                }
                if Thread.isMainThread { build() } else { DispatchQueue.main.sync(execute: build) }
                return result
            },
            execHandler: { [weak self] body, completion in
                self?.handleBridgeExec(body: body, completion: completion)
            },
            openHandler: { body, completion in
                DispatchQueue.main.async {
                    let filePath = (body["path"] as? String) ?? ""
                    WindowCoordinator.shared.openFromExternalCLI(filePath: filePath)
                    completion("{\"ok\":true}")
                }
            }
        )
        let ok = server.start(preferredPort: preferredPort)
        if ok {
            bridgeServer = server
            // Write legacy bridge_port.txt if absent
            let legacyPortFile = DataDirectoryStore.shared.mcpDirectory.appendingPathComponent("bridge_port.txt")
            if !FileManager.default.fileExists(atPath: legacyPortFile.path) {
                try? "\(server.port)".write(to: legacyPortFile, atomically: true, encoding: .utf8)
            }
            writeRegistryFile()
        }
        return ok
    }

    func stopBridge() {
        deleteRegistryFile()
        bridgeServer?.stop()
        bridgeServer = nil

        mcpLock.lock()
        let pending = pendingMCPCalls
        pendingMCPCalls.removeAll()
        mcpLock.unlock()
        for (_, cb) in pending {
            cb("{\"ok\":false,\"targetWindowClosed\":true,\"error\":\"目标标签页已关闭\"}")
        }
    }

    private var registryFileURL: URL {
        DataDirectoryStore.shared.mcpPortsDirectory.appendingPathComponent("\(tabId).json")
    }

    func writeRegistryFile() {
        guard isBridgeRunning, bridgePort > 0, !isClosing else { return }
        let dir = DataDirectoryStore.shared.mcpPortsDirectory
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)

        let groupWindows = window?.tabGroup?.windows ?? (window.map { [$0] } ?? [])
        let tabIndex = (window.flatMap { groupWindows.firstIndex(of: $0) } ?? 0) + 1
        let tabCount = max(1, groupWindows.count)
        let isActive = (window?.tabGroup?.selectedWindow === window) || (window?.isKeyWindow ?? false)
        let disp = displayTitle
        let winTitle = (disp == "新标签页") ? "课件工作台 [窗口 \(winNum)]" : "\(disp) - 课件工作台 [窗口 \(winNum)]"

        let df = DateFormatter()
        df.locale = Locale(identifier: "en_US_POSIX")
        df.dateFormat = "yyyy-MM-dd HH:mm:ss.SSS"

        let entry: [String: Any] = [
            "windowId": tabId,
            "tabId": tabId,
            "hostWinId": hostWinId,
            "winNum": winNum,
            "windowNum": "\(winNum)",
            "tabIndex": tabIndex,
            "tabCount": tabCount,
            "isActiveTab": isActive,
            "shortTag": "窗口 \(winNum)",
            "tabLabel": "窗口 \(winNum)·标签 \(tabIndex)",
            "pid": Int(ProcessInfo.processInfo.processIdentifier),
            "port": bridgePort,
            "title": winTitle,
            "fileName": disp,
            "customTitle": customTitle ?? "",
            "updatedAt": df.string(from: Date())
        ]
        try? JSONHelpers.writeTextAtomic(JSONHelpers.serialize(entry), to: registryFileURL.path)
    }

    func deleteRegistryFile() {
        let url = registryFileURL
        guard FileManager.default.fileExists(atPath: url.path) else { return }
        let myPid = Int(ProcessInfo.processInfo.processIdentifier)
        if let txt = try? String(contentsOf: url, encoding: .utf8),
           let dict = JSONHelpers.parseDict(txt),
           let pid = dict["pid"] as? Int,
           pid != myPid {
            return
        }
        try? FileManager.default.removeItem(at: url)
    }

    private func handleBridgeExec(body: [String: Any], completion: @escaping (String) -> Void) {
        let tool = (body["tool"] as? String) ?? ""
        let expectedWinId = (body["expectedWindowId"] as? String) ?? ""
        let args = body["args"] ?? [String: Any]()

        if isClosing {
            completion("{\"ok\":false,\"targetWindowClosed\":true,\"error\":\"目标标签页已被关闭，已拒绝执行以保护其他标签页。\"}")
            return
        }
        if !expectedWinId.isEmpty && expectedWinId != tabId {
            completion(JSONHelpers.serialize([
                "ok": false,
                "windowMismatch": true,
                "actualWindowId": tabId,
                "expectedWindowId": expectedWinId,
                "error": "请求指定的目标标签与当前标签不一致，已拒绝执行以防误改。"
            ]))
            return
        }

        if tool == "__exportForMerge" {
            DispatchQueue.main.async { [weak self] in
                self?.exportHTMLWithNotes { html, path in
                    let resp: [String: Any] = [
                        "ok": true,
                        "html": html,
                        "filePath": path,
                        "title": self?.displayTitle ?? "新标签页"
                    ]
                    completion(JSONHelpers.serialize(resp))
                }
            }
            return
        }

        if tool == "__closeAfterMerge" {
            completion("{\"ok\":true}")
            DispatchQueue.main.async { [weak self] in
                self?.closeTabImmediately()
            }
            return
        }

        if tool.caseInsensitiveCompare("activate_window") == .orderedSame ||
            tool.caseInsensitiveCompare("activate_target_window") == .orderedSame {
            DispatchQueue.main.async { [weak self] in
                self?.activateTabAndWindow()
            }
        }

        let callId = "mc" + UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(12)
        mcpLock.lock()
        pendingMCPCalls[callId] = completion
        mcpLock.unlock()

        // 120-second timeout guard
        DispatchQueue.global().asyncAfter(deadline: .now() + 120.0) { [weak self] in
            guard let self = self else { return }
            self.mcpLock.lock()
            let cb = self.pendingMCPCalls.removeValue(forKey: callId)
            self.mcpLock.unlock()
            cb?("{\"ok\":false,\"error\":\"目标标签页响应超时（可能正在弹窗或被阻塞）\"}")
        }

        DispatchQueue.main.async { [weak self] in
            guard let self = self, !self.isClosing else {
                self?.resolvePendingMCPCall(callId: callId, resultJSON: "{\"ok\":false,\"targetWindowClosed\":true,\"error\":\"目标标签页已关闭\"}")
                return
            }
            let payload: [String: Any] = [
                "action": "mcpExec",
                "callId": callId,
                "tool": tool,
                "args": args
            ]
            let rawPayload = JSONHelpers.serialize(payload)
            if self.isBridgeReady {
                self.postMessageToWeb(rawJSON: rawPayload)
            } else {
                self.queuedMCPPayloads.append(rawPayload)
            }
        }
    }

    func resolvePendingMCPCall(callId: String, resultJSON: String) {
        mcpLock.lock()
        let cb = pendingMCPCalls.removeValue(forKey: callId)
        mcpLock.unlock()
        cb?(resultJSON)
        DispatchQueue.main.async { [weak self] in
            self?.writeRegistryFile()
        }
    }

    func exportHTMLWithNotes(completion: @escaping (String, String) -> Void) {
        let script = """
        (function(){
          try {
            if (typeof finishText === 'function') finishText(true);
            var h = (typeof toHTML === 'function' && typeof model !== 'undefined' && model) ? toHTML(model) : '';
            if (window.__annoSyncOutput) { try { h = window.__annoSyncOutput(h); } catch(e){} }
            var p = (typeof knownSavePath === 'string') ? knownSavePath : '';
            return JSON.stringify({ html: h || '', path: p });
          } catch(e) { return JSON.stringify({ html: '', path: '' }); }
        })()
        """
        webView.evaluateJavaScript(script) { result, _ in
            if let s = result as? String, let d = JSONHelpers.parseDict(s) {
                completion((d["html"] as? String) ?? "", (d["path"] as? String) ?? "")
            } else {
                completion("", "")
            }
        }
    }

    // MARK: - Dirty Check & Close Lifecycle

    func checkIsDirty(completion: @escaping (Bool) -> Void) {
        guard !isClosing else { completion(false); return }
        let js = """
        (function(){
          try {
            if (typeof window.__desktopIsDirty === 'function') return !!window.__desktopIsDirty();
            if (typeof isDirty === 'function') return !!isDirty();
          } catch(e) {}
          return false;
        })()
        """
        webView.evaluateJavaScript(js) { result, _ in
            if let b = result as? Bool {
                completion(b)
            } else if let n = result as? NSNumber {
                completion(n.boolValue)
            } else {
                completion(false)
            }
        }
    }

    func requestCloseTab() {
        guard !isClosing else { return }
        checkIsDirty { [weak self] dirty in
            guard let self = self, !self.isClosing else { return }
            if dirty {
                self.tabExitPromptActive = true
                self.activateTabAndWindow()
                let js = "(function(){try{window.__cwExitPromptScope='tab';if(window.__showUnifiedExitDialog){window.__showUnifiedExitDialog();return 'ok'}}catch(e){}return 'no'})()"
                self.webView.evaluateJavaScript(js) { res, _ in
                    if let s = res as? String, s.contains("ok") { return }
                    self.tabExitPromptActive = false
                    self.showNativeCloseFallback(isAppQuit: false)
                }
            } else {
                self.closeTabImmediately()
            }
        }
    }

    func promptForWindowOrAppClose(completion: @escaping (_ cancelled: Bool) -> Void) {
        checkIsDirty { [weak self] dirty in
            guard let self = self, !self.isClosing else {
                completion(false)
                return
            }
            if !dirty {
                self.discardApproved = true
                completion(false)
                return
            }
            self.windowExitPromptActive = true
            self.activateTabAndWindow()
            self.pendingWindowExitCompletion = completion
            let js = "(function(){try{window.__cwExitPromptScope='window';if(window.__showUnifiedExitDialog){window.__showUnifiedExitDialog();return 'ok'}}catch(e){}return 'no'})()"
            self.webView.evaluateJavaScript(js) { res, _ in
                if let s = res as? String, s.contains("ok") { return }
                self.windowExitPromptActive = false
                self.showNativeCloseFallback(isAppQuit: true)
            }
        }
    }

    private var pendingWindowExitCompletion: ((Bool) -> Void)?

    func handleExitDecision(action: String, scope: String) {
        let isTabScope = (scope == "tab") || (tabExitPromptActive && !windowExitPromptActive)
        tabExitPromptActive = false
        windowExitPromptActive = false

        if isTabScope {
            if action == "cancel" {
                window?.makeFirstResponder(webView)
            } else {
                discardApproved = true
                closeTabImmediately()
            }
            return
        }

        let cb = pendingWindowExitCompletion
        pendingWindowExitCompletion = nil
        if action == "cancel" {
            window?.makeFirstResponder(webView)
            cb?(true)
        } else {
            discardApproved = true
            cb?(false)
        }
    }

    private func showNativeCloseFallback(isAppQuit: Bool) {
        let alert = NSAlert()
        alert.messageText = isAppQuit ? "退出课件工作台" : "关闭标签页"
        alert.informativeText = "当前标签页存在未保存的修改。是否放弃修改并关闭？"
        alert.alertStyle = .warning
        alert.addButton(withTitle: "放弃并关闭")
        alert.addButton(withTitle: "取消")
        let finish: (NSApplication.ModalResponse) -> Void = { [weak self] response in
            if response == .alertFirstButtonReturn {
                self?.handleExitDecision(action: "discard", scope: isAppQuit ? "window" : "tab")
            } else {
                self?.handleExitDecision(action: "cancel", scope: isAppQuit ? "window" : "tab")
            }
        }
        if let win = window, win.isVisible {
            alert.beginSheetModal(for: win, completionHandler: finish)
        } else {
            finish(alert.runModal())
        }
    }

    func closeTabImmediately() {
        guard !isClosing else { return }
        forceClose = true
        discardApproved = true
        window?.close()
    }

    func activateTabAndWindow() {
        if let win = window {
            if win.isMiniaturized { win.deminiaturize(nil) }
            win.tabGroup?.selectedWindow = win
            win.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
        }
    }

    // MARK: - NSWindowDelegate

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        if forceClose || discardApproved || isClosing {
            return true
        }
        requestCloseTab()
        return false
    }

    func windowWillClose(_ notification: Notification) {
        isClosing = true
        fileWatcher.stop()
        stopBridge()
        WindowCoordinator.shared.unregister(self)
    }

    func windowDidBecomeKey(_ notification: Notification) {
        WindowCoordinator.shared.reconcileTabGroups()
    }

    func windowDidBecomeMain(_ notification: Notification) {
        WindowCoordinator.shared.reconcileTabGroups()
    }

    // MARK: - WKNavigationDelegate

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }
        let scheme = (url.scheme ?? "").lowercased()
        if scheme == CourseWeaverWebView.schemeName || scheme == "about" || scheme == "data" || scheme == "blob" {
            if navigationAction.shouldPerformDownload {
                decisionHandler(.download)
            } else {
                decisionHandler(.allow)
            }
            return
        }
        // Only allow external sub-frame loads (like preview iframe CDN resources); block top-frame external navigation
        if let targetFrame = navigationAction.targetFrame, !targetFrame.isMainFrame {
            decisionHandler(.allow)
            return
        }
        if scheme == "http" || scheme == "https" {
            NSWorkspace.shared.open(url)
        }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        isNavDone = true
        flushPendingOpen()
        if !isBridgeRunning {
            startBridge(preferredPort: 17863)
        }
        writeRegistryFile()
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    // MARK: - WKDownloadDelegate

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.canCreateDirectories = true
        panel.title = "另存为"
        panel.nameFieldStringValue = suggestedFilename.isEmpty ? "edited.html" : suggestedFilename
        if let last = lastSaveDir, FileManager.default.fileExists(atPath: last) {
            panel.directoryURL = URL(fileURLWithPath: last)
        }
        let handleResult: (NSApplication.ModalResponse) -> Void = { [weak self] resp in
            if resp == .OK, let dest = panel.url {
                self?.lastSaveDir = dest.deletingLastPathComponent().path
                self?.activeDownloads[ObjectIdentifier(download)] = dest
                try? FileManager.default.removeItem(at: dest)
                completionHandler(dest)
            } else {
                completionHandler(nil)
            }
        }
        DispatchQueue.main.async { [weak self] in
            if let win = self?.window, win.isVisible {
                panel.beginSheetModal(for: win, completionHandler: handleResult)
            } else {
                panel.begin(completionHandler: handleResult)
            }
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        if let dest = activeDownloads.removeValue(forKey: ObjectIdentifier(download)) {
            postActionToWeb(action: "saveResult", name: "", flag: true, kind: "html", extra: dest.lastPathComponent)
        }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        activeDownloads.removeValue(forKey: ObjectIdentifier(download))
    }

    // MARK: - WKUIDelegate

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url, let scheme = url.scheme?.lowercased(), (scheme == "http" || scheme == "https") {
            NSWorkspace.shared.open(url)
        }
        return nil
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        let handleResult: (NSApplication.ModalResponse) -> Void = { resp in
            if resp == .OK {
                completionHandler(panel.urls)
            } else {
                completionHandler(nil)
            }
        }
        DispatchQueue.main.async { [weak self] in
            if let win = self?.window, win.isVisible {
                panel.beginSheetModal(for: win, completionHandler: handleResult)
            } else {
                panel.begin(completionHandler: handleResult)
            }
        }
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = "课件工作台"
        alert.informativeText = message
        alert.addButton(withTitle: "好")
        DispatchQueue.main.async { [weak self] in
            if let win = self?.window, win.isVisible {
                alert.beginSheetModal(for: win) { _ in completionHandler() }
            } else {
                alert.runModal()
                completionHandler()
            }
        }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = "课件工作台"
        alert.informativeText = message
        alert.addButton(withTitle: "确定")
        alert.addButton(withTitle: "取消")
        DispatchQueue.main.async { [weak self] in
            if let win = self?.window, win.isVisible {
                alert.beginSheetModal(for: win) { resp in
                    completionHandler(resp == .alertFirstButtonReturn)
                }
            } else {
                completionHandler(alert.runModal() == .alertFirstButtonReturn)
            }
        }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let alert = NSAlert()
        alert.messageText = prompt
        alert.addButton(withTitle: "确定")
        alert.addButton(withTitle: "取消")
        let input = NSTextField(frame: NSRect(x: 0, y: 0, width: 280, height: 24))
        input.stringValue = defaultText ?? ""
        alert.accessoryView = input
        DispatchQueue.main.async { [weak self] in
            if let win = self?.window, win.isVisible {
                alert.beginSheetModal(for: win) { resp in
                    completionHandler(resp == .alertFirstButtonReturn ? input.stringValue : nil)
                }
                input.selectText(nil)
            } else {
                completionHandler(alert.runModal() == .alertFirstButtonReturn ? input.stringValue : nil)
            }
        }
    }

    // MARK: - AppKit Menu / Responder Actions

    /// Invoked by macOS native Tab Bar `+` button and File → New Tab (`⌘T`).
    @objc override func newWindowForTab(_ sender: Any?) {
        _ = WindowCoordinator.shared.createTab(inTabGroupOf: self, filePath: nil, htmlContent: nil)
    }

    @objc func newBlankWindow(_ sender: Any?) {
        WindowCoordinator.shared.createIndependentWindow(filePath: nil, htmlContent: nil, htmlTitle: nil, cascadingFrom: window)
    }

    @objc func openDocumentAction(_ sender: Any?) {
        webView.evaluateJavaScript("document.getElementById('open')?.click();", completionHandler: nil)
    }

    @objc func saveDocumentAction(_ sender: Any?) {
        webView.evaluateJavaScript("typeof saveDocument === 'function' && saveDocument(false);", completionHandler: nil)
    }

    @objc func saveDocumentAsAction(_ sender: Any?) {
        webView.evaluateJavaScript("typeof saveDocument === 'function' && saveDocument(true);", completionHandler: nil)
    }

    @objc func exportCleanHTMLAction(_ sender: Any?) {
        webView.evaluateJavaScript("window.__proNotesApi && window.__proNotesApi.exportCleanProduct();", completionHandler: nil)
    }

    @objc func workbenchUndoAction(_ sender: Any?) {
        let js = """
        (function(){
          var ae = document.activeElement;
          var isTextField = ae && (ae.id === 'find' || ae.id === 'sourceCode' || (ae.closest && ae.closest('dialog[open]')));
          if (isTextField) { document.execCommand('undo'); return; }
          if (typeof window.doUndo === 'function') window.doUndo();
        })()
        """
        webView.evaluateJavaScript(js, completionHandler: nil)
    }

    @objc func workbenchRedoAction(_ sender: Any?) {
        let js = """
        (function(){
          var ae = document.activeElement;
          var isTextField = ae && (ae.id === 'find' || ae.id === 'sourceCode' || (ae.closest && ae.closest('dialog[open]')));
          if (isTextField) { document.execCommand('redo'); return; }
          if (typeof window.doRedo === 'function') window.doRedo();
        })()
        """
        webView.evaluateJavaScript(js, completionHandler: nil)
    }

    @objc func openSettingsAction(_ sender: Any?) {
        webView.evaluateJavaScript("window.__openSettings && window.__openSettings('mcp');", completionHandler: nil)
    }

    @objc func showHelpGuideAction(_ sender: Any?) {
        webView.evaluateJavaScript("document.getElementById('help')?.click();", completionHandler: nil)
    }

    @objc func toggleLeftSidebarAction(_ sender: Any?) {
        webView.evaluateJavaScript("window.toggleLeftPanelClean ? window.toggleLeftPanelClean() : document.getElementById('menu')?.click();", completionHandler: nil)
    }

    @objc func toggleRightSidebarAction(_ sender: Any?) {
        webView.evaluateJavaScript("window.toggleRightPanelClean ? window.toggleRightPanelClean() : document.getElementById('props')?.click();", completionHandler: nil)
    }

    @objc func zoomInAction(_ sender: Any?) {
        webView.evaluateJavaScript("document.getElementById('in')?.click();", completionHandler: nil)
    }

    @objc func zoomOutAction(_ sender: Any?) {
        webView.evaluateJavaScript("document.getElementById('out')?.click();", completionHandler: nil)
    }

    @objc func zoomFitAction(_ sender: Any?) {
        webView.evaluateJavaScript("document.getElementById('fit')?.click();", completionHandler: nil)
    }

    @objc func togglePreviewTheaterAction(_ sender: Any?) {
        webView.evaluateJavaScript("document.getElementById('run')?.click();", completionHandler: nil)
    }

    @objc func renameCurrentTabAction(_ sender: Any?) {
        let alert = NSAlert()
        alert.messageText = "重命名当前标签页"
        alert.informativeText = "仅修改标签页上显示的名称，不会修改磁盘上的原文件名。留空可恢复默认名称。"
        alert.addButton(withTitle: "确认")
        alert.addButton(withTitle: "取消")
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 300, height: 24))
        field.stringValue = displayTitle
        alert.accessoryView = field
        if let win = window {
            alert.beginSheetModal(for: win) { [weak self] resp in
                if resp == .alertFirstButtonReturn {
                    self?.setCustomTitle(field.stringValue)
                }
            }
            field.selectText(nil)
        } else if alert.runModal() == .alertFirstButtonReturn {
            setCustomTitle(field.stringValue)
        }
    }

    @objc func detachTabAction(_ sender: Any?) {
        WindowCoordinator.shared.detachTabToNewWindow(self)
    }

    @objc func closeWindowGroupAction(_ sender: Any?) {
        WindowCoordinator.shared.requestCloseWindowGroup(of: self)
    }

    @objc func selectTabByMenuTag(_ sender: NSMenuItem) {
        let idx = sender.tag
        WindowCoordinator.shared.switchTab(from: self, tabId: "", index: idx, relative: nil)
    }
}
