import Foundation
import CryptoKit

/// Detects macOS AI clients and applies/updates `courseware-workbench` MCP server configuration
/// with automatic `.cw_backup_<timestamp>.bak` backups and WorkBuddy SHA-256 trust approval.
final class MCPClientInstaller {
    static let shared = MCPClientInstaller()

    private let fm = FileManager.default
    private init() {}

    var mcpScriptPath: String {
        DataDirectoryStore.shared.deployedMCPScriptURL.path
    }

    private var homeDir: String {
        NSHomeDirectory()
    }

    private var appSupportDir: String {
        fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?.path
            ?? (homeDir + "/Library/Application Support")
    }

    private var workBuddyConfigDir: String {
        let env = ProcessInfo.processInfo.environment
        if let wb = env["WORKBUDDY_CONFIG_DIR"]?.trimmingCharacters(in: .whitespacesAndNewlines), !wb.isEmpty {
            return (wb as NSString).expandingTildeInPath
        }
        if let cb = env["CODEBUDDY_CONFIG_DIR"]?.trimmingCharacters(in: .whitespacesAndNewlines), !cb.isEmpty {
            return (cb as NSString).expandingTildeInPath
        }
        return homeDir + "/.workbuddy"
    }

    /// Resolve a real executable `node` path on macOS even when launched from Finder/Dock (minimal PATH).
    func resolveNodeCommand() -> String {
        let envPath = ProcessInfo.processInfo.environment["PATH"] ?? ""
        for dir in envPath.split(separator: ":") {
            let candidate = String(dir).trimmingCharacters(in: .whitespacesAndNewlines) + "/node"
            if fm.isExecutableFile(atPath: candidate) {
                return candidate
            }
        }

        let fixedCandidates = [
            "/opt/homebrew/bin/node",
            "/usr/local/bin/node",
            homeDir + "/.local/bin/node",
            homeDir + "/.volta/bin/node",
            homeDir + "/.asdf/shims/node",
            homeDir + "/.mise/shims/node",
            "/usr/bin/node"
        ]
        for c in fixedCandidates where fm.isExecutableFile(atPath: c) {
            return c
        }

        // Check ~/.nvm/versions/node/v*/bin/node (pick highest version)
        let nvmRoot = homeDir + "/.nvm/versions/node"
        if let versions = try? fm.contentsOfDirectory(atPath: nvmRoot) {
            for v in versions.sorted().reversed() {
                let candidate = "\(nvmRoot)/\(v)/bin/node"
                if fm.isExecutableFile(atPath: candidate) {
                    return candidate
                }
            }
        }

        // Check ~/.fnm/node-versions/v*/installation/bin/node
        let fnmRoot = homeDir + "/.fnm/node-versions"
        if let versions = try? fm.contentsOfDirectory(atPath: fnmRoot) {
            for v in versions.sorted().reversed() {
                let candidate = "\(fnmRoot)/\(v)/installation/bin/node"
                if fm.isExecutableFile(atPath: candidate) {
                    return candidate
                }
            }
        }

        return "node"
    }

    func buildAppSettingsInfoJSON(bridgePort: Int) -> String {
        let script = mcpScriptPath
        let nodeCmd = resolveNodeCommand()
        let pretty = """
        {
          "mcpServers": {
            "courseware-workbench": {
              "command": \(JSONHelpers.serializeStringLiteral(nodeCmd)),
              "args": [
                \(JSONHelpers.serializeStringLiteral(script))
              ]
            }
          }
        }
        """
        let payload: [String: Any] = [
            "ok": true,
            "platform": "macos",
            "serverPath": script,
            "serverExists": fm.fileExists(atPath: script),
            "nodeCommand": nodeCmd,
            "configJson": pretty,
            "clients": detectClients(),
            "bridgeRunning": bridgePort > 0,
            "bridgePort": bridgePort
        ]
        return JSONHelpers.serialize(payload)
    }

    func buildLegacyMCPInfoJSON(bridgePort: Int, bridgeRunning: Bool) -> String {
        let script = mcpScriptPath
        let nodeCmd = resolveNodeCommand()
        let cfg: [String: Any] = [
            "mcpServers": [
                "courseware-workbench": [
                    "command": nodeCmd,
                    "args": [script]
                ]
            ]
        ]
        return JSONHelpers.serialize([
            "ok": true,
            "serverPath": script,
            "serverExists": fm.fileExists(atPath: script),
            "bridgePort": bridgePort,
            "bridgeRunning": bridgeRunning,
            "configJson": JSONHelpers.serialize(cfg, pretty: true)
        ])
    }

