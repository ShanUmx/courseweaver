import AppKit
import WebKit

/// Weak proxy that breaks `WKUserContentController` -> handler retain cycles.
final class WeakScriptMessageHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) {
        self.target = target
    }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(userContentController, didReceive: message)
    }
}

/// Serves bundled CourseWeaver HTML assets under the custom secure origin `cw-app://editor.local/...`.
final class AppSchemeHandler: NSObject, WKURLSchemeHandler {
    private let webRootURL: URL

    init(webRootURL: URL) {
        self.webRootURL = webRootURL
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let reqURL = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(NSError(domain: NSURLErrorDomain, code: NSURLErrorBadURL))
            return
        }

        var relPath = reqURL.path
        while relPath.hasPrefix("/") { relPath.removeFirst() }
        if relPath.isEmpty { relPath = "app.html" }

        // Prevent directory traversal outside bundled web folder
        let targetURL = webRootURL.appendingPathComponent(relPath).standardizedFileURL
        guard targetURL.path.hasPrefix(webRootURL.standardizedFileURL.path),
              let data = try? Data(contentsOf: targetURL) else {
            let notFound = HTTPURLResponse(
                url: reqURL,
                statusCode: 404,
                httpVersion: "HTTP/1.1",
                headerFields: ["Content-Type": "text/plain; charset=utf-8"]
            )!
            urlSchemeTask.didReceive(notFound)
            urlSchemeTask.didReceive(Data("Not Found".utf8))
            urlSchemeTask.didFinish()
            return
        }

        let mime = mimeType(for: targetURL.pathExtension.lowercased())
        let response = HTTPURLResponse(
            url: reqURL,
            statusCode: 200,
            httpVersion: "HTTP/1.1",
            headerFields: [
                "Content-Type": mime,
                "Content-Length": "\(data.count)",
                "Cache-Control": "no-store"
            ]
        )!
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        // Synchronous in-memory load finishes immediately.
    }

    private func mimeType(for ext: String) -> String {
        switch ext {
        case "html", "htm": return "text/html; charset=utf-8"
        case "js": return "application/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "ico": return "image/x-icon"
        case "json": return "application/json; charset=utf-8"
        default: return "application/octet-stream"
        }
    }
}

/// Subclass of `WKWebView` providing:
///   1. Native Finder `.html`/`.htm` drag-and-drop (preserving real POSIX file paths for `knownSavePath` & Recent Files).
///   2. Built-in `window.chrome.webview` polyfill injected at `.atDocumentStart` backed by `WKScriptMessageHandler`.
final class CourseWeaverWebView: WKWebView {
    static let schemeName = "cw-app"
    static let virtualHost = "editor.local"
    static let bridgeHandlerName = "cwBridge"

    var onHTMLFilesDropped: (([URL]) -> Void)?

    static func makeConfiguration(
        webRootURL: URL,
        messageHandler: WKScriptMessageHandler
    ) -> WKWebViewConfiguration {
        let cfg = WKWebViewConfiguration()
        cfg.setURLSchemeHandler(AppSchemeHandler(webRootURL: webRootURL), forURLScheme: schemeName)

        let prefs = WKWebpagePreferences()
        prefs.allowsContentJavaScript = true
        cfg.defaultWebpagePreferences = prefs
        cfg.preferences.isElementFullscreenEnabled = true
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.preferences.setValue(true, forKey: "developerExtrasEnabled")

        let ucc = WKUserContentController()
        let bridgeScript = WKUserScript(
            source: injectedBridgeSource,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        ucc.addUserScript(bridgeScript)
        ucc.add(WeakScriptMessageHandler(messageHandler), name: bridgeHandlerName)
        cfg.userContentController = ucc
        return cfg
    }

    override init(frame: NSRect, configuration: WKWebViewConfiguration) {
        super.init(frame: frame, configuration: configuration)
        registerForDraggedTypes([.fileURL])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool {
        return true
    }

    // MARK: - Finder Drag & Drop for HTML Files

    private func droppedHTMLURLs(from sender: NSDraggingInfo) -> [URL] {
        let pb = sender.draggingPasteboard
        let opts: [NSPasteboard.ReadingOptionKey: Any] = [.urlReadingFileURLsOnly: true]
        guard let urls = pb.readObjects(forClasses: [NSURL.self], options: opts) as? [URL] else {
            return []
        }
        return urls.filter { url in
            let ext = url.pathExtension.lowercased()
            return ext == "html" || ext == "htm"
        }
    }

    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
        if !droppedHTMLURLs(from: sender).isEmpty {
            return .copy
        }
        return super.draggingEntered(sender)
    }

    override func draggingUpdated(_ sender: NSDraggingInfo) -> NSDragOperation {
        if !droppedHTMLURLs(from: sender).isEmpty {
            return .copy
        }
        return super.draggingUpdated(sender)
    }

    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        let htmlURLs = droppedHTMLURLs(from: sender)
        if !htmlURLs.isEmpty {
            onHTMLFilesDropped?(htmlURLs)
            return true
        }
        return super.performDragOperation(sender)
    }

    // MARK: - Injected `window.chrome.webview` Bridge Polyfill

    private static let injectedBridgeSource: String = #"""
    (function() {
      if (window.__cwMacBridgeInstalled) return;
      window.__cwMacBridgeInstalled = true;
      window.__cwPlatform = 'macos';

      const listeners = new Set();

      function dispatchHostMessage(raw) {
        const event = { data: raw, type: 'message' };
        Array.from(listeners).forEach(function(fn) {
          try {
            if (typeof fn === 'function') fn(event);
            else if (fn && typeof fn.handleEvent === 'function') fn.handleEvent(event);
          } catch (err) {
            try { console.error('[cwBridge listener error]', err); } catch (_) {}
          }
        });
      }

      window.__cwHostDispatch = dispatchHostMessage;

      window.chrome = window.chrome || {};
      window.chrome.webview = {
        postMessage: function(msg) {
          try {
            const payload = (typeof msg === 'string') ? msg : JSON.stringify(msg);
            window.webkit.messageHandlers.cwBridge.postMessage(payload);
          } catch (err) {
            try { console.error('[cwBridge postMessage error]', err); } catch (_) {}
          }
        },
        addEventListener: function(type, fn) {
          if (type === 'message' && fn) listeners.add(fn);
        },
        removeEventListener: function(type, fn) {
          if (type === 'message' && fn) listeners.delete(fn);
        }
      };

      // Add macOS platform class once DOM is ready for crisp Apple typography
      document.addEventListener('DOMContentLoaded', function() {
        try { document.documentElement.classList.add('cw-macos'); } catch (_) {}
      }, { once: true });
    })();
    """#
}
