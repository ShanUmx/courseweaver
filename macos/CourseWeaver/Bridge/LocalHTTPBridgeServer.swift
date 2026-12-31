import Foundation
import Network

/// Per-tab loopback-only (`127.0.0.1`) HTTP/1.1 bridge server built on Apple `Network.framework`.
///
/// Endpoints:
///   - `GET /health` or `GET /ping` -> live tab metadata JSON
///   - `POST /exec`                 -> dispatches MCP tool call to this exact tab
///   - `POST /open`                 -> accepts CLI single-instance open/adopt handoff
final class LocalHTTPBridgeServer {
    typealias HealthProvider = () -> [String: Any]
    typealias ExecHandler = (_ body: [String: Any], _ completion: @escaping (String) -> Void) -> Void
    typealias OpenHandler = (_ body: [String: Any], _ completion: @escaping (String) -> Void) -> Void

    private let queue = DispatchQueue(label: "io.github.shanumx.courseweaver.httpbridge", attributes: .concurrent)
    private var listener: NWListener?
    private let stateLock = NSLock()
    private var _isRunning = false
    private var _port: Int = 0

    var isRunning: Bool {
        stateLock.lock()
        defer { stateLock.unlock() }
        return _isRunning
    }

    var port: Int {
        stateLock.lock()
        defer { stateLock.unlock() }
        return _port
    }

    private let healthProvider: HealthProvider
    private let execHandler: ExecHandler
    private let openHandler: OpenHandler?

    init(
        healthProvider: @escaping HealthProvider,
        execHandler: @escaping ExecHandler,
        openHandler: OpenHandler? = nil
    ) {
        self.healthProvider = healthProvider
        self.execHandler = execHandler
        self.openHandler = openHandler
    }

    @discardableResult
    func start(preferredPort: Int = 17863) -> Bool {
        if isRunning { return true }
        let basePort = 17863
        let count = 80
        let offset = max(0, preferredPort - basePort) % count

        for i in 0..<count {
            let candidate = basePort + ((offset + i) % count)
            if tryBind(port: candidate) {
                return true
            }
        }
        return false
    }

    func stop() {
        stateLock.lock()
        let current = listener
        listener = nil
        _isRunning = false
        _port = 0
        stateLock.unlock()

        current?.cancel()
    }

    private func tryBind(port candidate: Int) -> Bool {
        guard let nwPort = NWEndpoint.Port(rawValue: UInt16(candidate)) else { return false }
        let params = NWParameters.tcp
        params.allowLocalEndpointReuse = true
        params.requiredLocalEndpoint = NWEndpoint.hostPort(host: .ipv4(.loopback), port: nwPort)

        let newListener: NWListener
        do {
            newListener = try NWListener(using: params)
        } catch {
            return false
        }

        let sem = DispatchSemaphore(value: 0)
        var bound = false
        var signaled = false
        let sigLock = NSLock()
        let signalOnce: (Bool) -> Void = { ok in
            sigLock.lock()
            defer { sigLock.unlock() }
            if !signaled {
                signaled = true
                bound = ok
                sem.signal()
            }
        }

        newListener.stateUpdateHandler = { [weak self] state in
            switch state {
            case .ready:
                signalOnce(true)
            case .failed, .cancelled:
                signalOnce(false)
                self?.handleListenerStopped(newListener)
            default:
                break
            }
        }

        newListener.newConnectionHandler = { [weak self] conn in
            self?.handleConnection(conn)
        }

        newListener.start(queue: queue)
        let waitResult = sem.wait(timeout: .now() + 1.5)
        if waitResult == .timedOut || !bound {
            newListener.cancel()
            return false
        }

        stateLock.lock()
        listener = newListener
        _isRunning = true
        _port = candidate
        stateLock.unlock()
        return true
    }

    private func handleListenerStopped(_ stopped: NWListener) {
        stateLock.lock()
        if listener === stopped {
            listener = nil
            _isRunning = false
            _port = 0
        }
        stateLock.unlock()
    }

    // MARK: - HTTP/1.1 Connection Parsing

    private func handleConnection(_ conn: NWConnection) {
        conn.start(queue: queue)
        receiveLoop(conn: conn, buffer: Data())
    }

