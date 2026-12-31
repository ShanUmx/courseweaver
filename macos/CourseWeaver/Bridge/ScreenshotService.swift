import AppKit
import WebKit

/// Native macOS screenshot & annotated evidence image renderer.
/// Uses `WKWebView.takeSnapshot` + CoreGraphics — zero macOS Screen Recording TCC permission required!
enum ScreenshotService {

    /// Capture the full WKWebView or a CSS-coordinate rectangle cropped from it, returning PNG base64.
    static func captureWebViewBase64(
        webView: WKWebView,
        cropX: Double,
        cropY: Double,
        cropW: Double,
        cropH: Double,
        fullWebView: Bool,
        completion: @escaping (Result<String, Error>) -> Void
    ) {
        let cfg = WKSnapshotConfiguration()
        cfg.rect = webView.bounds

        webView.takeSnapshot(with: cfg) { image, error in
            if let error = error {
                completion(.failure(error))
                return
            }
            guard let image = image, let cgFull = cgImage(from: image) else {
                completion(.failure(NSError(domain: "CourseWeaver", code: 1, userInfo: [NSLocalizedDescriptionKey: "无法截取网页画面"])))
                return
            }

            if fullWebView {
                guard let png = pngData(from: cgFull) else {
                    completion(.failure(NSError(domain: "CourseWeaver", code: 2, userInfo: [NSLocalizedDescriptionKey: "PNG 编码失败"])))
                    return
                }
                completion(.success(png.base64EncodedString()))
                return
            }

            queryViewportSize(webView: webView) { vpW, vpH in
                let scaleX = Double(cgFull.width) / max(1.0, vpW)
                let scaleY = Double(cgFull.height) / max(1.0, vpH)

                let rx = max(0, min(cgFull.width - 1, Int(round(cropX * scaleX))))
                let ry = max(0, min(cgFull.height - 1, Int(round(cropY * scaleY))))
                let rw = max(10, min(cgFull.width - rx, Int(round(cropW * scaleX))))
                let rh = max(10, min(cgFull.height - ry, Int(round(cropH * scaleY))))

                let cropRect = CGRect(x: rx, y: ry, width: rw, height: rh)
                let targetCG = cgFull.cropping(to: cropRect) ?? cgFull
                guard let png = pngData(from: targetCG) else {
                    completion(.failure(NSError(domain: "CourseWeaver", code: 3, userInfo: [NSLocalizedDescriptionKey: "裁剪截图编码失败"])))
                    return
                }
                completion(.success(png.base64EncodedString()))
            }
        }
    }

