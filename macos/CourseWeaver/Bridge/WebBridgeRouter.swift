import AppKit
import UniformTypeIdentifiers
import WebKit

/// Handles all 52 frontend JS <-> Swift native bridge messages for a `WorkbenchWindowController`.
final class WebBridgeRouter {
    private unowned let controller: WorkbenchWindowController
    private var saveDialogOpen = false

    init(controller: WorkbenchWindowController) {
        self.controller = controller
    }

    func handleRawMessage(_ rawBody: Any) {
        let jsonText: String
        if let str = rawBody as? String {
            jsonText = str
        } else if JSONSerialization.isValidJSONObject(rawBody) {
            jsonText = JSONHelpers.serialize(rawBody)
        } else {
            return
        }

        guard let msg = JSONHelpers.parseDict(jsonText),
              let type = msg["type"] as? String else {
            return
        }
        let reqId = (msg["reqId"] as? String) ?? ""

        switch type {
        case "webReady":
            controller.handleWebReady()

        case "saveReq":
            let suggested = (msg["name"] as? String) ?? "untitled.html"
            let kind = (msg["kind"] as? String) ?? "save"
            let content = (msg["content"] as? String) ?? ""
            let knownPath = (msg["knownPath"] as? String) ?? ""
            nativeSaveHTMLAsync(suggestedName: suggested, kind: kind, content: content, knownPath: knownPath) { [weak self] res in
                self?.sendReply(reqId: reqId, payloadJSON: res)
            }

        case "saveCleanHtmlReq":
            let suggested = (msg["name"] as? String) ?? "clean_export.html"
            let content = (msg["content"] as? String) ?? ""
            nativeSaveCleanHTMLAsync(suggestedName: suggested, content: content) { [weak self] res in
                self?.sendReply(reqId: reqId, payloadJSON: res)
            }

        case "pickReq":
            nativePickHTMLAsync(initialDir: nil, title: "打开 HTML 网页或工作台") { [weak self] res in
                self?.sendReply(reqId: reqId, payloadJSON: res)
            }

        case "openInFolderDialog":
            let dir = (msg["dir"] as? String) ?? ""
            nativePickHTMLInDirAsync(dir: dir) { [weak self] res in
                self?.sendReply(reqId: reqId, payloadJSON: res)
            }

        case "readFileReq":
            let path = JSONHelpers.normalizeMacPath((msg["path"] as? String) ?? "")
            let res = readHTMLFileSafe(path: path)
            sendReply(reqId: reqId, payloadJSON: res)

        case "writeToPathReq":
            let target = JSONHelpers.normalizeMacPath((msg["path"] as? String) ?? "")
            let content = (msg["content"] as? String) ?? ""
            let res = writeTextToPath(target: target, content: content)
            sendReply(reqId: reqId, payloadJSON: res)

        case "writeBinaryFileReq":
            let path = JSONHelpers.normalizeMacPath((msg["path"] as? String) ?? "")
            let b64 = (msg["b64"] as? String) ?? ""
            let res = writeBase64Bytes(path: path, base64: b64)
            sendReply(reqId: reqId, payloadJSON: res)

        case "writeBase64FileReq":
            let path = JSONHelpers.normalizeMacPath((msg["path"] as? String) ?? "")
            let b64 = (msg["data"] as? String) ?? ""
            let res = writeBase64Bytes(path: path, base64: b64)
            sendReply(reqId: reqId, payloadJSON: res)

        case "autosaveWriteReq":
            let key = (msg["key"] as? String) ?? ""
            let payload = (msg["json"] as? String) ?? "{}"
            let saved = AutosaveStore.shared.write(key: key, payloadJSON: payload)
            sendReply(reqId: reqId, payloadJSON: JSONHelpers.serialize(["ok": true, "path": saved]))

        case "autosaveFindReq":
            let key = (msg["key"] as? String) ?? ""
            if let existing = AutosaveStore.shared.read(key: key) {
                if let parsed = JSONHelpers.parseAny(existing) {
                    sendReply(reqId: reqId, payloadJSON: JSONHelpers.serialize(["ok": true, "json": parsed]))
                } else {
                    sendReply(reqId: reqId, payloadJSON: JSONHelpers.serialize(["ok": true, "json": existing]))
                }
            } else {
                sendReply(reqId: reqId, payloadJSON: "{\"ok\":true,\"json\":null}")
            }

        case "autosaveClearReq":
            let key = (msg["key"] as? String) ?? ""
            AutosaveStore.shared.clear(key: key)
            sendReply(reqId: reqId, payloadJSON: "{\"ok\":true}")

        case "recentTouchReq":
            let path = (msg["path"] as? String) ?? ""
            RecentFilesStore.shared.record(path: path)
            sendReply(reqId: reqId, payloadJSON: RecentFilesStore.shared.listJSON())

        case "recentListReq":
            sendReply(reqId: reqId, payloadJSON: RecentFilesStore.shared.listJSON())

        case "recentOpenReq":
            let path = (msg["path"] as? String) ?? ""
            let res = RecentFilesStore.shared.openFileJSON(path: path)
            if let parsed = JSONHelpers.parseDict(res), (parsed["ok"] as? Bool) == true,
               let fullPath = parsed["path"] as? String {
                controller.currentSavePath = fullPath
            }
            sendReply(reqId: reqId, payloadJSON: res)

        case "recentRemoveReq":
            let path = (msg["path"] as? String) ?? ""
            RecentFilesStore.shared.remove(path: path)
            sendReply(reqId: reqId, payloadJSON: RecentFilesStore.shared.listJSON())

        case "recentClearReq":
            RecentFilesStore.shared.clear()
            sendReply(reqId: reqId, payloadJSON: "[]")

        case "watchStart":
            let dir = (msg["dir"] as? String) ?? ""
            let extraDir = (msg["extraDir"] as? String) ?? ""
            let ignorePath = (msg["ignorePath"] as? String) ?? ""
            controller.startWatching(dir: dir, ignorePath: ignorePath, extraDir: extraDir)
            sendReply(reqId: reqId, payloadJSON: JSONHelpers.serialize(["ok": true, "dir": controller.fileWatcher.currentWatchDir]))

        case "watchStop":
            controller.fileWatcher.stop()

        case "showInFolder":
            let path = JSONHelpers.normalizeMacPath((msg["path"] as? String) ?? "")
            revealInFinder(path: path)

        case "openFolderPathReq":
            let path = JSONHelpers.normalizeMacPath((msg["path"] as? String) ?? "")
            if !path.isEmpty && FileManager.default.fileExists(atPath: path) {
                NSWorkspace.shared.open(URL(fileURLWithPath: path))
            }

        case "revealInExplorerReq":
            let path = JSONHelpers.normalizeMacPath((msg["path"] as? String) ?? "")
            revealInFinder(path: path)
            sendReply(reqId: reqId, payloadJSON: "{\"ok\":true}")

        case "resolveAssetsReq":
            let baseDir = (msg["baseDir"] as? String) ?? ""
            var urls: [String] = []
            if let arr = msg["urls"] as? [String] {
                urls = arr
            } else if let raw = msg["urls"] as? String,
                      let parsed = JSONHelpers.parseAny(raw) as? [String] {
                urls = parsed
            }
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                let res = AssetResolverService.shared.resolveAssetsJSON(urls: urls, baseDir: baseDir)
                DispatchQueue.main.async {
                    self?.sendReply(reqId: reqId, payloadJSON: res)
                }
            }

        case "captureEvidenceShotReq":
            let outPath = (msg["outPath"] as? String) ?? ""
            var boxes: [[String: Any]] = []
            if let arr = msg["boxes"] as? [[String: Any]] {
                boxes = arr
            } else if let raw = msg["boxes"] as? String,
                      let parsed = JSONHelpers.parseAny(raw) as? [[String: Any]] {
                boxes = parsed
            }
            let cropX = doubleVal(msg["cropX"], default: 0)
            let cropY = doubleVal(msg["cropY"], default: 0)
            let cropW = doubleVal(msg["cropW"], default: 800)
            let cropH = doubleVal(msg["cropH"], default: 600)
            ScreenshotService.captureEvidenceShot(
                webView: controller.webView,
                outPath: outPath,
                boxes: boxes,
                cropX: cropX,
                cropY: cropY,
                cropW: cropW,
                cropH: cropH
            ) { [weak self] resJSON in
                self?.sendReply(reqId: reqId, payloadJSON: resJSON)
            }

        case "mcpCaptureRectReq":
            let cx = doubleVal(msg["cropX"], default: 0)
            let cy = doubleVal(msg["cropY"], default: 0)
            let cw = doubleVal(msg["cropW"], default: 0)
            let ch = doubleVal(msg["cropH"], default: 0)
            let fullWin = (msg["fullWindow"] as? Bool) ?? false
            ScreenshotService.captureWebViewBase64(
                webView: controller.webView,
                cropX: cx, cropY: cy, cropW: cw, cropH: ch,
                fullWebView: fullWin
            ) { [weak self] result in
                switch result {
                case .success(let b64):
                    self?.sendReply(reqId: reqId, payloadJSON: JSONHelpers.serialize(["ok": true, "base64": b64]))
                case .failure(let err):
                    self?.sendReply(reqId: reqId, payloadJSON: JSONHelpers.serialize(["ok": false, "error": err.localizedDescription]))
                }
            }

        case "mcpCaptureWindowReq":
            guard let win = controller.window else {
                sendReply(reqId: reqId, payloadJSON: "{\"ok\":false,\"error\":\"窗口不可用\"}")
                return
            }
            win.tabGroup?.selectedWindow = win
            ScreenshotService.captureNativeWindowBase64(window: win, webView: controller.webView) { [weak self] result in
                switch result {
                case .success(let b64):
                    self?.sendReply(reqId: reqId, payloadJSON: JSONHelpers.serialize(["ok": true, "base64": b64]))
                case .failure(let err):
                    self?.sendReply(reqId: reqId, payloadJSON: JSONHelpers.serialize(["ok": false, "error": err.localizedDescription]))
                }
            }

        case "mcpBridgeStart":
            let preferred = intVal(msg["port"], default: 17863)
            let ok = controller.startBridge(preferredPort: preferred)
            sendReply(reqId: reqId, payloadJSON: JSONHelpers.serialize(["ok": ok, "port": controller.bridgePort]))

        case "mcpBridgeStop":
            controller.stopBridge()

        case "mcpBridgeResult":
            let callId = (msg["callId"] as? String) ?? ""
            let resultStr = (msg["result"] as? String) ?? "null"
            controller.resolvePendingMCPCall(callId: callId, resultJSON: resultStr)

        case "getMcpInfo":
            let res = MCPClientInstaller.shared.buildLegacyMCPInfoJSON(
                bridgePort: controller.bridgePort,
                bridgeRunning: controller.isBridgeRunning
            )
            sendReply(reqId: reqId, payloadJSON: res)

        case "getAppSettingsInfo":
            let res = MCPClientInstaller.shared.buildAppSettingsInfoJSON(bridgePort: controller.bridgePort)
            sendReply(reqId: reqId, payloadJSON: res)

        case "applyMcpToClientReq":
            let cid = (msg["clientId"] as? String) ?? ""
            let res = MCPClientInstaller.shared.applyToClient(clientId: cid)
            sendReply(reqId: reqId, payloadJSON: res)

        case "getDataDirStatusReq":
            let d = DataDirectoryStore.shared.getDataDir() ?? ""
            let payload: [String: Any] = [
                "ok": true,
                "dir": d,
                "enabled": !d.isEmpty,
                "asked": DataDirectoryStore.shared.hasAsked(),
                "platform": "macos"
            ]
            sendReply(reqId: reqId, payloadJSON: JSONHelpers.serialize(payload))

        case "getAvailableDrivesReq":
            let vols = DataDirectoryStore.shared.availableVolumes()
            sendReply(reqId: reqId, payloadJSON: JSONHelpers.serialize(["ok": true, "drives": vols]))

        case "pickDataDirReq":
            let direct = (msg["directPath"] as? String) ?? ""
            let applyChosenDir: (String?) -> Void = { [weak self] picked in
                guard let self = self else { return }
                guard let chosen = picked, !chosen.isEmpty else {
                    self.sendReply(reqId: reqId, payloadJSON: "{\"ok\":false,\"cancelled\":true}")
                    return
                }
                do {
                    let saved = try DataDirectoryStore.shared.setDataDir(chosen) ?? chosen
                    self.sendReply(reqId: reqId, payloadJSON: JSONHelpers.serialize(["ok": true, "dir": saved]))
                } catch {
                    self.sendReply(reqId: reqId, payloadJSON: JSONHelpers.serialize(["ok": false, "error": error.localizedDescription]))
                }
            }
            if !direct.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                applyChosenDir(direct)
            } else {
                showFolderPickerAsync(message: "选择用于存放软件数据（自动备份、图片缓存、最近记录）的目录", completion: applyChosenDir)
            }

