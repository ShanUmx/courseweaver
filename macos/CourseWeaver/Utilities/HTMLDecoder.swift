import Foundation

enum HTMLDecoder {
    /// Decode raw HTML bytes with BOM, `<meta charset=...>`, UTF-8, and GB18030 fallback.
    static func decode(_ data: Data) -> String {
        guard !data.isEmpty else { return "" }

        let bytes = [UInt8](data.prefix(4))
        // UTF-8 BOM
        if bytes.count >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF {
            return String(decoding: data.dropFirst(3), as: UTF8.self)
        }
        // UTF-16 LE BOM
        if bytes.count >= 2 && bytes[0] == 0xFF && bytes[1] == 0xFE {
            if let s = String(data: data.dropFirst(2), encoding: .utf16LittleEndian) { return s }
        }
        // UTF-16 BE BOM
        if bytes.count >= 2 && bytes[0] == 0xFE && bytes[1] == 0xFF {
            if let s = String(data: data.dropFirst(2), encoding: .utf16BigEndian) { return s }
        }

        // Sniff <meta charset="..."> from first 4 KB
        let headData = data.prefix(4096)
        if let headAscii = String(data: headData, encoding: .isoLatin1),
           let regex = try? NSRegularExpression(
            pattern: #"<meta\s[^>]*?charset\s*=\s*["']?([\w.\-]+)"#,
            options: [.caseInsensitive]
           ),
           let match = regex.firstMatch(in: headAscii, range: NSRange(headAscii.startIndex..., in: headAscii)),
           let range = Range(match.range(at: 1), in: headAscii) {
            let charsetName = String(headAscii[range]).trimmingCharacters(in: .whitespacesAndNewlines)
            let cfEnc = CFStringConvertIANACharSetNameToEncoding(charsetName as CFString)
            if cfEnc != kCFStringEncodingInvalidId {
                let nsEnc = CFStringConvertEncodingToNSStringEncoding(cfEnc)
                let swiftEnc = String.Encoding(rawValue: nsEnc)
                if let decoded = String(data: data, encoding: swiftEnc) {
                    return decoded
                }
            }
        }

        // Strict UTF-8 check
        if let utf8 = String(data: data, encoding: .utf8) {
            return utf8
        }

        // GB18030 fallback (common for Chinese HTML files without UTF-8 encoding)
        let gb18030 = String.Encoding(
            rawValue: CFStringConvertEncodingToNSStringEncoding(
                CFStringEncoding(CFStringEncodings.GB_18030_2000.rawValue)
            )
        )
        if let gb = String(data: data, encoding: gb18030) {
            return gb
        }

        return String(decoding: data, as: UTF8.self)
    }

    static func readFileWithRetry(atPath path: String, retries: Int = 8, minLength: Int = 0) -> String {
        let url = URL(fileURLWithPath: path)
        for attempt in 0..<max(1, retries) {
            if let data = try? Data(contentsOf: url) {
                let text = decode(data)
                if text.trimmingCharacters(in: .whitespacesAndNewlines).count >= minLength {
                    return text
                }
            }
            if attempt + 1 < retries {
                Thread.sleep(forTimeInterval: 0.15)
            }
        }
        return ""
    }
}
