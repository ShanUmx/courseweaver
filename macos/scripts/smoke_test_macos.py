#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""End-to-end macOS Universal App & DMG smoke test.

Verifies:
  1. Universal Mach-O binary (`x86_64` + `arm64`) and valid code signature.
  2. DMG mounts cleanly, contains Universal `CourseWeaver.app` + `Applications` symlink.
  3. Live app launch with 66-page fixture opens HTML, boots WKWebView + HTTP bridge (`/health`, `/exec`).
  4. Page rendering, navigation, edit + undo, canvas screenshot, native window screenshot.
  5. MCP stdio server (`courseware_workbench_mcp.js`) discovers the running macOS tab and executes tools.
"""
import json
import os
import plistlib
import shutil
import signal
import subprocess
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RELEASE_DIR = os.path.join(ROOT, "release")
APP_PATH = os.path.join(RELEASE_DIR, "CourseWeaver.app")
DMG_PATH = os.path.join(RELEASE_DIR, "CourseWeaver-v1.8.6-macos-universal.dmg")
FIXTURE = os.path.join(ROOT, "tests", "fixtures", "deck_66_pages.html")
PORTS_DIR = os.path.expanduser("~/Library/Application Support/CourseWeaver/mcp/ports")
MCP_SCRIPT = os.path.expanduser("~/Library/Application Support/CourseWeaver/mcp/courseware_workbench_mcp.js")


def http_get_json(url, timeout=3):
    with urllib.request.urlopen(url, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def http_post_json(url, payload, timeout=30):
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def verify_bundle(app_path: str):
    bin_path = os.path.join(app_path, "Contents", "MacOS", "CourseWeaver")
    lipo_out = subprocess.check_output(["lipo", "-info", bin_path], text=True).strip()
    assert "arm64" in lipo_out and "x86_64" in lipo_out, f"Not Universal: {lipo_out}"
    subprocess.check_call(["codesign", "--verify", "--deep", "--strict", app_path])

    plist_path = os.path.join(app_path, "Contents", "Info.plist")
    with open(plist_path, "rb") as f:
        info = plistlib.load(f)
    assert info["CFBundleIdentifier"] == "io.github.shanumx.courseweaver"
    assert info["CFBundleShortVersionString"] == "1.8.6"
    assert info["LSMinimumSystemVersion"] == "13.0"
    assert os.path.isfile(os.path.join(app_path, "Contents", "Resources", "web", "app.html"))
    assert os.path.isfile(os.path.join(app_path, "Contents", "Resources", "mcp", "courseware_workbench_mcp.js"))
    assert os.path.isfile(os.path.join(app_path, "Contents", "Resources", "AppIcon.icns"))
    print(f"  [PASS] Bundle verified ({lipo_out})")


def verify_dmg():
    assert os.path.isfile(DMG_PATH), f"DMG missing: {DMG_PATH}"
    subprocess.check_call(["hdiutil", "verify", DMG_PATH], stdout=subprocess.DEVNULL)
    out = subprocess.check_output(["hdiutil", "attach", "-readonly", "-nobrowse", "-noverify", DMG_PATH], text=True)
    mnt = None
    for line in out.splitlines():
        if "/Volumes/" in line:
            mnt = line.split("\t")[-1].strip()
            break
    assert mnt and os.path.isdir(mnt), f"Failed to mount DMG: {out}"
    try:
        app_in_dmg = os.path.join(mnt, "CourseWeaver.app")
        apps_link = os.path.join(mnt, "Applications")
        assert os.path.isdir(app_in_dmg), "CourseWeaver.app missing inside DMG"
        assert os.path.islink(apps_link) and os.readlink(apps_link) == "/Applications", "Applications symlink missing"
        verify_bundle(app_in_dmg)
        print(f"  [PASS] DMG mounted & verified cleanly at {mnt}")
    finally:
        subprocess.run(["hdiutil", "detach", mnt, "-force"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def verify_live_app_and_mcp():
    bin_path = os.path.join(APP_PATH, "Contents", "MacOS", "CourseWeaver")
    env = os.environ.copy()
    env["CW_ALLOW_MULTI_INSTANCE"] = "1"
    proc = subprocess.Popen([bin_path, FIXTURE], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    try:
        # Wait for our PID's registry file in Application Support/CourseWeaver/mcp/ports
        port = None
        tab_id = None
        deadline = time.time() + 20
        while time.time() < deadline:
            if proc.poll() is not None:
                err = proc.stderr.read().decode("utf-8", "replace")
                raise AssertionError(f"App exited prematurely ({proc.returncode}): {err}")
            if os.path.isdir(PORTS_DIR):
                for fn in os.listdir(PORTS_DIR):
                    if not fn.endswith(".json"):
                        continue
                    try:
                        d = json.load(open(os.path.join(PORTS_DIR, fn), encoding="utf-8"))
                        if d.get("pid") == proc.pid and d.get("port"):
                            port = int(d["port"])
                            tab_id = d["windowId"]
                            break
                    except Exception:
                        pass
            if port:
                break
            time.sleep(0.25)

        assert port and tab_id, "Timed out waiting for live macOS HTTP bridge registry"
        health = http_get_json(f"http://127.0.0.1:{port}/health")
        assert health.get("ok") is True and health.get("platform") == "macos", f"Bad health: {health}"
        print(f"  [PASS] Live HTTP bridge ready on port {port} (tabId={tab_id}, winNum={health.get('winNum')})")

        # Wait until 66-page fixture finishes loading in WKWebView
        status = None
        deadline = time.time() + 20
        while time.time() < deadline:
            st = http_post_json(f"http://127.0.0.1:{port}/exec", {
                "tool": "get_workbench_status", "args": {}, "expectedWindowId": tab_id
            })
            if st.get("ok") and not st.get("isHome") and (st.get("pageCount") or 0) >= 60:
                status = st
                break
            time.sleep(0.35)
        assert status, "Fixture failed to load inside WKWebView"
        print(f"  [PASS] Loaded fixture: {status['fileName']} ({status['pageCount']} pages)")

        # Navigate to page 3
        nav = http_post_json(f"http://127.0.0.1:{port}/exec", {
            "tool": "navigate_to_page", "args": {"pageIndex": 3}, "expectedWindowId": tab_id
        })
        assert nav.get("ok") and nav.get("currentPage") == 3, f"Navigate failed: {nav}"
        print("  [PASS] navigate_to_page(3) verified")

        # Edit page 3 + undo
        edit = http_post_json(f"http://127.0.0.1:{port}/exec", {
            "tool": "edit_page",
            "args": {"pageIndex": 3, "actions": [{"action": "setAttr", "attr": "data-mac-smoke", "value": "ok"}]},
            "expectedWindowId": tab_id,
        })
        assert edit.get("ok"), f"edit_page failed: {edit}"
        undo = http_post_json(f"http://127.0.0.1:{port}/exec", {
            "tool": "undo", "args": {}, "expectedWindowId": tab_id
        })
        assert undo.get("ok"), f"undo failed: {undo}"
        print("  [PASS] edit_page + undo verified")

        # Canvas + native window screenshots (zero TCC Screen Recording prompt!)
        shot_c = http_post_json(f"http://127.0.0.1:{port}/exec", {
            "tool": "capture_screenshot", "args": {"mode": "canvas"}, "expectedWindowId": tab_id
        })
        assert shot_c.get("ok") and len(shot_c.get("_imageBase64", "")) > 1000, f"canvas shot failed: {shot_c.keys()}"
        shot_w = http_post_json(f"http://127.0.0.1:{port}/exec", {
            "tool": "capture_screenshot", "args": {"mode": "window"}, "expectedWindowId": tab_id
        })
        assert shot_w.get("ok") and len(shot_w.get("_imageBase64", "")) > 1000, f"window shot failed: {shot_w.keys()}"
        print(f"  [PASS] Canvas ({len(shot_c['_imageBase64'])} b64) & Native Window ({len(shot_w['_imageBase64'])} b64) screenshots verified")

        # Verify deployed MCP stdio server discovers our live macOS app!
        assert os.path.isfile(MCP_SCRIPT), f"MCP script not synced to Application Support: {MCP_SCRIPT}"
        node = shutil.which("node") or os.path.expanduser("~/.local/bin/node")
        mcp_reqs = "\n".join([
            json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2024-11-05"}}),
            json.dumps({"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "list_windows", "arguments": {}}}),
        ]) + "\n"
        mcp_run = subprocess.run([node, MCP_SCRIPT], input=mcp_reqs, capture_output=True, text=True, timeout=15)
        lines = [json.loads(l) for l in mcp_run.stdout.splitlines() if l.strip()]
        list_resp = next((x for x in lines if x.get("id") == 2), None)
        assert list_resp, f"MCP list_windows missing: {mcp_run.stdout} {mcp_run.stderr}"
        list_body = json.loads(list_resp["result"]["content"][0]["text"])
        found_self = any(w.get("windowId") == tab_id and w.get("port") == port for w in list_body.get("windows", []))
        assert found_self, f"MCP server did not discover live macOS tab {tab_id}: {list_body}"
        print(f"  [PASS] MCP stdio server discovered live macOS tab ({tab_id} @ port {port})")
    finally:
        proc.send_signal(signal.SIGTERM)
        try:
            proc.wait(timeout=4)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=3)
        # Clean up our test process registry if killed forcibly
        if os.path.isdir(PORTS_DIR):
            for fn in os.listdir(PORTS_DIR):
                p = os.path.join(PORTS_DIR, fn)
                try:
                    d = json.load(open(p, encoding="utf-8"))
                    if d.get("pid") == proc.pid:
                        os.remove(p)
                except Exception:
                    pass


def main():
    print("=== CourseWeaver macOS Universal Smoke Test ===")
    verify_bundle(APP_PATH)
    verify_dmg()
    verify_live_app_and_mcp()
    print("=== ALL MACOS SMOKE TESTS PASSED ===")


if __name__ == "__main__":
    main()
