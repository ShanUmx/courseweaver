import AppKit

/// Coordinates all live `WorkbenchWindowController` tabs and maps each native macOS `NSWindowTabGroup`
/// (visual OS window) to a globally unique `winNum` via `WindowNumberAllocator`.
final class WindowCoordinator {
    static let shared = WindowCoordinator()

    private struct GroupInfo {
        let winNum: Int
        let hostWinId: String
    }

    private var controllers: [WorkbenchWindowController] = []
    private var groupMap: [ObjectIdentifier: GroupInfo] = [:]
    private var tabSerial: Int = 0
    private var isCheckingAppTermination = false

    private init() {}

    var allTabs: [WorkbenchWindowController] {
        controllers.filter { !$0.isClosing }
    }

    var activeTab: WorkbenchWindowController? {
        if let keyWin = NSApp.keyWindow, let wc = controller(for: keyWin) { return wc }
        if let mainWin = NSApp.mainWindow, let wc = controller(for: mainWin) { return wc }
        return allTabs.first
    }

    func controller(for window: NSWindow) -> WorkbenchWindowController? {
        controllers.first { $0.window === window }
    }

    func findTab(byId tabId: String) -> WorkbenchWindowController? {
        guard !tabId.isEmpty else { return nil }
        return allTabs.first { $0.tabId == tabId }
    }

    func firstTab(inWindowNumber winNum: Int) -> WorkbenchWindowController? {
        allTabs.first { $0.winNum == winNum }
    }

    private func nextTabId() -> String {
        tabSerial += 1
        let rand = UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(6).lowercased()
        return "t\(tabSerial)_\(rand)"
    }

    // MARK: - Creating Windows & Tabs

    @discardableResult
    func createIndependentWindow(
        filePath: String?,
        htmlContent: String?,
        htmlTitle: String? = nil,
        cascadingFrom sourceWindow: NSWindow? = nil
    ) -> WorkbenchWindowController {
        let wc = WorkbenchWindowController(
            tabId: nextTabId(),
            initialFile: filePath,
            htmlContent: htmlContent,
            htmlTitle: htmlTitle
        )
        controllers.append(wc)

        if let win = wc.window {
            // Temporarily disable automatic tabbing merge during creation so this truly opens a separate OS window
            let savedMode = win.tabbingMode
            win.tabbingMode = .disallowed
            if let src = sourceWindow {
                let f = src.frame
                var newOrigin = NSPoint(x: f.origin.x + 36, y: f.origin.y - 36)
                if let vis = (src.screen ?? NSScreen.main)?.visibleFrame {
                    if newOrigin.x + f.width > vis.maxX { newOrigin.x = max(vis.minX + 16, vis.maxX - f.width - 16) }
                    if newOrigin.y < vis.minY { newOrigin.y = min(vis.maxY - f.height - 16, vis.minY + 24) }
                }
                win.setFrame(NSRect(origin: newOrigin, size: f.size), display: false)
            }
            wc.showWindow(nil)
            win.makeKeyAndOrderFront(nil)
            win.tabbingMode = savedMode
            ensureTabBarVisible(for: win)
        }

        reconcileTabGroups()
        return wc
    }

    @discardableResult
    func createTab(
        inTabGroupOf host: WorkbenchWindowController?,
        filePath: String?,
        htmlContent: String?,
        htmlTitle: String? = nil
    ) -> WorkbenchWindowController {
        guard let targetHost = host ?? activeTab,
              let hostWin = targetHost.window,
              !targetHost.isClosing else {
            return createIndependentWindow(filePath: filePath, htmlContent: htmlContent, htmlTitle: htmlTitle)
        }

        let wc = WorkbenchWindowController(
            tabId: nextTabId(),
            initialFile: filePath,
            htmlContent: htmlContent,
            htmlTitle: htmlTitle
        )
        controllers.append(wc)

        if let newWin = wc.window {
            hostWin.addTabbedWindow(newWin, ordered: .above)
            newWin.makeKeyAndOrderFront(nil)
            ensureTabBarVisible(for: newWin)
        }

        reconcileTabGroups()
        return wc
    }

    private func ensureTabBarVisible(for window: NSWindow) {
        if let tg = window.tabGroup, !tg.isTabBarVisible {
            window.toggleTabBar(nil)
        }
    }