    /// Capture an annotated evidence screenshot with numbered red highlight boxes, saved directly to `outPath`.
    static func captureEvidenceShot(
        webView: WKWebView,
        outPath rawOutPath: String,
        boxes: [[String: Any]],
        cropX: Double,
        cropY: Double,
        cropW: Double,
        cropH: Double,
        completion: @escaping (String) -> Void
    ) {
        let outPath = JSONHelpers.normalizeMacPath(rawOutPath)
        let cfg = WKSnapshotConfiguration()
        cfg.rect = webView.bounds

        webView.takeSnapshot(with: cfg) { image, error in
            if let error = error {
                completion(JSONHelpers.serialize(["ok": false, "error": error.localizedDescription]))
                return
            }
            guard let image = image, let cgFull = cgImage(from: image) else {
                completion(JSONHelpers.serialize(["ok": false, "error": "浏览器截图失败"]))
                return
            }

            queryViewportSize(webView: webView) { vpW, vpH in
                let scaleX = Double(cgFull.width) / max(1.0, vpW)
                let scaleY = Double(cgFull.height) / max(1.0, vpH)

                var cx = max(0, Int(round(cropX * scaleX)))
                var cy = max(0, Int(round(cropY * scaleY)))
                var cw = min(cgFull.width - cx, max(10, Int(round(cropW * scaleX))))
                var ch = min(cgFull.height - cy, max(10, Int(round(cropH * scaleY))))
                if cw < 10 || ch < 10 {
                    cx = 0; cy = 0; cw = cgFull.width; ch = cgFull.height
                }

                let cropRect = CGRect(x: cx, y: cy, width: cw, height: ch)
                guard let cropped = cgFull.cropping(to: cropRect) else {
                    completion(JSONHelpers.serialize(["ok": false, "error": "裁剪画布区域失败"]))
                    return
                }

                guard let rep = NSBitmapImageRep(
                    bitmapDataPlanes: nil,
                    pixelsWide: cw,
                    pixelsHigh: ch,
                    bitsPerSample: 8,
                    samplesPerPixel: 4,
                    hasAlpha: true,
                    isPlanar: false,
                    colorSpaceName: .deviceRGB,
                    bytesPerRow: 0,
                    bitsPerPixel: 0
                ), let nsCtx = NSGraphicsContext(bitmapImageRep: rep) else {
                    completion(JSONHelpers.serialize(["ok": false, "error": "图形上下文创建失败"]))
                    return
                }

                NSGraphicsContext.saveGraphicsState()
                NSGraphicsContext.current = nsCtx
                let cg = nsCtx.cgContext
                // Flip coordinate system to top-left origin so drawing matches CSS box coordinates directly
                cg.draw(cropped, in: CGRect(x: 0, y: 0, width: cw, height: ch))
                cg.translateBy(x: 0, y: CGFloat(ch))
                cg.scaleBy(x: 1, y: -1)

                let s = CGFloat(scaleX)
                let pad = 4.0 * s
                for (index, box) in boxes.enumerated() {
                    let bx = CGFloat((box["x"] as? Double ?? Double(box["x"] as? Int ?? 0)) * scaleX) - CGFloat(cx)
                    let by = CGFloat((box["y"] as? Double ?? Double(box["y"] as? Int ?? 0)) * scaleY) - CGFloat(cy)
                    let bw = CGFloat((box["w"] as? Double ?? Double(box["w"] as? Int ?? 0)) * scaleX)
                    let bh = CGFloat((box["h"] as? Double ?? Double(box["h"] as? Int ?? 0)) * scaleY)

                    let highlightRect = CGRect(x: bx - pad, y: by - pad, width: bw + pad * 2, height: bh + pad * 2)
                    cg.setFillColor(NSColor(red: 239/255, green: 68/255, blue: 68/255, alpha: 42/255).cgColor)
                    cg.fill(highlightRect)
                    cg.setStrokeColor(NSColor(red: 220/255, green: 37/255, blue: 37/255, alpha: 1).cgColor)
                    cg.setLineWidth(max(2.0, 3.0 * s))
                    cg.stroke(highlightRect)

                    // Numbered circular badge at top-left
                    let radius = max(14.0, 18.0 * s)
                    let badgeCX = max(radius + 2, highlightRect.minX - radius * 0.4)
                    let badgeCY = max(radius + 2, highlightRect.minY - radius * 0.5)
                    let circleRect = CGRect(x: badgeCX - radius, y: badgeCY - radius, width: radius * 2, height: radius * 2)
                    cg.setFillColor(NSColor(red: 220/255, green: 38/255, blue: 38/255, alpha: 1).cgColor)
                    cg.fillEllipse(in: circleRect)
                    cg.setStrokeColor(NSColor.white.cgColor)
                    cg.setLineWidth(2.0)
                    cg.strokeEllipse(in: circleRect)

                    // Draw badge number centered (unflip locally for NSAttributedString)
                    let numStr = "\(index + 1)"
                    let font = NSFont.boldSystemFont(ofSize: max(12.0, 15.0 * s))
                    let attrs: [NSAttributedString.Key: Any] = [
                        .font: font,
                        .foregroundColor: NSColor.white
                    ]
                    let size = (numStr as NSString).size(withAttributes: attrs)
                    cg.saveGState()
                    cg.translateBy(x: badgeCX, y: badgeCY)
                    cg.scaleBy(x: 1, y: -1)
                    (numStr as NSString).draw(
                        at: NSPoint(x: -size.width / 2.0, y: -size.height / 2.0),
                        withAttributes: attrs
                    )
                    cg.restoreGState()
                }
                NSGraphicsContext.restoreGraphicsState()

                guard let png = rep.representation(using: .png, properties: [:]) else {
                    completion(JSONHelpers.serialize(["ok": false, "error": "PNG 导出失败"]))
                    return
                }
                do {
                    let outURL = URL(fileURLWithPath: outPath)
                    try FileManager.default.createDirectory(at: outURL.deletingLastPathComponent(), withIntermediateDirectories: true)
                    try png.write(to: outURL, options: [.atomic])
                    completion(JSONHelpers.serialize(["ok": true, "path": outPath]))
                } catch {
                    completion(JSONHelpers.serialize(["ok": false, "error": error.localizedDescription]))
                }
            }
        }
    }