        case "disableDataDirReq":
            do {
                _ = try DataDirectoryStore.shared.setDataDir(nil)
                sendReply(reqId: reqId, payloadJSON: "{\"ok\":true}")
            } catch {
                sendReply(reqId: reqId, payloadJSON: JSONHelpers.serialize(["ok": false, "error": error.localizedDescription]))
            }

        case "openNewWindowReq":
            let openPath = JSONHelpers.normalizeMacPath((msg["filePath"] as? String) ?? "")
            let htmlNew = (msg["html"] as? String) ?? ""
            let titleNew = (msg["title"] as? String) ?? ""
            let validPath = (!openPath.isEmpty && FileManager.default.fileExists(atPath: openPath)) ? openPath : nil
            WindowCoordinator.shared.createIndependentWindow(
                filePath: validPath,
                htmlContent: htmlNew.isEmpty ? nil : htmlNew,
                htmlTitle: titleNew.isEmpty ? nil : titleNew,
                cascadingFrom: controller.window
            )
            sendReply(reqId: reqId, payloadJSON: "{\"ok\":true,\"sameProcess\":true}")

        case "createTabReq":
            let openPath = JSONHelpers.normalizeMacPath((msg["filePath"] as? String) ?? "")
            let validPath = (!openPath.isEmpty && FileManager.default.fileExists(atPath: openPath)) ? openPath : nil
            let nt = WindowCoordinator.shared.createTab(inTabGroupOf: controller, filePath: validPath, htmlContent: nil)
            sendReply(reqId: reqId, payloadJSON: JSONHelpers.serialize(["ok": true, "tabId": nt.tabId]))

