#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Render shell/icon.svg into macOS AppIcon.appiconset (Asset Catalog) and AppIcon.icns.

Uses Apple WebKit (WKWebView) via Swift for pixel-accurate SVG filter/gradient rendering,
followed by macOS `sips` and `iconutil`. Zero external dependencies.
"""
import json
import os
import shutil
import subprocess
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SVG_PATH = os.path.join(ROOT, "shell", "icon.svg")
ASSETS_DIR = os.path.join(ROOT, "macos", "CourseWeaver", "Assets.xcassets")
APPICONSET_DIR = os.path.join(ASSETS_DIR, "AppIcon.appiconset")
RESOURCES_DIR = os.path.join(ROOT, "macos", "CourseWeaver", "Resources")
ICNS_PATH = os.path.join(RESOURCES_DIR, "AppIcon.icns")

ICON_SPECS = [
    ("icon_16x16.png", 16, "16x16", "1x"),
    ("icon_16x16@2x.png", 32, "16x16", "2x"),
    ("icon_32x32.png", 32, "32x32", "1x"),
    ("icon_32x32@2x.png", 64, "32x32", "2x"),
    ("icon_128x128.png", 128, "128x128", "1x"),
    ("icon_128x128@2x.png", 256, "128x128", "2x"),
    ("icon_256x256.png", 256, "256x256", "1x"),
    ("icon_256x256@2x.png", 512, "256x256", "2x"),
    ("icon_512x512.png", 512, "512x512", "1x"),
    ("icon_512x512@2x.png", 1024, "512x512", "2x"),
]

SWIFT_RENDERER = r'''
import AppKit
import WebKit

let args = CommandLine.arguments
guard args.count >= 3 else { exit(2) }
let svgPath = args[1]
let outPng = args[2]
let svg = try String(contentsOfFile: svgPath, encoding: .utf8)

// Apple HIG macOS icon proportions: ~864px visual tile centered inside 1024x1024 transparent canvas
// with subtle macOS dock drop-shadow.
let html = """
<!doctype html>
<html>
<head><meta charset="utf-8"><style>
html, body {
    margin: 0; padding: 0; width: 1024px; height: 1024px;
    background: transparent; overflow: hidden;
    display: flex; align-items: center; justify-content: center;
}
.wrap {
    width: 900px; height: 900px;
    filter: drop-shadow(0 18px 26px rgba(3, 30, 24, 0.28));
}
.wrap svg { width: 100%; height: 100%; display: block; }
</style></head>
<body><div class="wrap">\(svg)</div></body>
</html>
"""

class Renderer: NSObject, WKNavigationDelegate {
    let wv: WKWebView
    let outPath: String
    init(outPath: String) {
        self.outPath = outPath
        let cfg = WKWebViewConfiguration()
        self.wv = WKWebView(frame: NSRect(x: 0, y: 0, width: 1024, height: 1024), configuration: cfg)
        super.init()
        self.wv.setValue(false, forKey: "drawsBackground")
        self.wv.navigationDelegate = self
    }
    func start(html: String) {
        wv.loadHTMLString(html, baseURL: nil)
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
            let snapCfg = WKSnapshotConfiguration()
            snapCfg.rect = CGRect(x: 0, y: 0, width: 1024, height: 1024)
            snapCfg.snapshotWidth = NSNumber(value: 1024)
            self.wv.takeSnapshot(with: snapCfg) { image, error in
                guard let image = image,
                      let tiff = image.tiffRepresentation,
                      let rep = NSBitmapImageRep(data: tiff) else {
                    fputs("Snapshot failed: \(String(describing: error))\n", stderr)
                    exit(1)
                }
                // Ensure exact 1024x1024 pixel dimensions regardless of display backing scale
                let finalRep = NSBitmapImageRep(
                    bitmapDataPlanes: nil, pixelsWide: 1024, pixelsHigh: 1024,
                    bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                    colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
                )!
                NSGraphicsContext.saveGraphicsState()
                let ctx = NSGraphicsContext(bitmapImageRep: finalRep)!
                NSGraphicsContext.current = ctx
                ctx.imageInterpolation = .high
                rep.draw(in: NSRect(x: 0, y: 0, width: 1024, height: 1024))
                NSGraphicsContext.restoreGraphicsState()
                guard let png = finalRep.representation(using: .png, properties: [:]) else { exit(1) }
                do {
                    try png.write(to: URL(fileURLWithPath: self.outPath))
                    NSApp.terminate(nil)
                } catch {
                    fputs("Write failed: \(error)\n", stderr)
                    exit(1)
                }
            }
        }
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let r = Renderer(outPath: outPng)
r.start(html: html)
DispatchQueue.main.asyncAfter(deadline: .now() + 15) { fputs("Timeout\n", stderr); exit(1) }
app.run()
'''


def main():
    os.makedirs(APPICONSET_DIR, exist_ok=True)
    os.makedirs(RESOURCES_DIR, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="cw_icongen_") as tmp:
        swift_src = os.path.join(tmp, "render_icon.swift")
        swift_bin = os.path.join(tmp, "render_icon")
        master_png = os.path.join(tmp, "icon_1024.png")
        iconset_dir = os.path.join(tmp, "AppIcon.iconset")
        os.makedirs(iconset_dir, exist_ok=True)

        with open(swift_src, "w", encoding="utf-8") as f:
            f.write(SWIFT_RENDERER)

        subprocess.check_call(["xcrun", "swiftc", swift_src, "-o", swift_bin])
        subprocess.check_call([swift_bin, SVG_PATH, master_png])

        if not os.path.isfile(master_png):
            raise SystemExit("Master 1024px icon PNG was not created")

        # Generate all required sizes for both .iconset and .appiconset
        images_meta = []
        for fname, px, size_str, scale_str in ICON_SPECS:
            out_iconset = os.path.join(iconset_dir, fname)
            out_xcasset = os.path.join(APPICONSET_DIR, fname)
            if px == 1024:
                shutil.copy2(master_png, out_iconset)
            else:
                subprocess.check_call(
                    ["sips", "-z", str(px), str(px), master_png, "--out", out_iconset],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
            shutil.copy2(out_iconset, out_xcasset)
            images_meta.append({
                "filename": fname,
                "idiom": "mac",
                "scale": scale_str,
                "size": size_str,
            })

        # Write Assets.xcassets metadata
        with open(os.path.join(ASSETS_DIR, "Contents.json"), "w", encoding="utf-8") as f:
            json.dump({"info": {"author": "xcode", "version": 1}}, f, indent=2)
            f.write("\n")

        with open(os.path.join(APPICONSET_DIR, "Contents.json"), "w", encoding="utf-8") as f:
            json.dump({"images": images_meta, "info": {"author": "xcode", "version": 1}}, f, indent=2)
            f.write("\n")

        # Compile .icns via Apple iconutil
        subprocess.check_call(["iconutil", "-c", "icns", iconset_dir, "-o", ICNS_PATH])
        print(f"Generated {ICNS_PATH} ({os.path.getsize(ICNS_PATH) // 1024} KB) and {APPICONSET_DIR}")


if __name__ == "__main__":
    main()
