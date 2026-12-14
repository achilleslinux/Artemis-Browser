import Foundation
import UniformTypeIdentifiers
import WebKit

enum DownloadFiles {
    static let images: Set<String> = ["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "bmp", "tif", "tiff", "svg", "avif", "ico"]
    static let videos: Set<String> = ["mp4", "m4v", "mov", "webm", "mkv", "avi", "mpeg", "mpg", "3gp", "ts", "wmv"]
    static let docs: Set<String> = ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "rtf", "csv", "pages", "numbers", "key", "md", "epub", "rtfd"]

    static func fileExtension(title: String, path: String, source: String) -> String {
        for value in [path, title, URL(string: source)?.path ?? ""] {
            let ext = (value as NSString).pathExtension.lowercased()
            if !ext.isEmpty, ext.count <= 8 { return ext }
        }
        return ""
    }

    static func uniqueDestination(suggested: String, mime: String?) -> URL {
        var name = URL(fileURLWithPath: suggested).lastPathComponent.replacingOccurrences(of: "/", with: "-")
        if name.isEmpty || name == "." || name == ".." { name = "download" }
        if (name as NSString).pathExtension.isEmpty,
           let mime,
           let type = UTType(mimeType: mime),
           let ext = type.preferredFilenameExtension,
           ext != "bin" {
            name += ".\(ext)"
        }
        if name.count > 180 { name = String(name.suffix(180)) }
        var destination = SettingsStore.downloadsDirectory.appendingPathComponent(name)
        if FileManager.default.fileExists(atPath: destination.path) {
            let stem = destination.deletingPathExtension().lastPathComponent
            let ext = destination.pathExtension
            let suffix = ext.isEmpty ? "" : ".\(ext)"
            destination = SettingsStore.downloadsDirectory.appendingPathComponent("\(stem)-\(Int(Date().timeIntervalSince1970))\(suffix)")
        }
        return destination
    }
}

private struct DownloadToken {
    var id: UUID
    var index: Int
    var start: Int64
    var end: Int64
    var ranged: Bool

    init?(_ raw: String?) {
        guard let raw, !raw.isEmpty else { return nil }
        let pieces = raw.split(separator: "|").map(String.init)
        guard let id = UUID(uuidString: pieces[0]) else { return nil }
        self.id = id
        index = pieces.count > 1 ? Int(pieces[1]) ?? 0 : 0
        if pieces.count >= 4, let start = Int64(pieces[2]), let end = Int64(pieces[3]), end >= start {
            self.start = start
            self.end = end
            ranged = true
        } else {
            start = 0
            end = 0
            ranged = false
        }
    }
}

private final class DownloadPaths: @unchecked Sendable {
    static let shared = DownloadPaths()
    private let lock = NSLock()
    private var paths: [UUID: String] = [:]
    func set(_ id: UUID, _ path: String) { lock.lock(); paths[id] = path; lock.unlock() }
    func get(_ id: UUID) -> String? { lock.lock(); defer { lock.unlock() }; return paths[id] }
    func remove(_ id: UUID) { lock.lock(); paths[id] = nil; lock.unlock() }
}

private final class SegmentWriter: @unchecked Sendable {
    static let shared = SegmentWriter()
    private let lock = NSLock()

    func write(from temp: URL, to destination: URL, offset: UInt64) throws {
        lock.lock()
        defer { lock.unlock() }
        if !FileManager.default.fileExists(atPath: destination.path) {
            FileManager.default.createFile(atPath: destination.path, contents: nil)
        }
        let input = try FileHandle(forReadingFrom: temp)
        defer { try? input.close() }
        let output = try FileHandle(forWritingTo: destination)
        defer { try? output.close() }
        try output.seek(toOffset: offset)
        while true {
            guard let chunk = try input.read(upToCount: 256 * 1024), !chunk.isEmpty else { break }
            try output.write(contentsOf: chunk)
        }
    }
}

private final class RangeProbe: NSObject, URLSessionDataDelegate {
    private var continuation: CheckedContinuation<(Int64, Bool), Never>?
    private var finished = false