        case "openInNewTabReq":
            let openPath = JSONHelpers.normalizeMacPath((msg["filePath"] as? String) ?? "")
            let htmlC = msg["content"] as? String
            let validPath = (!openPath.isEmpty && FileManager.default.fileExists(atPath: openPath)) ? openPath : nil
            let nt = WindowCoordinator.shared.createTab(inTabGroupOf: controller, filePath: validPath, htmlContent: htmlC)
            sendReply(reqId: reqId, payloadJSON: JSONHelpers.serialize(["ok": true, "tabId": nt.tabId]))

        case "detachTabReq":
            let tid = (msg["tabId"] as? String) ?? ""
            let target = WindowCoordinator.shared.findTab(byId: tid) ?? controller
            sendReply(reqId: reqId, payloadJSON: "{\"ok\":true}")
            WindowCoordinator.shared.detachTabToNewWindow(target)

        case "closeTabReq":
            let tid = (msg["tabId"] as? String) ?? ""
            let target = WindowCoordinator.shared.findTab(byId: tid) ?? controller
            sendReply(reqId: reqId, payloadJSON: "{\"ok\":true}")
            target.requestCloseTab()

        case "forceCloseSelfTabReq":
            controller.closeTabImmediately()

        case "switchTabReq":
            let tid = (msg["tabId"] as? String) ?? ""
            let idx = intVal(msg["index"], default: -1)
            let rel = msg["relative"] != nil ? intVal(msg["relative"], default: 0) : nil
            WindowCoordinator.shared.switchTab(from: controller, tabId: tid, index: idx, relative: rel)
            sendReply(reqId: reqId, payloadJSON: "{\"ok\":true}")

