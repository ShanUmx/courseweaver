import Foundation

enum JSONHelpers {
    static func serialize(_ value: Any, pretty: Bool = false) -> String {
        guard JSONSerialization.isValidJSONObject(value) else {
            return "{}"
        }
        var opts: JSONSerialization.WritingOptions = [.withoutEscapingSlashes]
        if pretty {
            opts.insert(.prettyPrinted)
            opts.insert(.sortedKeys)
        }
        guard let data = try? JSONSerialization.data(withJSONObject: value, options: opts),
              let str = String(data: data, encoding: .utf8) else {
            return "{}"
        }
        return str
    }

    static func parseDict(_ text: String) -> [String: Any]? {
        guard let data = text.data(using: .utf8) else { return nil }
        return (try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed])) as? [String: Any]
    }

    static func parseAny(_ text: String) -> Any? {
        guard let data = text.data(using: .utf8) else { return nil }
        return try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed])
    }

    static func serializeStringLiteral(_ string: String) -> String {
        if let data = try? JSONSerialization.data(withJSONObject: [string], options: [.withoutEscapingSlashes]),
           let arr = String(data: data, encoding: .utf8),
           arr.count >= 2 {
            return String(arr.dropFirst().dropLast())
        }
        return "\"\""
    }

    /// Normalize a path received from frontend JS (handles any accidental Windows backslashes on POSIX paths).
    static func normalizeMacPath(_ raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return "" }
        if trimmed.hasPrefix("/") {
            return trimmed.replacingOccurrences(of: "\\", with: "/")
        }
        if trimmed.hasPrefix("~") {
            return (trimmed as NSString).expandingTildeInPath.replacingOccurrences(of: "\\", with: "/")
        }
        return trimmed.replacingOccurrences(of: "\\", with: "/")
    }

    /// Write UTF-8 text atomically to disk (creates parent directories as needed).
    static func writeTextAtomic(_ content: String, to path: String, includeBOM: Bool = false) throws {
        let url = URL(fileURLWithPath: path)
        let dir = url.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        var data = Data()
        if includeBOM {
            data.append(contentsOf: [0xEF, 0xBB, 0xBF])
        }
        data.append(Data(content.utf8))
        try data.write(to: url, options: [.atomic])
    }
}