    init(_ continuation: CheckedContinuation<(Int64, Bool), Never>) {
        self.continuation = continuation
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        let http = response as? HTTPURLResponse
        var length: Int64 = 0
        var ranges = false
        if http?.statusCode == 206, let header = http?.value(forHTTPHeaderField: "Content-Range") {
            let total = header.split(separator: "/").last.map(String.init) ?? ""
            if total != "*", let value = Int64(total), value > 0 {
                length = value
                ranges = true
            }
        }
        if length == 0, response.expectedContentLength > 0 {
            length = response.expectedContentLength
        }
        finish((length, ranges))
        completionHandler(.cancel)
        session.finishTasksAndInvalidate()
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        finish((0, false))
    }

    private func finish(_ value: (Int64, Bool)) {
        guard !finished else { return }
        finished = true
        continuation?.resume(returning: value)
        continuation = nil
    }
}

private struct DownloadSlice {
    var index: Int
    var start: Int64
    var end: Int64
}

private final class DownloadJob {
    var expected: Int64
    var path: String
    var parts: Int
    var done = 0
    var received: [Int: Int64] = [:]
    var failed = false
    init(expected: Int64, path: String, parts: Int) {
        self.expected = expected
        self.path = path
        self.parts = parts
    }
}

@MainActor
final class DownloadCenter: NSObject, URLSessionDownloadDelegate, URLSessionTaskDelegate {
    static let shared = DownloadCenter()
    private var session: URLSession!
    private var store: SettingsStore?
    var onNotice: ((String) -> Void)?
    private var backgroundCompletion: (() -> Void)?
    private var jobs: [UUID: DownloadJob] = [:]
    private var samples: [UUID: (date: Date, bytes: Int64, speed: Double)] = [:]

    private override init() {
        super.init()
        ensureSession()
    }

    func ensureSession() {
        guard session == nil else { return }
        let configuration = URLSessionConfiguration.background(withIdentifier: "com.artemis.browser.downloads")
        configuration.isDiscretionary = false
        configuration.sessionSendsLaunchEvents = true
        configuration.allowsCellularAccess = true
        configuration.allowsExpensiveNetworkAccess = true
        configuration.allowsConstrainedNetworkAccess = true
        configuration.waitsForConnectivity = true
        configuration.httpMaximumConnectionsPerHost = 8
        session = URLSession(configuration: configuration, delegate: self, delegateQueue: nil)
    }

    func attach(_ store: SettingsStore) {
        self.store = store
        ensureSession()
        refreshSnapshots()
    }

    func storeBackgroundCompletion(_ completion: @escaping () -> Void) {
        backgroundCompletion = completion
        ensureSession()
    }

    func start(entryID: UUID, url: URL, page: URL?, webView: WKWebView, store: SettingsStore) async {
        self.store = store
        ensureSession()
        let scheme = url.scheme?.lowercased() ?? ""
        guard scheme == "http" || scheme == "https" else {
            if let kind = store.failDownload(id: entryID) { notice(kind, success: false) }
            return
        }
        let request = await makeRequest(url: url, page: page, webView: webView)
        let fast = store.document.settings.fastDownload
        let (length, ranges) = fast ? await probe(request) : (Int64(0), false)
        let count = streamCount(length: length, ranges: ranges, fast: fast)
        if count == 1 {
            let task = session.downloadTask(with: request)
            task.taskDescription = "\(entryID.uuidString)|0"
            task.priority = URLSessionTask.highPriority
            task.resume()
            return
        }
        let suggested = url.lastPathComponent.removingPercentEncoding ?? "download"
        let destination = DownloadFiles.uniqueDestination(suggested: suggested.isEmpty ? "download" : suggested, mime: nil)
        FileManager.default.createFile(atPath: destination.path, contents: nil)
        DownloadPaths.shared.set(entryID, destination.path)
        store.rememberDownloadFile(id: entryID, path: destination.path, streams: count, expected: length)
        let slices = split(length: length, count: count)
        jobs[entryID] = DownloadJob(expected: length, path: destination.path, parts: slices.count)
        for slice in slices {
            var part = request
            part.setValue("bytes=\(slice.start)-\(slice.end)", forHTTPHeaderField: "Range")
            let task = session.downloadTask(with: part)
            task.taskDescription = "\(entryID.uuidString)|\(slice.index)|\(slice.start)|\(slice.end)"
            task.priority = URLSessionTask.highPriority
            task.resume()
        }
    }

    func cancelAll() {
        jobs.removeAll()
        session.getAllTasks { tasks in
            tasks.forEach { $0.cancel() }
        }
    }