        case "renameTabReq":
            let tid = (msg["tabId"] as? String) ?? ""
            let newName = (msg["newName"] as? String) ?? ""
            let target = tid.isEmpty ? controller : (WindowCoordinator.shared.findTab(byId: tid) ?? controller)
            target.setCustomTitle(newName)
            sendReply(reqId: reqId, payloadJSON: JSONHelpers.serialize(["ok": true, "customTitle": target.customTitle ?? ""]))

        case "moveTabToWindowReq":
            let tid = (msg["tabId"] as? String) ?? ""
            let toWn = intVal(msg["targetWinNum"], default: 0)
            let targetTab = tid.isEmpty ? controller : (WindowCoordinator.shared.findTab(byId: tid) ?? controller)
            let ok = WindowCoordinator.shared.moveTab(targetTab, toWindowNumber: toWn)
            sendReply(reqId: reqId, payloadJSON: JSONHelpers.serialize(["ok": ok]))

        case "mergeFromWindowReq", "mergeWindowIntoMeReq":
            let fromWn = intVal(msg["fromWinNum"] ?? msg["winNum"], default: 0)
            WindowCoordinator.shared.mergeWindow(fromWinNum: fromWn, into: controller) { [weak self] merged in
                self?.sendReply(reqId: reqId, payloadJSON: JSONHelpers.serialize(["ok": true, "merged": merged]))
            }

