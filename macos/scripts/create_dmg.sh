#!/usr/bin/env bash
# Package CourseWeaver.app into a styled Universal macOS .dmg installer image.
# Uses only built-in macOS tools (hdiutil, osascript, swiftc/CoreGraphics).
set -euo pipefail

APP_PATH="${1:?Usage: create_dmg.sh <path/to/CourseWeaver.app> <output.dmg> [volume_name]}"
OUT_DMG="${2:?Usage: create_dmg.sh <path/to/CourseWeaver.app> <output.dmg> [volume_name]}"
VOL_NAME="${3:-CourseWeaver}"

if [ ! -d "$APP_PATH" ]; then
  echo "ERROR: App bundle not found: $APP_PATH" >&2
  exit 1
fi

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/cw_dmg_XXXXXX")"
STAGING_DIR="${WORK_DIR}/staging"
RW_DMG="${WORK_DIR}/rw.dmg"
BG_PNG="${WORK_DIR}/background.png"
MOUNT_POINT=""

cleanup() {
  if [ -n "$MOUNT_POINT" ] && [ -d "$MOUNT_POINT" ]; then
    hdiutil detach "$MOUNT_POINT" -force >/dev/null 2>&1 || true
  fi
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

mkdir -p "$STAGING_DIR/.background"
ditto "$APP_PATH" "$STAGING_DIR/CourseWeaver.app"
ln -s /Applications "$STAGING_DIR/Applications"

# Render a crisp Retina DMG background image (660x400 @2x = 1320x800) with subtle CourseWeaver brand palette & arrow
cat > "${WORK_DIR}/render_bg.swift" <<'SWIFT'
import AppKit

let outPath = CommandLine.arguments[1]
let w = 1320, h = 800
let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil, pixelsWide: w, pixelsHigh: h,
    bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
    colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
)!
NSGraphicsContext.saveGraphicsState()
let ctx = NSGraphicsContext(bitmapImageRep: rep)!
NSGraphicsContext.current = ctx
let cg = ctx.cgContext
cg.scaleBy(x: 2.0, y: 2.0)

// Soft mint-emerald Apple-style backdrop gradient
let colors = [
    NSColor(calibratedRed: 0.96, green: 0.985, blue: 0.975, alpha: 1).cgColor,
    NSColor(calibratedRed: 0.89, green: 0.955, blue: 0.93, alpha: 1).cgColor,
] as CFArray
let grad = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors, locations: [0, 1])!
cg.drawLinearGradient(grad, start: CGPoint(x: 0, y: 400), end: CGPoint(x: 660, y: 0), options: [])

// Subtle bottom card strip
cg.setFillColor(NSColor(calibratedRed: 1, green: 1, blue: 1, alpha: 0.55).cgColor)
cg.fill(CGRect(x: 0, y: 0, width: 660, height: 58))
cg.setStrokeColor(NSColor(calibratedRed: 0.04, green: 0.41, blue: 0.35, alpha: 0.12).cgColor)
cg.setLineWidth(1)
cg.move(to: CGPoint(x: 0, y: 58))
cg.addLine(to: CGPoint(x: 660, y: 58))
cg.strokePath()

// Clean drag arrow between App (left) and Applications (right)
let arrowY: CGFloat = 212
cg.setStrokeColor(NSColor(calibratedRed: 0.04, green: 0.41, blue: 0.35, alpha: 0.55).cgColor)
cg.setLineWidth(3.5)
cg.setLineCap(.round)
cg.setLineJoin(.round)
cg.move(to: CGPoint(x: 282, y: arrowY))
cg.addLine(to: CGPoint(x: 374, y: arrowY))
cg.move(to: CGPoint(x: 358, y: arrowY + 13))
cg.addLine(to: CGPoint(x: 376, y: arrowY))
cg.addLine(to: CGPoint(x: 358, y: arrowY - 13))
cg.strokePath()