    func refreshSnapshots() {
        session.getAllTasks { tasks in
            var received: [UUID: Int64] = [:]
            var expected: [UUID: Int64] = [:]
            var counts: [UUID: Int] = [:]
            for task in tasks {
                guard let token = DownloadToken(task.taskDescription) else { continue }
                received[token.id, default: 0] += max(0, task.countOfBytesReceived)
                if task.countOfBytesExpectedToReceive > 0 {
                    expected[token.id, default: 0] += task.countOfBytesExpectedToReceive
                }
                counts[token.id, default: 0] += 1
            }
            let live = Set(received.keys)
            Task { @MainActor in
                for id in live {
                    self.note(id: id, received: received[id] ?? 0, expected: expected[id] ?? 0, streams: counts[id] ?? 1)
                }
                self.store?.markAbandonedDownloads(except: live)
            }
        }
    }

    nonisolated func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData bytesWritten: Int64, totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64) {
        guard let token = DownloadToken(downloadTask.taskDescription) else { return }
        let written = totalBytesWritten
        let expected = totalBytesExpectedToWrite
        Task { @MainActor in
            if let job = self.jobs[token.id] {
                job.received[token.index] = written
                let sum = job.received.values.reduce(Int64(0), +)
                self.note(id: token.id, received: sum, expected: job.expected, streams: job.parts)
            } else {
                self.note(id: token.id, received: written, expected: expected, streams: 1)
            }
        }
    }

    nonisolated func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        guard let token = DownloadToken(downloadTask.taskDescription) else { return }
        let response = downloadTask.response
        let status = (response as? HTTPURLResponse)?.statusCode ?? 200
        let mime = response?.mimeType?.lowercased() ?? ""
        if !(200...299).contains(status) || mime.hasPrefix("text/html") {
            Task { @MainActor in self.fail(token.id) }
            return
        }
        if token.ranged, status != 200, let path = DownloadPaths.shared.get(token.id) {
            do {
                try SegmentWriter.shared.write(from: location, to: URL(fileURLWithPath: path), offset: UInt64(token.start))
            } catch {
                Task { @MainActor in self.fail(token.id) }
                return
            }
            Task { @MainActor in self.segmentFinished(token) }
            return
        }
        let suggested = response?.suggestedFilename ?? downloadTask.originalRequest?.url?.lastPathComponent ?? "download"
        let destination = DownloadFiles.uniqueDestination(suggested: suggested, mime: response?.mimeType)
        do {
            if FileManager.default.fileExists(atPath: destination.path) {
                try FileManager.default.removeItem(at: destination)
            }
            try FileManager.default.moveItem(at: location, to: destination)
        } catch {
            Task { @MainActor in self.fail(token.id) }
            return
        }
        let wholeFile = token.ranged && status == 200
        let title = destination.lastPathComponent
        let path = destination.path
        Task { @MainActor in
            if wholeFile { self.cancelSiblings(of: token.id) }
            self.complete(token.id, path: path, title: title)
        }
    }

    nonisolated func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let error, (error as NSError).code != NSURLErrorCancelled, let token = DownloadToken(task.taskDescription) else { return }
        Task { @MainActor in self.fail(token.id) }
    }

    nonisolated func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        Task { @MainActor in
            self.backgroundCompletion?()
            self.backgroundCompletion = nil
        }
    }

    private func segmentFinished(_ token: DownloadToken) {
        guard let job = jobs[token.id], !job.failed else { return }
        job.done += 1
        job.received[token.index] = token.end - token.start + 1
        let sum = job.received.values.reduce(Int64(0), +)
        note(id: token.id, received: sum, expected: job.expected, streams: job.parts)
        guard job.done >= job.parts else { return }
        complete(token.id, path: job.path, title: URL(fileURLWithPath: job.path).lastPathComponent)
    }

    private func complete(_ id: UUID, path: String, title: String) {
        jobs[id] = nil
        samples[id] = nil
        DownloadPaths.shared.remove(id)
        let kind = store?.finishDownload(id: id, path: path, title: title) ?? "file"
        notice(kind, success: true)
    }

    private func fail(_ id: UUID) {
        if let job = jobs[id] {
            if job.failed { return }
            job.failed = true
        }
        jobs[id] = nil
        samples[id] = nil
        if let path = DownloadPaths.shared.get(id) {
            try? FileManager.default.removeItem(atPath: path)
        }
        DownloadPaths.shared.remove(id)
        cancelSiblings(of: id)
        guard let kind = store?.failDownload(id: id) else { return }
        notice(kind, success: false)
    }

    private func cancelSiblings(of id: UUID) {
        session.getAllTasks { tasks in
            for task in tasks {
                guard DownloadToken(task.taskDescription)?.id == id else { continue }
                task.cancel()
            }
        }
    }

    private func note(id: UUID, received: Int64, expected: Int64, streams: Int) {
        let speed = smoothedSpeed(id: id, received: received)
        store?.noteDownloadProgress(id: id, received: received, expected: expected, speed: speed, streams: streams)
    }

    private func smoothedSpeed(id: UUID, received: Int64) -> Double {
        let now = Date()
        guard let sample = samples[id] else {
            samples[id] = (now, received, 0)
            return 0
        }
        let elapsed = now.timeIntervalSince(sample.date)
        if elapsed < 0.3 { return sample.speed }
        let instant = max(0, Double(received - sample.bytes) / elapsed)
        let speed = sample.speed == 0 ? instant : sample.speed * 0.65 + instant * 0.35
        samples[id] = (now, received, speed)
        return speed
    }

    private func makeRequest(url: URL, page: URL?, webView: WKWebView) async -> URLRequest {
        let cookies = await webView.configuration.websiteDataStore.httpCookieStore.allCookies()
        for cookie in cookies { HTTPCookieStorage.shared.setCookie(cookie) }
        var request = URLRequest(url: url)
        request.httpShouldHandleCookies = true
        request.cachePolicy = .reloadIgnoringLocalCacheData
        if let page, page.scheme == "http" || page.scheme == "https" {
            request.setValue(page.absoluteString, forHTTPHeaderField: "Referer")
        }
        let matching = cookies.filter { Self.cookie($0, matches: url) }
        if let header = HTTPCookie.requestHeaderFields(with: matching)["Cookie"], !header.isEmpty {
            request.setValue(header, forHTTPHeaderField: "Cookie")
        }
        if let agent = try? await webView.evaluateJavaScript("navigator.userAgent") as? String, !agent.isEmpty {
            request.setValue(agent, forHTTPHeaderField: "User-Agent")
        }
        return request
    }

    private func probe(_ request: URLRequest) async -> (Int64, Bool) {
        var ranged = request
        ranged.setValue("bytes=0-0", forHTTPHeaderField: "Range")
        return await withCheckedContinuation { continuation in
            let probe = RangeProbe(continuation)
            let configuration = URLSessionConfiguration.ephemeral
            configuration.timeoutIntervalForRequest = 12
            configuration.httpCookieStorage = HTTPCookieStorage.shared
            configuration.httpMaximumConnectionsPerHost = 1
            let probeSession = URLSession(configuration: configuration, delegate: probe, delegateQueue: nil)
            probeSession.dataTask(with: ranged).resume()
        }
    }

    private func streamCount(length: Int64, ranges: Bool, fast: Bool) -> Int {
        guard fast, ranges, length >= 2_000_000 else { return 1 }
        if length < 8_000_000 { return 4 }
        if length < 32_000_000 { return 6 }
        return 8
    }

    private func split(length: Int64, count: Int) -> [DownloadSlice] {
        let width = length / Int64(count)
        var slices: [DownloadSlice] = []
        var start: Int64 = 0
        for index in 0..<count {
            let end = index == count - 1 ? length - 1 : start + width - 1
            slices.append(DownloadSlice(index: index, start: start, end: end))
            start = end + 1
        }
        return slices
    }

    private func notice(_ kind: String, success: Bool) {
        let text: String
        if kind == "video" {
            text = success ? "Video saved to Downloads" : "Couldn't save this video."
        } else if success {
            text = "Saved to Downloads"
        } else {
            text = "Couldn't download this file."
        }
        onNotice?(text)
    }

    private static func cookie(_ cookie: HTTPCookie, matches url: URL) -> Bool {
        guard let host = url.host?.lowercased() else { return false }
        let domain = cookie.domain.lowercased()
        let bare = domain.hasPrefix(".") ? String(domain.dropFirst()) : domain
        return host == bare || host.hasSuffix(".\(bare)")
    }
}