    /// Capture the full native macOS window (including titlebar, native tab strip, and WebView content)
    /// by compositing the window's theme frame + live WKWebView snapshot.
    static func captureNativeWindowBase64(
        window: NSWindow,
        webView: WKWebView,
        completion: @escaping (Result<String, Error>) -> Void
    ) {
        let frameView = window.contentView?.superview ?? window.contentView
        guard let rootView = frameView else {
            captureWebViewBase64(webView: webView, cropX: 0, cropY: 0, cropW: 0, cropH: 0, fullWebView: true, completion: completion)
            return
        }

        let bounds = rootView.bounds
        guard let windowRep = rootView.bitmapImageRepForCachingDisplay(in: bounds) else {
            captureWebViewBase64(webView: webView, cropX: 0, cropY: 0, cropW: 0, cropH: 0, fullWebView: true, completion: completion)
            return
        }
        rootView.cacheDisplay(in: bounds, to: windowRep)

        let cfg = WKSnapshotConfiguration()
        cfg.rect = webView.bounds
        webView.takeSnapshot(with: cfg) { webImage, _ in
            if let webImage = webImage, let ctx = NSGraphicsContext(bitmapImageRep: windowRep) {
                let webFrameInRoot = webView.convert(webView.bounds, to: rootView)
                NSGraphicsContext.saveGraphicsState()
                NSGraphicsContext.current = ctx
                webImage.draw(in: webFrameInRoot)
                NSGraphicsContext.restoreGraphicsState()
            }
            guard let png = windowRep.representation(using: .png, properties: [:]) else {
                completion(.failure(NSError(domain: "CourseWeaver", code: 4, userInfo: [NSLocalizedDescriptionKey: "窗口截图编码失败"])))
                return
            }
            completion(.success(png.base64EncodedString()))
        }
    }

    private static func queryViewportSize(webView: WKWebView, completion: @escaping (Double, Double) -> Void) {
        let fallbackW = max(1.0, Double(webView.bounds.width))
        let fallbackH = max(1.0, Double(webView.bounds.height))
        webView.evaluateJavaScript("[window.innerWidth, window.innerHeight]") { result, _ in
            if let arr = result as? [NSNumber], arr.count == 2 {
                let w = arr[0].doubleValue
                let h = arr[1].doubleValue
                completion(w > 10 ? w : fallbackW, h > 10 ? h : fallbackH)
            } else {
                completion(fallbackW, fallbackH)
            }
        }
    }

    private static func cgImage(from image: NSImage) -> CGImage? {
        var rect = CGRect(origin: .zero, size: image.size)
        return image.cgImage(forProposedRect: &rect, context: nil, hints: nil)
    }

    private static func pngData(from cgImage: CGImage) -> Data? {
        let rep = NSBitmapImageRep(cgImage: cgImage)
        return rep.representation(using: .png, properties: [:])
    }
}
