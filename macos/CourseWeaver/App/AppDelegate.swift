import AppKit

final class AppDelegate: NSObject, NSApplicationDelegate {
    private let initialFilePaths: [String]
    private var didLaunchInitialWindow = false
    private var pendingFinderURLs: [URL] = []

    init(initialFilePaths: [String]) {
        self.initialFilePaths = initialFilePaths
        super.init()
    }

    func applicationWillFinishLaunching(_ notification: Notification) {
        NSWindow.allowsAutomaticWindowTabbing = true
        DataDirectoryStore.shared.syncBundledMCPScript()
        NSApp.mainMenu = MainMenuBuilder.build()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        var filesToOpen = initialFilePaths
        for url in pendingFinderURLs where url.isFileURL {
            filesToOpen.append(url.standardizedFileURL.path)
        }
        pendingFinderURLs.removeAll()

        if !didLaunchInitialWindow {
            didLaunchInitialWindow = true
            if filesToOpen.isEmpty {
                WindowCoordinator.shared.createIndependentWindow(filePath: nil, htmlContent: nil)
            } else {
                let first = WindowCoordinator.shared.createIndependentWindow(filePath: filesToOpen[0], htmlContent: nil)
                for p in filesToOpen.dropFirst() {
                    WindowCoordinator.shared.createTab(inTabGroupOf: first, filePath: p, htmlContent: nil)
                }
            }
        }
        NSApp.activate(ignoringOtherApps: true)
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        if !didLaunchInitialWindow {
            pendingFinderURLs.append(contentsOf: urls)
            return
        }
        WindowCoordinator.shared.openURLsFromFinder(urls)
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag {
            WindowCoordinator.shared.createIndependentWindow(filePath: nil, htmlContent: nil)
        } else {
            WindowCoordinator.shared.activeTab?.activateTabAndWindow()
        }
        return true
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        // Standard macOS document-style app stays alive in Dock; wait — for user familiarity with CourseWeaver,
        // closing the last window can keep the app in Dock (Cmd+N or Dock click reopens) OR terminate?
        // Standard Apple HIG for multi-window productivity apps (Safari, Pages, Keynote, TextEdit): keep app alive when last window closes!
        return false
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        let tabs = WindowCoordinator.shared.allTabs
        if tabs.isEmpty {
            return .terminateNow
        }
        WindowCoordinator.shared.beginAppTerminationCheck { shouldTerminate in
            NSApp.reply(toApplicationShouldTerminate: shouldTerminate)
        }
        return .terminateLater
    }

    func applicationWillTerminate(_ notification: Notification) {
        for tab in WindowCoordinator.shared.allTabs {
            tab.fileWatcher.stop()
            tab.stopBridge()
        }
        WindowNumberAllocator.shared.releaseAll()
    }

    // Menu fallback actions when no window is currently open (app active in Dock with 0 windows)
    @objc func newWindowForTab(_ sender: Any?) {
        WindowCoordinator.shared.createIndependentWindow(filePath: nil, htmlContent: nil)
    }

    @objc func newBlankWindow(_ sender: Any?) {
        WindowCoordinator.shared.createIndependentWindow(filePath: nil, htmlContent: nil)
    }

    @objc func openDocumentAction(_ sender: Any?) {
        let tab = WindowCoordinator.shared.createIndependentWindow(filePath: nil, htmlContent: nil)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) {
            tab.openDocumentAction(sender)
        }
    }
}