        case "mergeIntoHostWindowReq":
            let targetWn = intVal(msg["targetWinNum"], default: 0)
            if let hostTab = WindowCoordinator.shared.firstTab(inWindowNumber: targetWn), hostTab !== controller {
                WindowCoordinator.shared.mergeWindow(fromWinNum: controller.winNum, into: hostTab) { [weak self] merged in
                    self?.sendReply(reqId: reqId, payloadJSON: JSONHelpers.serialize(["ok": true, "merged": merged]))
                }
            } else {
                sendReply(reqId: reqId, payloadJSON: "{\"ok\":false,\"error\":\"未找到目标窗口\"}")
            }

        case "listLiveWindowsReq":
            let json = WindowCoordinator.shared.listLiveWindowsJSON(excluding: controller)
            sendReply(reqId: reqId, payloadJSON: json)

        case "activateWindowReq":
            let tid = (msg["tabId"] as? String) ?? ""
            let target = tid.isEmpty ? controller : (WindowCoordinator.shared.findTab(byId: tid) ?? controller)
            target.activateTabAndWindow()
            sendReply(reqId: reqId, payloadJSON: "{\"ok\":true}")

        case "getWindowIdentityReq":
            let payload: [String: Any] = [
                "ok": true,
                "windowId": controller.tabId,
                "tabId": controller.tabId,
                "hostWinId": controller.hostWinId,
                "winNum": controller.winNum,
                "windowNum": "\(controller.winNum)",
                "shortTag": "窗口 \(controller.winNum)",
                "port": controller.bridgePort,
                "pid": Int(ProcessInfo.processInfo.processIdentifier)
            ]
            sendReply(reqId: reqId, payloadJSON: JSONHelpers.serialize(payload))

        case "toggleFullscreen":
            controller.window?.toggleFullScreen(nil)

        case "exitDecisionReq":
            let action = (msg["action"] as? String) ?? ""
            let scope = (msg["scope"] as? String) ?? ""
            controller.handleExitDecision(action: action, scope: scope)