// Bottom instruction text
let title = "将 CourseWeaver 拖入 Applications 文件夹即可安装  ·  Universal (Apple Silicon + Intel)"
let attrs: [NSAttributedString.Key: Any] = [
    .font: NSFont.systemFont(ofSize: 12.5, weight: .medium),
    .foregroundColor: NSColor(calibratedRed: 0.10, green: 0.30, blue: 0.25, alpha: 0.85)
]
let sz = (title as NSString).size(withAttributes: attrs)
(title as NSString).draw(at: NSPoint(x: (660 - sz.width) / 2.0, y: 21), withAttributes: attrs)

NSGraphicsContext.restoreGraphicsState()
let png = rep.representation(using: .png, properties: [:])!
try png.write(to: URL(fileURLWithPath: outPath))
SWIFT

xcrun swiftc "${WORK_DIR}/render_bg.swift" -o "${WORK_DIR}/render_bg"
"${WORK_DIR}/render_bg" "$BG_PNG"
cp "$BG_PNG" "$STAGING_DIR/.background/background.png"

# Optional DMG volume icon
if [ -f "$APP_PATH/Contents/Resources/AppIcon.icns" ]; then
  cp "$APP_PATH/Contents/Resources/AppIcon.icns" "$STAGING_DIR/.VolumeIcon.icns"
fi

# Calculate image size with generous headroom for HFS+ metadata + .DS_Store
APP_SIZE_KB="$(du -sk "$STAGING_DIR" | awk '{print $1}')"
DMG_SIZE_MB=$(( (APP_SIZE_KB / 1024) + 32 ))

hdiutil create \
  -volname "$VOL_NAME" \
  -srcfolder "$STAGING_DIR" \
  -fs HFS+ \
  -fsargs "-c c=64,a=16,e=16" \
  -format UDRW \
  -size "${DMG_SIZE_MB}m" \
  "$RW_DMG" >/dev/null

# Mount RW image and apply Finder layout cleanly (non-fatal if GUI Finder is unavailable)
ATTACH_OUT="$(hdiutil attach -readwrite -noverify -noautoopen "$RW_DMG")"
MOUNT_POINT="$(echo "$ATTACH_OUT" | awk -F'\t' '/\/Volumes\// {print $NF; exit}')"

if [ -n "$MOUNT_POINT" ] && [ -d "$MOUNT_POINT" ]; then
  # Set custom volume icon flag if SetFile exists
  if command -v SetFile >/dev/null 2>&1 && [ -f "$MOUNT_POINT/.VolumeIcon.icns" ]; then
    SetFile -c icnC "$MOUNT_POINT/.VolumeIcon.icns" || true
    SetFile -a C "$MOUNT_POINT" || true
  fi

  # Apply polished Finder window geometry & icon positions
  osascript <<EOF >/dev/null 2>&1 || true
tell application "Finder"
  tell disk "$VOL_NAME"
    open
    set current view of container window to icon view
    set toolbar visible of container window to false
    set statusbar visible of container window to false
    set the bounds of container window to {180, 140, 840, 540}
    set viewOptions to the icon view options of container window
    set arrangement of viewOptions to not arranged
    set icon size of viewOptions to 116
    set text size of viewOptions to 13
    set background picture of viewOptions to file ".background:background.png"
    set position of item "CourseWeaver.app" of container window to {175, 190}
    set position of item "Applications" of container window to {485, 190}
    close
    open
    update without registering applications
    delay 1
    close
  end tell
end tell
EOF

  sync
  sleep 1
  hdiutil detach "$MOUNT_POINT" >/dev/null 2>&1 || hdiutil detach "$MOUNT_POINT" -force >/dev/null 2>&1
  MOUNT_POINT=""
fi

mkdir -p "$(dirname "$OUT_DMG")"
rm -f "$OUT_DMG"
hdiutil convert "$RW_DMG" -format UDZO -imagekey zlib-level=9 -o "$OUT_DMG" >/dev/null
hdiutil verify "$OUT_DMG" >/dev/null

echo "Created Universal DMG: $OUT_DMG ($(du -h "$OUT_DMG" | awk '{print $1}'))"
