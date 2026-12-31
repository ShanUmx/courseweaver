#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build CourseWeaver Universal macOS App (arm64 + x86_64) and package into a .dmg fat bundle.

Usage:
    python3 macos/scripts/build_macos.py              # full build + Universal DMG + verification
    python3 macos/scripts/build_macos.py --no-dmg     # build Universal .app only
    python3 macos/scripts/build_macos.py --sign "<identity>"  # custom Developer ID / local cert
"""
import hashlib
import os
import re
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
MACOS_DIR = os.path.dirname(HERE)
ROOT = os.path.dirname(MACOS_DIR)
APP_JS_DIR = os.path.join(ROOT, "src", "app")
BUILD_DIR = os.path.join(ROOT, "build")
DERIVED_DIR = os.path.join(BUILD_DIR, "macos_derived")
RELEASE_DIR = os.path.join(ROOT, "release")
MCP_SRC = os.path.join(ROOT, "mcp", "courseware_workbench_mcp.js")
PROJ_PATH = os.path.join(MACOS_DIR, "CourseWeaver.xcodeproj")
ENTITLEMENTS = os.path.join(MACOS_DIR, "CourseWeaver", "CourseWeaver.entitlements")
VERSION = "1.8.6"

JS_MODULES = (
    "wb_core.js", "wb_annotations.js", "wb_ui.js", "wb_loop.js", "wb_mcp_client.js",
    "wb_markup.js", "wb_ps_tools.js", "wb_format_tool.js", "wb_tool_arbiter.js",
    "wb_recent.js", "wb_pro_suite.js", "wb_diff_review.js", "wb_locate_page.js",
    "wb_page_box.js", "wb_thumb_fix.js", "wb_stability.js", "wb_mcp_pro.js",
    "wb_disabled_pages.js", "wb_motion.js", "wb_settings.js", "wb_multiwindow.js",
)


def run_syntax_gates():
    node = shutil.which("node")
    if not node:
        for cand in ("/opt/homebrew/bin/node", "/usr/local/bin/node", os.path.expanduser("~/.local/bin/node")):
            if os.path.isfile(cand):
                node = cand
                break
    if not node:
        raise SystemExit("FATAL: node not found; required for JS syntax verification")

    subprocess.check_call([node, "--check", MCP_SRC], cwd=ROOT)
    for js_name in JS_MODULES:
        p = os.path.join(APP_JS_DIR, js_name)
        if not os.path.isfile(p) or os.path.getsize(p) < 1000:
            raise SystemExit("FATAL: missing or truncated JS module: " + p)
        subprocess.check_call([node, "--check", p], cwd=ROOT)

    html_text = open(os.path.join(BUILD_DIR, "app.html"), encoding="utf-8").read()
    scripts = [
        m.group(1)
        for m in re.finditer(r"<script(?![^>]*application/json)[^>]*>([\s\S]*?)</script>", html_text)
        if len(m.group(1).strip()) > 100
    ]
    for code in scripts:
        fd, tmp = tempfile.mkstemp(suffix=".js")
        os.close(fd)
        try:
            with open(tmp, "w", encoding="utf-8") as f:
                f.write(code)
            subprocess.check_call([node, "--check", tmp], cwd=ROOT)
        finally:
            try:
                os.remove(tmp)
            except OSError:
                pass
    print(f"[1/6] Syntax gates passed ({len(JS_MODULES)} modules + assembled app.html + MCP server).")


def ensure_assets_and_project():
    subprocess.check_call([sys.executable, os.path.join(ROOT, "shell", "prepare_assets.py"), "--html-only"], cwd=ROOT)
    run_syntax_gates()

    icns = os.path.join(MACOS_DIR, "CourseWeaver", "Resources", "AppIcon.icns")
    if not os.path.isfile(icns):
        subprocess.check_call([sys.executable, os.path.join(HERE, "generate_icons.py")], cwd=ROOT)
    print("[2/6] Icons & AppIcon.icns verified.")

    subprocess.check_call([sys.executable, os.path.join(HERE, "generate_xcodeproj.py")], cwd=ROOT)
    print("[3/6] Xcode project verified.")


def build_universal_app(sign_identity: str) -> str:
    os.makedirs(DERIVED_DIR, exist_ok=True)
    os.makedirs(RELEASE_DIR, exist_ok=True)

    cmd = [
        "xcodebuild",
        "-project", PROJ_PATH,
        "-scheme", "CourseWeaver",
        "-configuration", "Release",
        "-derivedDataPath", DERIVED_DIR,
        "ARCHS=arm64 x86_64",
        "ONLY_ACTIVE_ARCH=NO",
        f"CODE_SIGN_IDENTITY={sign_identity}",
        "CODE_SIGNING_REQUIRED=NO",
        "CODE_SIGNING_ALLOWED=NO",
        "clean",
        "build",
    ]
    print("[4/6] Building Universal Binary (arm64 + x86_64) via xcodebuild...")
    subprocess.check_call(cmd, cwd=ROOT)

    built_app = os.path.join(DERIVED_DIR, "Build", "Products", "Release", "CourseWeaver.app")
    if not os.path.isdir(built_app):
        raise SystemExit("FATAL: Built CourseWeaver.app not found at " + built_app)

    release_app = os.path.join(RELEASE_DIR, "CourseWeaver.app")
    if os.path.exists(release_app):
        shutil.rmtree(release_app)
    subprocess.check_call(["ditto", built_app, release_app])

    # Verify Universal Mach-O architectures via lipo
    bin_path = os.path.join(release_app, "Contents", "MacOS", "CourseWeaver")
    lipo_out = subprocess.check_output(["lipo", "-info", bin_path], text=True).strip()
    print("      lipo -info:", lipo_out)
    if "arm64" not in lipo_out or "x86_64" not in lipo_out:
        raise SystemExit(f"FATAL: Expected Universal binary (arm64 + x86_64), got: {lipo_out}")

    # Verify bundled web & MCP resources
    for rel in (
        os.path.join("Contents", "Resources", "web", "app.html"),
        os.path.join("Contents", "Resources", "mcp", "courseware_workbench_mcp.js"),
        os.path.join("Contents", "Resources", "AppIcon.icns"),
    ):
        full = os.path.join(release_app, rel)
        if not os.path.isfile(full):
            raise SystemExit("FATAL: Missing bundled resource: " + full)

    # Code sign cleanly
    sign_cmd = ["codesign", "--force", "--deep", "--sign", sign_identity, "--entitlements", ENTITLEMENTS]
    if sign_identity != "-":
        sign_cmd += ["--options", "runtime", "--timestamp"]
    sign_cmd.append(release_app)
    subprocess.check_call(sign_cmd)
    subprocess.check_call(["codesign", "--verify", "--deep", "--strict", "--verbose=2", release_app])
    print(f"[5/6] Signed & verified Universal bundle -> {release_app}")
    return release_app


def package_dmg(release_app: str) -> str:
    dmg_path = os.path.join(RELEASE_DIR, f"CourseWeaver-v{VERSION}-macos-universal.dmg")
    script = os.path.join(HERE, "create_dmg.sh")
    os.chmod(script, 0o755)
    subprocess.check_call([script, release_app, dmg_path, "CourseWeaver"])

    h = hashlib.sha256()
    with open(dmg_path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    digest = h.hexdigest()
    sha_path = dmg_path + ".sha256"
    with open(sha_path, "w", encoding="utf-8") as f:
        f.write(f"{digest}  {os.path.basename(dmg_path)}\n")
    print(f"[6/6] Universal DMG ready -> {dmg_path} ({os.path.getsize(dmg_path) / (1024 * 1024):.2f} MB)")
    print(f"      SHA-256: {digest}")
    return dmg_path


def main():
    no_dmg = "--no-dmg" in sys.argv
    sign_identity = "-"
    if "--sign" in sys.argv:
        idx = sys.argv.index("--sign")
        if idx + 1 < len(sys.argv):
            sign_identity = sys.argv[idx + 1]

    ensure_assets_and_project()
    release_app = build_universal_app(sign_identity)
    if not no_dmg:
        package_dmg(release_app)


if __name__ == "__main__":
    main()