        default:
            if !reqId.isEmpty {
                sendReply(reqId: reqId, payloadJSON: JSONHelpers.serialize(["ok": false, "error": "unsupported action: \(type)"]))
            }
        }
    }

    // MARK: - Reply Helper

    func sendReply(reqId: String, payloadJSON: String) {
        guard !reqId.isEmpty else { return }
        let safePayload = payloadJSON.isEmpty ? "\"\"" : payloadJSON
        let envelope = "{\"__cwReply\":\(JSONHelpers.serializeStringLiteral(reqId)),\"payload\":\(safePayload)}"
        controller.postMessageToWeb(rawJSON: envelope)
    }

    // MARK: - Native File Panels (AppKit `NSOpenPanel` / `NSSavePanel`)

    private func defaultDesktopURL() -> URL {
        FileManager.default.urls(for: .desktopDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSHomeDirectory())
    }

    private func presentPanelAsync(_ panel: NSSavePanel, completion: @escaping (NSApplication.ModalResponse) -> Void) {
        DispatchQueue.main.async { [weak self] in
            if let win = self?.controller.window, win.isVisible {
                panel.beginSheetModal(for: win, completionHandler: completion)
            } else {
                panel.begin(completionHandler: completion)
            }
        }
    }

    private func nativeSaveHTMLAsync(
        suggestedName: String,
        kind: String,
        content: String,
        knownPath rawKnown: String,
        completion: @escaping (String) -> Void
    ) {
        var cleanName = URL(fileURLWithPath: suggestedName.isEmpty ? "untitled.html" : suggestedName).lastPathComponent
        let lower = cleanName.lowercased()
        let isMd = kind == "markdown" || lower.hasSuffix(".md") || lower.hasSuffix(".txt")
        if isMd {
            if !lower.hasSuffix(".md") && !lower.hasSuffix(".txt") { cleanName += ".md" }
        } else if !lower.hasSuffix(".html") && !lower.hasSuffix(".htm") {
            cleanName += ".html"
        }

        let knownPath = JSONHelpers.normalizeMacPath(rawKnown)
        let isProject = kind == "project"

        let writeChosenPath: (String) -> String = { [weak self] finalPath in
            guard let self = self else {
                return "{\"ok\":false,\"cancelled\":true}"
            }
            do {
                try JSONHelpers.writeTextAtomic(content, to: finalPath, includeBOM: true)
                let dir = URL(fileURLWithPath: finalPath).deletingLastPathComponent().path
                self.controller.lastSaveDir = dir
                self.controller.lastOpenDir = dir
                if isProject {
                    self.controller.currentProjectPath = finalPath
                } else {
                    self.controller.currentSavePath = finalPath
                    RecentFilesStore.shared.record(path: finalPath)
                }
                let byteCount = content.utf8.count + 3
                return JSONHelpers.serialize([
                    "ok": true,
                    "cancelled": false,
                    "path": finalPath,
                    "name": URL(fileURLWithPath: finalPath).lastPathComponent,
                    "size": byteCount
                ])
            } catch {
                return JSONHelpers.serialize([
                    "ok": false,
                    "cancelled": false,
                    "error": error.localizedDescription
                ])
            }
        }

        if kind == "save", !knownPath.isEmpty {
            let parentDir = URL(fileURLWithPath: knownPath).deletingLastPathComponent().path
            var isDir: ObjCBool = false
            if FileManager.default.fileExists(atPath: parentDir, isDirectory: &isDir), isDir.boolValue {
                completion(writeChosenPath(knownPath))
                return
            }
        }

        if saveDialogOpen {
            completion("{\"ok\":false,\"cancelled\":true}")
            return
        }
        saveDialogOpen = true

        let panel = NSSavePanel()
        panel.canCreateDirectories = true
        panel.isExtensionHidden = false
        panel.title = isProject ? "保存可继续编辑的工作台文件"
            : (kind == "saveas" ? "另存为课件"
            : (kind == "aiTask" ? "导出给 AI 修改（保存后自动监听同目录）"
            : (kind == "export" ? "导出 HTML 网页" : "保存课件")))
        panel.allowedContentTypes = isMd ? [.plainText] : [.html]
        panel.allowsOtherFileTypes = true

        if isProject, let proj = controller.currentProjectPath, !proj.isEmpty {
            panel.nameFieldStringValue = URL(fileURLWithPath: proj).lastPathComponent
        } else {
            panel.nameFieldStringValue = cleanName
        }

        var initDir: String?
        if !knownPath.isEmpty {
            initDir = URL(fileURLWithPath: knownPath).deletingLastPathComponent().path
        } else if isProject, let proj = controller.currentProjectPath, !proj.isEmpty {
            initDir = URL(fileURLWithPath: proj).deletingLastPathComponent().path
        } else if let last = controller.lastSaveDir {
            initDir = last
        }
        if kind == "aiTask", initDir == nil {
            initDir = DataDirectoryStore.shared.getDataDir()
        }
        if let d = initDir, FileManager.default.fileExists(atPath: d) {
            panel.directoryURL = URL(fileURLWithPath: d)
        } else {
            panel.directoryURL = defaultDesktopURL()
        }

        presentPanelAsync(panel) { [weak self] resp in
            self?.saveDialogOpen = false
            guard resp == .OK, let url = panel.url else {
                completion("{\"ok\":false,\"cancelled\":true}")
                return
            }
            var chosen = url.path
            let extT = url.pathExtension.lowercased()
            if isMd {
                if extT != "md" && extT != "txt" { chosen += ".md" }
            } else if extT != "html" && extT != "htm" {
                chosen += ".html"
            }
            completion(writeChosenPath(chosen))
        }
    }

    private func nativeSaveCleanHTMLAsync(suggestedName: String, content: String, completion: @escaping (String) -> Void) {
        var cleanName = URL(fileURLWithPath: suggestedName.isEmpty ? "clean_export.html" : suggestedName).lastPathComponent
        let low = cleanName.lowercased()
        if !low.hasSuffix(".html") && !low.hasSuffix(".htm") { cleanName += ".html" }

        let panel = NSSavePanel()
        panel.canCreateDirectories = true
        panel.title = "导出纯净成品（不含任何批注数据）"
        panel.allowedContentTypes = [.html]
        panel.allowsOtherFileTypes = true
        panel.nameFieldStringValue = cleanName

        if let cur = controller.currentSavePath, !cur.isEmpty {
            panel.directoryURL = URL(fileURLWithPath: cur).deletingLastPathComponent()
        } else if let last = controller.lastSaveDir {
            panel.directoryURL = URL(fileURLWithPath: last)
        } else {
            panel.directoryURL = defaultDesktopURL()
        }

        presentPanelAsync(panel) { resp in
            guard resp == .OK, let url = panel.url else {
                completion("{\"ok\":false,\"cancelled\":true}")
                return
            }
            do {
                try JSONHelpers.writeTextAtomic(content, to: url.path, includeBOM: false)
                RecentFilesStore.shared.record(path: url.path)
                completion(JSONHelpers.serialize([
                    "ok": true,
                    "path": url.path,
                    "name": url.lastPathComponent
                ]))
            } catch {
                completion(JSONHelpers.serialize(["ok": false, "error": error.localizedDescription]))
            }
        }
    }

    private func nativePickHTMLAsync(initialDir: String?, title: String, completion: @escaping (String) -> Void) {
        let panel = NSOpenPanel()
        panel.title = title
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = false
        panel.allowedContentTypes = [.html]

        let dirCandidate = initialDir
            ?? controller.currentSavePath.map { URL(fileURLWithPath: $0).deletingLastPathComponent().path }
            ?? controller.lastOpenDir
            ?? controller.lastSaveDir
        if let d = dirCandidate, !d.isEmpty, FileManager.default.fileExists(atPath: d) {
            panel.directoryURL = URL(fileURLWithPath: d)
        } else {
            panel.directoryURL = defaultDesktopURL()
        }

        presentPanelAsync(panel) { [weak self] resp in
            guard resp == .OK, let url = panel.url, let data = try? Data(contentsOf: url) else {
                completion("")
                return
            }
            let content = HTMLDecoder.decode(data)
            RecentFilesStore.shared.record(path: url.path)
            let dir = url.deletingLastPathComponent().path
            self?.controller.lastOpenDir = dir
            self?.controller.lastSaveDir = dir
            self?.controller.currentSavePath = url.path

            completion(JSONHelpers.serialize([
                "name": url.lastPathComponent,
                "path": url.path,
                "content": content
            ]))
        }
    }

    private func nativePickHTMLInDirAsync(dir rawDir: String, completion: @escaping (String) -> Void) {
        let dir = JSONHelpers.normalizeMacPath(rawDir)
        let startDir = !dir.isEmpty && FileManager.default.fileExists(atPath: dir)
            ? dir
            : (!controller.fileWatcher.currentWatchDir.isEmpty ? controller.fileWatcher.currentWatchDir : nil)

        let panel = NSOpenPanel()
        panel.title = "选择 AI 修改后返回的 HTML 文件"
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = false
        panel.allowedContentTypes = [.html]
        if let d = startDir {
            panel.directoryURL = URL(fileURLWithPath: d)
        }

        presentPanelAsync(panel) { resp in
            guard resp == .OK, let url = panel.url else {
                completion("")
                return
            }
            let content = HTMLDecoder.readFileWithRetry(atPath: url.path, retries: 5)
            completion(JSONHelpers.serialize([
                "ok": true,
                "name": url.lastPathComponent,
                "path": url.path,
                "content": content
            ]))
        }
    }

    private func showFolderPickerAsync(message: String, completion: @escaping (String?) -> Void) {
        let panel = NSOpenPanel()
        panel.message = message
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.canCreateDirectories = true
        panel.allowsMultipleSelection = false
        if let cur = DataDirectoryStore.shared.getDataDir() {
            panel.directoryURL = URL(fileURLWithPath: cur)
        }
        presentPanelAsync(panel) { resp in
            guard resp == .OK, let url = panel.url else {
                completion(nil)
                return
            }
            completion(url.path)
        }
    }

    // MARK: - File I/O & Finder Helpers

    private func readHTMLFileSafe(path: String) -> String {
        guard !path.isEmpty, FileManager.default.fileExists(atPath: path) else {
            return JSONHelpers.serialize(["ok": false, "error": "文件不存在"])
        }
        let content = HTMLDecoder.readFileWithRetry(atPath: path, retries: 8)
        return JSONHelpers.serialize([
            "ok": !content.isEmpty,
            "content": content,
            "name": URL(fileURLWithPath: path).lastPathComponent,
            "path": path
        ])
    }

    private func writeTextToPath(target: String, content: String) -> String {
        guard !target.isEmpty else {
            return JSONHelpers.serialize(["ok": false, "error": "缺少保存路径"])
        }
        do {
            let full = URL(fileURLWithPath: target).standardizedFileURL.path
            try JSONHelpers.writeTextAtomic(content, to: full, includeBOM: false)
            return JSONHelpers.serialize(["ok": true, "path": full])
        } catch {
            return JSONHelpers.serialize(["ok": false, "error": error.localizedDescription])
        }
    }

    private func writeBase64Bytes(path: String, base64: String) -> String {
        guard !path.isEmpty else {
            return JSONHelpers.serialize(["ok": false, "error": "缺少保存路径"])
        }
        guard let data = Data(base64Encoded: base64, options: .ignoreUnknownCharacters) else {
            return JSONHelpers.serialize(["ok": false, "error": "Base64 解码失败"])
        }
        do {
            let url = URL(fileURLWithPath: path).standardizedFileURL
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try data.write(to: url, options: [.atomic])
            return JSONHelpers.serialize(["ok": true, "path": url.path])
        } catch {
            return JSONHelpers.serialize(["ok": false, "error": error.localizedDescription])
        }
    }

    private func revealInFinder(path: String) {
        guard !path.isEmpty else { return }
        let fm = FileManager.default
        var isDir: ObjCBool = false
        if fm.fileExists(atPath: path, isDirectory: &isDir) {
            let url = URL(fileURLWithPath: path)
            if isDir.boolValue {
                NSWorkspace.shared.open(url)
            } else {
                NSWorkspace.shared.activateFileViewerSelecting([url])
            }
        } else {
            let parent = URL(fileURLWithPath: path).deletingLastPathComponent()
            if fm.fileExists(atPath: parent.path) {
                NSWorkspace.shared.open(parent)
            }
        }
    }

    private func doubleVal(_ raw: Any?, default fallback: Double) -> Double {
        if let d = raw as? Double { return d }
        if let i = raw as? Int { return Double(i) }
        if let n = raw as? NSNumber { return n.doubleValue }
        if let s = raw as? String, let d = Double(s) { return d }
        return fallback
    }

    private func intVal(_ raw: Any?, default fallback: Int) -> Int {
        if let i = raw as? Int { return i }
        if let n = raw as? NSNumber { return n.intValue }
        if let s = raw as? String, let i = Int(s) { return i }
        return fallback
    }
}