    func detectClients() -> [[String: Any]] {
        var list: [[String: Any]] = []

        func add(id: String, name: String, kind: String, configPath: String, hint: String) {
            list.append([
                "id": id,
                "name": name,
                "kind": kind,
                "configPath": configPath,
                "hint": hint
            ])
        }

        // WorkBuddy
        let wbDir = workBuddyConfigDir
        let wbMcp = wbDir + "/mcp.json"
        if fm.fileExists(atPath: wbDir) || fm.fileExists(atPath: appSupportDir + "/WorkBuddy") || fm.fileExists(atPath: "/Applications/WorkBuddy.app") || fm.fileExists(atPath: wbMcp) {
            add(
                id: "workbuddy", name: "WorkBuddy", kind: "workbuddyJson", configPath: wbMcp,
                hint: "已写入 ~/.workbuddy/mcp.json 并同步完成信任授权（mcp-approvals.json）。若 WorkBuddy 正在运行，请按 ⌘Q 完全退出后重新打开，新会话即可使用 courseware-workbench 工具。"
            )
        }

        // ZCode
        let zcodeCli = homeDir + "/.zcode/cli/config.json"
        if fm.fileExists(atPath: homeDir + "/.zcode") || fm.fileExists(atPath: zcodeCli) {
            add(
                id: "zcode", name: "ZCode", kind: "zcodeJson", configPath: zcodeCli,
                hint: "写入 ~/.zcode/cli/config.json 的 mcp.servers 后，在 ZCode 新开会话即可使用"
            )
        }

        // Cursor
        let cursorDir = homeDir + "/.cursor"
        if fm.fileExists(atPath: cursorDir) || fm.fileExists(atPath: appSupportDir + "/Cursor") || fm.fileExists(atPath: "/Applications/Cursor.app") {
            add(
                id: "cursor", name: "Cursor", kind: "json", configPath: cursorDir + "/mcp.json",
                hint: "写入 ~/.cursor/mcp.json 后重启 Cursor 生效"
            )
        }

        // Claude Code
        let claudeCodeFile = homeDir + "/.claude.json"
        if fm.fileExists(atPath: homeDir + "/.claude") || fm.fileExists(atPath: claudeCodeFile) {
            add(
                id: "claudeCode", name: "Claude Code", kind: "json", configPath: claudeCodeFile,
                hint: "写入 ~/.claude.json 的 mcpServers 后，新开 Claude Code 会话生效"
            )
        }

        // Claude Desktop (macOS standard path: ~/Library/Application Support/Claude/claude_desktop_config.json)
        let claudeDir = appSupportDir + "/Claude"
        let claudeCfg = claudeDir + "/claude_desktop_config.json"
        if fm.fileExists(atPath: claudeDir) || fm.fileExists(atPath: "/Applications/Claude.app") || fm.fileExists(atPath: claudeCfg) {
            add(
                id: "claude", name: "Claude Desktop", kind: "json", configPath: claudeCfg,
                hint: "写入后按 ⌘Q 完全退出并重启 Claude Desktop 生效"
            )
        }

        // Codex
        let codexDir = homeDir + "/.codex"
        if fm.fileExists(atPath: codexDir) || fm.fileExists(atPath: codexDir + "/config.toml") {
            add(
                id: "codex", name: "Codex", kind: "toml", configPath: codexDir + "/config.toml",
                hint: "向 config.toml 合并 [mcp_servers.courseware-workbench] 段，重启 Codex 生效"
            )
        }

        // CodeBuddy
        let cbDir = homeDir + "/.codebuddy"
        if fm.fileExists(atPath: cbDir) || fm.fileExists(atPath: appSupportDir + "/CodeBuddy") || fm.fileExists(atPath: cbDir + "/mcp.json") {
            add(
                id: "codebuddy", name: "CodeBuddy", kind: "json", configPath: cbDir + "/mcp.json",
                hint: "写入 ~/.codebuddy/mcp.json 后重启 CodeBuddy 会话生效"
            )
        }

        // Gemini / Antigravity
        let geminiDir = homeDir + "/.gemini"
        if fm.fileExists(atPath: geminiDir) {
            add(
                id: "gemini", name: "Gemini / Antigravity", kind: "json", configPath: geminiDir + "/config/mcp_config.json",
                hint: "写入 ~/.gemini/config/mcp_config.json 后重启 Gemini / Antigravity 生效"
            )
        }

        for i in 0..<list.count {
            let p = (list[i]["configPath"] as? String) ?? ""
            let kind = (list[i]["kind"] as? String) ?? "json"
            let exists = fm.fileExists(atPath: p)
            list[i]["exists"] = exists
            list[i]["configured"] = false
            list[i]["configuredEnabled"] = true
            list[i]["needsTrust"] = false
            list[i]["note"] = ""

            guard exists, let txt = try? String(contentsOfFile: p, encoding: .utf8) else { continue }
            if kind == "toml" {
                list[i]["configured"] = txt.contains("[mcp_servers.courseware-workbench]") && txt.contains("courseware_workbench_mcp.js")
                continue
            }
            guard let root = JSONHelpers.parseDict(txt),
                  let servers = getServersDict(root: root, kind: kind),
                  let entry = servers["courseware-workbench"] as? [String: Any] else { continue }

            let hasScript = txt.contains("courseware-workbench") && txt.contains("courseware_workbench_mcp.js")
            list[i]["configured"] = hasScript
            let disabled = (entry["disabled"] as? Bool) ?? false
            list[i]["configuredEnabled"] = !disabled

            if kind == "workbuddyJson" && hasScript {
                let hash = workBuddyTrustHash(entry: entry)
                let key = hash + "::courseware-workbench"
                let approvalsPath = URL(fileURLWithPath: p).deletingLastPathComponent().appendingPathComponent("mcp-approvals.json").path
                var approved = false
                if let apTxt = try? String(contentsOfFile: approvalsPath, encoding: .utf8),
                   let ap = JSONHelpers.parseDict(apTxt),
                   let val = ap[key],
                   !(val is String) && !(val is NSNull) {
                    approved = true
                }
                if !approved {
                    list[i]["needsTrust"] = true
                    list[i]["note"] = "已写入配置，但还缺 WorkBuddy 的信任授权（会显示待确认/不启动），点右侧按钮一键补齐。"
                }
            }
        }
        return list
    }