    // MARK: - Tab Detach / Move / Merge / Switch

    func detachTabToNewWindow(_ tab: WorkbenchWindowController) {
        guard let win = tab.window, !tab.isClosing else { return }
        if let count = win.tabGroup?.windows.count, count > 1 {
            win.moveTabToNewWindow(nil)
            win.makeKeyAndOrderFront(nil)
            ensureTabBarVisible(for: win)
            reconcileTabGroups()
        }
    }

    func moveTab(_ tab: WorkbenchWindowController, toWindowNumber targetWinNum: Int) -> Bool {
        guard let srcWin = tab.window, !tab.isClosing else { return false }
        guard let targetTab = firstTab(inWindowNumber: targetWinNum),
              let destWin = targetTab.window else {
            return false
        }
        if srcWin.tabGroup === destWin.tabGroup { return true }
        destWin.addTabbedWindow(srcWin, ordered: .above)
        srcWin.makeKeyAndOrderFront(nil)
        ensureTabBarVisible(for: srcWin)
        reconcileTabGroups()
        return true
    }

    func mergeWindow(fromWinNum: Int, into destTab: WorkbenchWindowController, completion: @escaping (Int) -> Void) {
        guard let destWin = destTab.window else {
            completion(0)
            return
        }

        // Case 1: Same-process tabs in that window group -> TRUE zero-reload native AppKit tab reparent!
        let sameProcSources = allTabs.filter { $0.winNum == fromWinNum && $0.window?.tabGroup !== destWin.tabGroup }
        if !sameProcSources.isEmpty {
            var count = 0
            for src in sameProcSources {
                if let w = src.window {
                    destWin.addTabbedWindow(w, ordered: .above)
                    count += 1
                }
            }
            if let lastWin = sameProcSources.last?.window {
                lastWin.makeKeyAndOrderFront(nil)
            }
            ensureTabBarVisible(for: destWin)
            reconcileTabGroups()
            completion(count)
            return
        }

        // Case 2: Cross-process window via ports/*.json registry
        DispatchQueue.global(qos: .userInitiated).async {
            let portsDir = DataDirectoryStore.shared.mcpPortsDirectory
            guard let files = try? FileManager.default.contentsOfDirectory(at: portsDir, includingPropertiesForKeys: nil) else {
                DispatchQueue.main.async { completion(0) }
                return
            }
            let myPid = Int(ProcessInfo.processInfo.processIdentifier)
            var targets: [(port: Int, windowId: String, title: String)] = []
            for f in files where f.pathExtension == "json" {
                guard let txt = try? String(contentsOf: f, encoding: .utf8),
                      let d = JSONHelpers.parseDict(txt),
                      let wn = d["winNum"] as? Int, wn == fromWinNum,
                      let pid = d["pid"] as? Int, pid != myPid,
                      let port = d["port"] as? Int, port > 0,
                      let wid = d["windowId"] as? String else { continue }
                if kill(pid_t(pid), 0) != 0 { continue }
                let title = (d["fileName"] as? String) ?? "新标签页"
                targets.append((port, wid, title))
            }

            if targets.isEmpty {
                DispatchQueue.main.async { completion(0) }
                return
            }

            var merged = 0
            for t in targets {
                let reqBody = JSONHelpers.serialize([
                    "tool": "__exportForMerge",
                    "args": [String: Any](),
                    "expectedWindowId": t.windowId
                ])
                guard let respStr = Self.httpPostSync(port: t.port, path: "/exec", jsonBody: reqBody, timeout: 15),
                      let resp = JSONHelpers.parseDict(respStr),
                      let html = resp["html"] as? String,
                      !html.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                    continue
                }
                let fpath = (resp["filePath"] as? String) ?? ""
                let sem = DispatchSemaphore(value: 0)
                DispatchQueue.main.async {
                    let nt = self.createTab(inTabGroupOf: destTab, filePath: nil, htmlContent: html, htmlTitle: t.title)
                    if !fpath.isEmpty { nt.currentSavePath = fpath }
                    sem.signal()
                }
                sem.wait()

                let closeBody = JSONHelpers.serialize([
                    "tool": "__closeAfterMerge",
                    "args": [String: Any](),
                    "expectedWindowId": t.windowId
                ])
                _ = Self.httpPostSync(port: t.port, path: "/exec", jsonBody: closeBody, timeout: 8)
                merged += 1
            }

            DispatchQueue.main.async {
                self.reconcileTabGroups()
                completion(merged)
            }
        }
    }

    func switchTab(from source: WorkbenchWindowController, tabId: String, index: Int, relative: Int?) {
        if !tabId.isEmpty, let target = findTab(byId: tabId) {
            target.activateTabAndWindow()
            return
        }
        guard let win = source.window, let tg = win.tabGroup else { return }
        let wins = tg.windows
        guard !wins.isEmpty else { return }

        if let rel = relative, rel != 0 {
            let curIdx = wins.firstIndex(of: win) ?? 0
            let nextIdx = (curIdx + rel + wins.count) % wins.count
            tg.selectedWindow = wins[nextIdx]
            wins[nextIdx].makeKeyAndOrderFront(nil)
            reconcileTabGroups()
            return
        }
        if index >= 0 && index < wins.count {
            tg.selectedWindow = wins[index]
            wins[index].makeKeyAndOrderFront(nil)
            reconcileTabGroups()
        }
    }

    func listLiveWindowsJSON(excluding current: WorkbenchWindowController) -> String {
        reconcileTabGroups()
        var items: [[String: Any]] = []
        var seenWinNums = Set<Int>()
        seenWinNums.insert(current.winNum)

        // Same-process visual window groups
        for tab in allTabs {
            if seenWinNums.contains(tab.winNum) { continue }
            seenWinNums.insert(tab.winNum)
            let title = tab.window?.tabGroup?.selectedWindow?.title ?? tab.window?.title ?? tab.displayTitle
            items.append([
                "winNum": tab.winNum,
                "pid": Int(ProcessInfo.processInfo.processIdentifier),
                "title": title,
                "sameProcess": true
            ])
        }

        // Cross-process windows from ports/*.json
        let portsDir = DataDirectoryStore.shared.mcpPortsDirectory
        if let files = try? FileManager.default.contentsOfDirectory(at: portsDir, includingPropertiesForKeys: nil) {
            for f in files where f.pathExtension == "json" {
                guard let txt = try? String(contentsOf: f, encoding: .utf8),
                      let d = JSONHelpers.parseDict(txt),
                      let wn = d["winNum"] as? Int,
                      !seenWinNums.contains(wn),
                      let pid = d["pid"] as? Int,
                      kill(pid_t(pid), 0) == 0 else { continue }
                seenWinNums.insert(wn)
                items.append([
                    "winNum": wn,
                    "pid": pid,
                    "title": (d["title"] as? String) ?? "窗口 \(wn)",
                    "sameProcess": false
                ])
            }
        }

        items.sort { (($0["winNum"] as? Int) ?? 0) < (($1["winNum"] as? Int) ?? 0) }
        return JSONHelpers.serialize([
            "ok": true,
            "windows": items,
            "selfWinNum": current.winNum
        ])
    }

    // MARK: - Group Reconciliation & Window Number Assignment

    func reconcileTabGroups() {
        let live = allTabs
        var activeGroupIDs = Set<ObjectIdentifier>()

        for tab in live {
            guard let win = tab.window else { continue }
            let key: ObjectIdentifier
            if let tg = win.tabGroup {
                key = ObjectIdentifier(tg)
            } else {
                key = ObjectIdentifier(win)
            }
            activeGroupIDs.insert(key)

            let info: GroupInfo
            if let existing = groupMap[key] {
                info = existing
            } else {
                let n = WindowNumberAllocator.shared.acquire()
                let suffix = UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(4).lowercased()
                let created = GroupInfo(winNum: n, hostWinId: "w\(n)-\(suffix)")
                groupMap[key] = created
                info = created
            }

            let changed = (tab.winNum != info.winNum || tab.hostWinId != info.hostWinId)
            tab.winNum = info.winNum
            tab.hostWinId = info.hostWinId
            tab.updateWindowAndTabTitles()
            if changed {
                tab.notifyHostIdentityToWeb()
            }
            tab.writeRegistryFile()
        }

        // Release window numbers of closed or merged-away tab groups
        let staleKeys = groupMap.keys.filter { !activeGroupIDs.contains($0) }
        for k in staleKeys {
            if let removed = groupMap.removeValue(forKey: k) {
                WindowNumberAllocator.shared.release(removed.winNum)
            }
        }
    }

    func unregister(_ controller: WorkbenchWindowController) {
        controllers.removeAll { $0 === controller }
        reconcileTabGroups()
    }

    // MARK: - External File Opening (Finder / Dock / CLI)

    func openURLsFromFinder(_ urls: [URL]) {
        let htmlPaths = urls.filter { $0.isFileURL }.map { $0.standardizedFileURL.path }
        guard !htmlPaths.isEmpty else { return }

        let existing = allTabs
        if existing.isEmpty {
            let first = createIndependentWindow(filePath: htmlPaths[0], htmlContent: nil)
            for p in htmlPaths.dropFirst() {
                createTab(inTabGroupOf: first, filePath: p, htmlContent: nil)
            }
            NSApp.activate(ignoringOtherApps: true)
            return
        }

        // If the only open tab is a clean untouched home screen, open the first file in it directly.
        if existing.count == 1,
           let only = existing.first,
           only.initialFile == nil,
           only.currentSavePath == nil,
           only.docTitle == "新标签页" {
            only.openFileContent(path: htmlPaths[0], confirmOverwrite: false)
            only.activateTabAndWindow()
            for p in htmlPaths.dropFirst() {
                createTab(inTabGroupOf: only, filePath: p, htmlContent: nil)
            }
            return
        }

        let host = activeTab ?? existing.first
        for p in htmlPaths {
            let tab = createTab(inTabGroupOf: host, filePath: p, htmlContent: nil)
            tab.activateTabAndWindow()
        }
    }

    func openFromExternalCLI(filePath: String) {
        let trimmed = filePath.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty && FileManager.default.fileExists(atPath: trimmed) {
            openURLsFromFinder([URL(fileURLWithPath: trimmed)])
        } else {
            let tab = createTab(inTabGroupOf: activeTab, filePath: nil, htmlContent: nil)
            tab.activateTabAndWindow()
        }
    }

    // MARK: - Close Window Group / App Termination Flow

    func requestCloseWindowGroup(of controller: WorkbenchWindowController) {
        guard let tg = controller.window?.tabGroup else {
            controller.requestCloseTab()
            return
        }
        let groupTabs = tg.windows.compactMap { self.controller(for: $0) }.filter { !$0.isClosing }
        closeTabsSequentially(groupTabs) { _ in }
    }

    func beginAppTerminationCheck(completion: @escaping (_ shouldTerminate: Bool) -> Void) {
        if isCheckingAppTermination { return }
        isCheckingAppTermination = true
        let snapshot = allTabs
        closeTabsSequentially(snapshot) { [weak self] allClosedOrApproved in
            self?.isCheckingAppTermination = false
            completion(allClosedOrApproved)
        }
    }

    private func closeTabsSequentially(_ tabs: [WorkbenchWindowController], completion: @escaping (_ completed: Bool) -> Void) {
        var remaining = tabs.filter { !$0.isClosing && !$0.discardApproved }
        func next() {
            guard !remaining.isEmpty else {
                // Close all approved tabs cleanly
                for tab in tabs where !tab.isClosing {
                    tab.closeTabImmediately()
                }
                completion(true)
                return
            }
            let current = remaining.removeFirst()
            current.promptForWindowOrAppClose { cancelled in
                if cancelled {
                    completion(false)
                } else {
                    next()
                }
            }
        }
        next()
    }

    // MARK: - Sync Loopback HTTP Helper

    static func httpPostSync(port: Int, path: String, jsonBody: String, timeout: TimeInterval) -> String? {
        guard let url = URL(string: "http://127.0.0.1:\(port)\(path)") else { return nil }
        var req = URLRequest(url: url, timeoutInterval: timeout)
        req.httpMethod = "POST"
        req.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
        req.httpBody = Data(jsonBody.utf8)

        let sem = DispatchSemaphore(value: 0)
        var out: String?
        let task = URLSession.shared.dataTask(with: req) { data, _, _ in
            if let data = data {
                out = String(decoding: data, as: UTF8.self)
            }
            sem.signal()
        }
        task.resume()
        _ = sem.wait(timeout: .now() + timeout + 1.0)
        return out
    }
}
