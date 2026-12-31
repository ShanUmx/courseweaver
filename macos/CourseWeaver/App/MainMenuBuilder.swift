import AppKit

/// Builds a complete Apple Human Interface Guidelines macOS menu bar for CourseWeaver.
enum MainMenuBuilder {
    static func build() -> NSMenu {
        let mainMenu = NSMenu()

        // 1. Application Menu (CourseWeaver)
        let appMenuItem = NSMenuItem()
        let appMenu = NSMenu(title: "CourseWeaver")
        appMenu.addItem(withTitle: "关于课件工作台", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        let settingsItem = NSMenuItem(title: "设置…", action: #selector(WorkbenchWindowController.openSettingsAction(_:)), keyEquivalent: ",")
        appMenu.addItem(settingsItem)
        appMenu.addItem(.separator())

        let servicesItem = NSMenuItem(title: "服务", action: nil, keyEquivalent: "")
        let servicesMenu = NSMenu(title: "服务")
        servicesItem.submenu = servicesMenu
        NSApp.servicesMenu = servicesMenu
        appMenu.addItem(servicesItem)

        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "隐藏课件工作台", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        let hideOthers = NSMenuItem(title: "隐藏其他", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        appMenu.addItem(hideOthers)
        appMenu.addItem(withTitle: "全部显示", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "退出课件工作台", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appMenuItem.submenu = appMenu
        mainMenu.addItem(appMenuItem)

        // 2. File Menu (文件)
        let fileMenuItem = NSMenuItem()
        let fileMenu = NSMenu(title: "文件")
        fileMenu.addItem(withTitle: "新建空白标签页", action: #selector(WorkbenchWindowController.newWindowForTab(_:)), keyEquivalent: "t")
        fileMenu.addItem(withTitle: "新建独立窗口", action: #selector(WorkbenchWindowController.newBlankWindow(_:)), keyEquivalent: "n")
        fileMenu.addItem(.separator())
        fileMenu.addItem(withTitle: "打开…", action: #selector(WorkbenchWindowController.openDocumentAction(_:)), keyEquivalent: "o")
        fileMenu.addItem(.separator())
        fileMenu.addItem(withTitle: "保存", action: #selector(WorkbenchWindowController.saveDocumentAction(_:)), keyEquivalent: "s")
        let saveAs = NSMenuItem(title: "另存为…", action: #selector(WorkbenchWindowController.saveDocumentAsAction(_:)), keyEquivalent: "S")
        saveAs.keyEquivalentModifierMask = [.command, .shift]
        fileMenu.addItem(saveAs)
        let exportClean = NSMenuItem(title: "导出纯净成品（不带批注）…", action: #selector(WorkbenchWindowController.exportCleanHTMLAction(_:)), keyEquivalent: "e")
        exportClean.keyEquivalentModifierMask = [.command, .option]
        fileMenu.addItem(exportClean)
        fileMenu.addItem(.separator())
        fileMenu.addItem(withTitle: "关闭标签页", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        let closeWin = NSMenuItem(title: "关闭窗口", action: #selector(WorkbenchWindowController.closeWindowGroupAction(_:)), keyEquivalent: "W")
        closeWin.keyEquivalentModifierMask = [.command, .shift]
        fileMenu.addItem(closeWin)
        fileMenuItem.submenu = fileMenu
        mainMenu.addItem(fileMenuItem)

        // 3. Edit Menu (编辑) — essential for native WKWebView Cmd+C/V/X/A clipboard support
        let editMenuItem = NSMenuItem()
        let editMenu = NSMenu(title: "编辑")
        editMenu.addItem(withTitle: "撤销", action: #selector(WorkbenchWindowController.workbenchUndoAction(_:)), keyEquivalent: "z")
        let redoItem = NSMenuItem(title: "重做", action: #selector(WorkbenchWindowController.workbenchRedoAction(_:)), keyEquivalent: "Z")
        redoItem.keyEquivalentModifierMask = [.command, .shift]
        editMenu.addItem(redoItem)
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: "剪切", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "拷贝", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenuItem.submenu = editMenu
        mainMenu.addItem(editMenuItem)

        // 4. View Menu (视图)
        let viewMenuItem = NSMenuItem()
        let viewMenu = NSMenu(title: "视图")
        viewMenu.addItem(withTitle: "收起/展开左侧页面栏", action: #selector(WorkbenchWindowController.toggleLeftSidebarAction(_:)), keyEquivalent: "b")
        let rightBar = NSMenuItem(title: "收起/展开右侧栏", action: #selector(WorkbenchWindowController.toggleRightSidebarAction(_:)), keyEquivalent: "B")
        rightBar.keyEquivalentModifierMask = [.command, .shift]
        viewMenu.addItem(rightBar)
        viewMenu.addItem(.separator())
        viewMenu.addItem(withTitle: "放大画布", action: #selector(WorkbenchWindowController.zoomInAction(_:)), keyEquivalent: "=")
        viewMenu.addItem(withTitle: "缩小画布", action: #selector(WorkbenchWindowController.zoomOutAction(_:)), keyEquivalent: "-")
        viewMenu.addItem(withTitle: "适应窗口", action: #selector(WorkbenchWindowController.zoomFitAction(_:)), keyEquivalent: "0")
        viewMenu.addItem(.separator())
        viewMenu.addItem(withTitle: "运行预览剧场", action: #selector(WorkbenchWindowController.togglePreviewTheaterAction(_:)), keyEquivalent: "p")
        viewMenu.addItem(.separator())
        viewMenu.addItem(withTitle: "显示/隐藏标签栏", action: #selector(NSWindow.toggleTabBar(_:)), keyEquivalent: "")
        let fullScreen = NSMenuItem(title: "进入全屏幕", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        fullScreen.keyEquivalentModifierMask = [.command, .control]
        viewMenu.addItem(fullScreen)
        viewMenuItem.submenu = viewMenu
        mainMenu.addItem(viewMenuItem)

        // 5. Window & Tab Menu (窗口)
        let windowMenuItem = NSMenuItem()
        let windowMenu = NSMenu(title: "窗口")
        windowMenu.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "缩放", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        windowMenu.addItem(.separator())
        windowMenu.addItem(withTitle: "重命名当前标签页…", action: #selector(WorkbenchWindowController.renameCurrentTabAction(_:)), keyEquivalent: "")
        windowMenu.addItem(withTitle: "将标签页拆出为独立窗口", action: #selector(WorkbenchWindowController.detachTabAction(_:)), keyEquivalent: "")
        windowMenu.addItem(withTitle: "合并所有窗口", action: #selector(NSWindow.mergeAllWindows(_:)), keyEquivalent: "")
        windowMenu.addItem(.separator())

        let nextTab = NSMenuItem(title: "显示下一个标签页", action: #selector(NSWindow.selectNextTab(_:)), keyEquivalent: "\t")
        nextTab.keyEquivalentModifierMask = [.control]
        windowMenu.addItem(nextTab)
        let prevTab = NSMenuItem(title: "显示上一个标签页", action: #selector(NSWindow.selectPreviousTab(_:)), keyEquivalent: "\t")
        prevTab.keyEquivalentModifierMask = [.control, .shift]
        windowMenu.addItem(prevTab)

        let jumpSubItem = NSMenuItem(title: "切换到指定标签页", action: nil, keyEquivalent: "")
        let jumpMenu = NSMenu(title: "切换到指定标签页")
        for idx in 0..<9 {
            let item = NSMenuItem(
                title: "标签页 \(idx + 1)",
                action: #selector(WorkbenchWindowController.selectTabByMenuTag(_:)),
                keyEquivalent: "\(idx + 1)"
            )
            item.tag = idx
            jumpMenu.addItem(item)
        }
        jumpSubItem.submenu = jumpMenu
        windowMenu.addItem(jumpSubItem)

        windowMenu.addItem(.separator())
        windowMenu.addItem(withTitle: "前置全部窗口", action: #selector(NSApplication.arrangeInFront(_:)), keyEquivalent: "")
        windowMenuItem.submenu = windowMenu
        mainMenu.addItem(windowMenuItem)
        NSApp.windowsMenu = windowMenu

        // 6. Help Menu (帮助)
        let helpMenuItem = NSMenuItem()
        let helpMenu = NSMenu(title: "帮助")
        helpMenu.addItem(withTitle: "课件工作台使用说明", action: #selector(WorkbenchWindowController.showHelpGuideAction(_:)), keyEquivalent: "?")
        helpMenu.addItem(withTitle: "智能体与 MCP 接入配置…", action: #selector(WorkbenchWindowController.openSettingsAction(_:)), keyEquivalent: "")
        helpMenuItem.submenu = helpMenu
        mainMenu.addItem(helpMenuItem)
        NSApp.helpMenu = helpMenu

        return mainMenu
    }
}