    func applyToClient(clientId: String) -> String {
        let script = mcpScriptPath
        let nodeCmd = resolveNodeCommand()

        let cfgFile: String
        var kind = "json"
        let displayName: String
        let hint: String

        switch clientId {
        case "workbuddy":
            cfgFile = workBuddyConfigDir + "/mcp.json"
            kind = "workbuddyJson"
            displayName = "WorkBuddy"
            hint = "已自动完成信任授权。若 WorkBuddy 正在运行，请按 ⌘Q 完全退出后重新打开，新对话即可使用「courseware-workbench」工具。"
        case "zcode":
            cfgFile = homeDir + "/.zcode/cli/config.json"
            kind = "zcodeJson"
            displayName = "ZCode"
            hint = "在 ZCode 里新开会话或重启即可使用 courseware-workbench MCP"
        case "cursor":
            cfgFile = homeDir + "/.cursor/mcp.json"
            displayName = "Cursor"
            hint = "重启 Cursor 后生效"
        case "claudeCode":
            cfgFile = homeDir + "/.claude.json"
            displayName = "Claude Code"
            hint = "新开 Claude Code 会话后生效"
        case "claude":
            cfgFile = appSupportDir + "/Claude/claude_desktop_config.json"
            displayName = "Claude Desktop"
            hint = "按 ⌘Q 完全退出 Claude Desktop 后重新打开生效"
        case "codex":
            cfgFile = homeDir + "/.codex/config.toml"
            kind = "toml"
            displayName = "Codex"
            hint = "重启 Codex 会话后生效"
        case "codebuddy":
            cfgFile = homeDir + "/.codebuddy/mcp.json"
            displayName = "CodeBuddy"
            hint = "重启 CodeBuddy 会话后生效"
        case "gemini":
            cfgFile = homeDir + "/.gemini/config/mcp_config.json"
            displayName = "Gemini / Antigravity"
            hint = "重启 Gemini / Antigravity 后生效"
        default:
            return JSONHelpers.serialize(["ok": false, "error": "不支持的客户端"])
        }

        do {
            let cfgURL = URL(fileURLWithPath: cfgFile)
            try fm.createDirectory(at: cfgURL.deletingLastPathComponent(), withIntermediateDirectories: true)
            let origContent = (try? String(contentsOfFile: cfgFile, encoding: .utf8)) ?? ""

            var root: [String: Any] = [:]
            if kind != "toml" && !origContent.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                guard let parsed = JSONHelpers.parseDict(origContent) else {
                    return JSONHelpers.serialize([
                        "ok": false,
                        "error": "原配置文件不是合法 JSON（\(cfgFile)），为保护原内容未做修改"
                    ])
                }
                root = parsed
            }

            var backupPath = ""
            if !origContent.isEmpty {
                let df = DateFormatter()
                df.locale = Locale(identifier: "en_US_POSIX")
                df.dateFormat = "yyyyMMdd_HHmmss"
                backupPath = cfgFile + ".cw_backup_" + df.string(from: Date()) + ".bak"
                try JSONHelpers.writeTextAtomic(origContent, to: backupPath)
            }

            if kind == "toml" {
                let lines = origContent.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n")
                var kept: [String] = []
                var skip = false
                for rawLine in lines {
                    let t = rawLine.trimmingCharacters(in: .whitespaces)
                    if t.hasPrefix("[mcp_servers.courseware-workbench]") {
                        skip = true
                        continue
                    }
                    if skip {
                        if t.hasPrefix("[") && t.hasSuffix("]") && !t.hasPrefix("[mcp_servers.courseware-workbench.") {
                            skip = false
                        } else {
                            continue
                        }
                    }
                    if !skip { kept.append(rawLine) }
                }
                while let last = kept.last, last.trimmingCharacters(in: .whitespaces).isEmpty {
                    kept.removeLast()
                }
                kept.append("")
                kept.append("[mcp_servers.courseware-workbench]")
                kept.append("command = \(JSONHelpers.serializeStringLiteral(nodeCmd))")
                kept.append("args = [\(JSONHelpers.serializeStringLiteral(script))]")
                kept.append("")
                try JSONHelpers.writeTextAtomic(kept.joined(separator: "\n"), to: cfgFile)
            } else {
                let entry: [String: Any] = [
                    "command": nodeCmd,
                    "args": [script]
                ]
                if kind == "zcodeJson" {
                    var mcpObj = (root["mcp"] as? [String: Any]) ?? [:]
                    var serversObj = (mcpObj["servers"] as? [String: Any]) ?? [:]
                    serversObj["courseware-workbench"] = entry
                    mcpObj["servers"] = serversObj
                    root["mcp"] = mcpObj
                } else {
                    var servers = (root["mcpServers"] as? [String: Any]) ?? [:]
                    servers["courseware-workbench"] = entry
                    root["mcpServers"] = servers
                }
                let outJSON = JSONHelpers.serialize(root, pretty: true) + "\n"
                try JSONHelpers.writeTextAtomic(outJSON, to: cfgFile)

                if kind == "workbuddyJson" {
                    let trustKey = workBuddyTrustHash(entry: entry) + "::courseware-workbench"
                    let nowMs = Int64(Date().timeIntervalSince1970 * 1000)
                    let apURL = cfgURL.deletingLastPathComponent().appendingPathComponent("mcp-approvals.json")
                    var apRoot: [String: Any] = [:]
                    if let apTxt = try? String(contentsOf: apURL, encoding: .utf8) {
                        if let parsedAp = JSONHelpers.parseDict(apTxt) {
                            apRoot = parsedAp
                        } else {
                            let df = DateFormatter()
                            df.locale = Locale(identifier: "en_US_POSIX")
                            df.dateFormat = "yyyyMMdd_HHmmss"
                            try? JSONHelpers.writeTextAtomic(apTxt, to: apURL.path + ".cw_backup_" + df.string(from: Date()) + ".bak")
                        }
                    }
                    apRoot[trustKey] = nowMs
                    try JSONHelpers.writeTextAtomic(JSONHelpers.serialize(apRoot, pretty: true) + "\n", to: apURL.path)
                }
            }

            return JSONHelpers.serialize([
                "ok": true,
                "name": displayName,
                "path": cfgFile,
                "backupPath": backupPath,
                "hint": hint
            ])
        } catch {
            return JSONHelpers.serialize(["ok": false, "error": error.localizedDescription])
        }
    }

    private func getServersDict(root: [String: Any], kind: String) -> [String: Any]? {
        if kind == "zcodeJson" {
            let mcp = root["mcp"] as? [String: Any]
            return mcp?["servers"] as? [String: Any]
        }
        return root["mcpServers"] as? [String: Any]
    }

    private func workBuddyTrustHash(entry: [String: Any]) -> String {
        let command = (entry["command"] as? String) ?? ""
        let sortedArgs = ((entry["args"] as? [Any]) ?? []).map { "\($0)" }.sorted()
        let envKeys = ((entry["env"] as? [String: Any]) ?? [:]).keys.sorted()
        let cwd = (entry["cwd"] as? String) ?? ""
        var material = "\(command)|\(sortedArgs.joined(separator: ","))|\(envKeys.joined(separator: ","))"
        if !cwd.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            material += "|\(cwd)"
        }
        let digest = SHA256.hash(data: Data(material.utf8))
        return digest.map { String(format: "%02x", $0) }.joined()
    }
}