    private func receiveLoop(conn: NWConnection, buffer: Data) {
        conn.receive(minimumIncompleteLength: 1, maximumLength: 262_144) { [weak self] data, _, isComplete, error in
            guard let self = self else {
                conn.cancel()
                return
            }
            var acc = buffer
            if let data = data, !data.isEmpty {
                acc.append(data)
            }

            // Look for end of HTTP headers
            if let headerEndRange = acc.range(of: Data([0x0D, 0x0A, 0x0D, 0x0A])) {
                let headerData = acc.subdata(in: acc.startIndex..<headerEndRange.lowerBound)
                let bodyStart = headerEndRange.upperBound
                let headerStr = String(decoding: headerData, as: UTF8.self)
                let contentLength = self.parseContentLength(headerStr)
                let bodyAvailable = acc.count - bodyStart

                if bodyAvailable >= contentLength || isComplete {
                    let actualLen = min(bodyAvailable, max(0, contentLength))
                    let bodyData = actualLen > 0
                        ? acc.subdata(in: bodyStart..<(bodyStart + actualLen))
                        : Data()
                    self.dispatchHTTPRequest(conn: conn, headerStr: headerStr, bodyData: bodyData)
                    return
                }
            }

            if error != nil || isComplete {
                conn.cancel()
                return
            }

            // Guard against unbounded header abuse
            if acc.count > 128 * 1024 * 1024 {
                self.sendHTTPResponse(conn: conn, statusCode: 413, jsonBody: "{\"ok\":false,\"error\":\"payload too large\"}")
                return
            }

            self.receiveLoop(conn: conn, buffer: acc)
        }
    }

    private func parseContentLength(_ headerStr: String) -> Int {
        for line in headerStr.split(separator: "\r\n") {
            if let colon = line.firstIndex(of: ":") {
                let key = line[..<colon].trimmingCharacters(in: .whitespaces).lowercased()
                if key == "content-length" {
                    let val = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
                    return Int(val) ?? 0
                }
            }
        }
        return 0
    }

    private func dispatchHTTPRequest(conn: NWConnection, headerStr: String, bodyData: Data) {
        let firstLine = headerStr.split(separator: "\r\n", maxSplits: 1).first.map(String.init) ?? ""
        let parts = firstLine.split(separator: " ")
        let method = parts.count >= 1 ? String(parts[0]).uppercased() : "GET"
        let rawPath = parts.count >= 2 ? String(parts[1]) : "/"
        let cleanPath = rawPath.split(separator: "?", maxSplits: 1).first.map(String.init)?.trimmingCharacters(in: CharacterSet(charactersIn: "/")) ?? ""

        if method == "OPTIONS" {
            let resp = "HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nConnection: close\r\n\r\n"
            conn.send(content: Data(resp.utf8), completion: .contentProcessed { _ in conn.cancel() })
            return
        }

        if cleanPath == "health" || cleanPath == "ping" {
            let payload = healthProvider()
            sendHTTPResponse(conn: conn, statusCode: 200, jsonBody: JSONHelpers.serialize(payload))
            return
        }

        if cleanPath == "exec" && method == "POST" {
            let bodyStr = String(decoding: bodyData, as: UTF8.self)
            let dict = JSONHelpers.parseDict(bodyStr) ?? [:]
            execHandler(dict) { [weak self] responseJSON in
                self?.sendHTTPResponse(conn: conn, statusCode: 200, jsonBody: responseJSON)
            }
            return
        }

        if cleanPath == "open" && method == "POST", let openHandler = openHandler {
            let bodyStr = String(decoding: bodyData, as: UTF8.self)
            let dict = JSONHelpers.parseDict(bodyStr) ?? [:]
            openHandler(dict) { [weak self] responseJSON in
                self?.sendHTTPResponse(conn: conn, statusCode: 200, jsonBody: responseJSON)
            }
            return
        }

        sendHTTPResponse(conn: conn, statusCode: 404, jsonBody: "{\"ok\":false,\"error\":\"unknown endpoint\"}")
    }

    private func sendHTTPResponse(conn: NWConnection, statusCode: Int, jsonBody: String) {
        let bodyBytes = Data((jsonBody.isEmpty ? "{}" : jsonBody).utf8)
        let statusText = statusCode == 200 ? "OK" : (statusCode == 404 ? "Not Found" : "Error")
        let header = "HTTP/1.1 \(statusCode) \(statusText)\r\n"
            + "Content-Type: application/json; charset=utf-8\r\n"
            + "Access-Control-Allow-Origin: *\r\n"
            + "Content-Length: \(bodyBytes.count)\r\n"
            + "Connection: close\r\n\r\n"
        var full = Data(header.utf8)
        full.append(bodyBytes)
        conn.send(content: full, completion: .contentProcessed { _ in
            conn.cancel()
        })
    }
}
