import CommonCrypto
import Foundation
import SwiftUI
import UniformTypeIdentifiers
import WebKit

enum FrameColor: String, CaseIterable, Identifiable {
    case graphite, blue, purple, pink, red, orange, yellow, green

    var id: String { rawValue }
    var title: String { rawValue.capitalized }
    var hex: String {
        switch self {
        case .graphite: "#8e8e93"
        case .blue: "#007aff"
        case .purple: "#af52de"
        case .pink: "#ff2d55"
        case .red: "#ff3b30"
        case .orange: "#ff9500"
        case .yellow: "#ffcc00"
        case .green: "#34c759"
        }
    }
}

enum SearchEngine: String, CaseIterable, Identifiable {
    case google, bing, ecosia, startpage

    var id: String { rawValue }
    var title: String {
        switch self {
        case .google: "Google"
        case .bing: "Bing"
        case .ecosia: "Ecosia"
        case .startpage: "Startpage"
        }
    }
    var queryPrefix: String {
        switch self {
        case .google: "https://www.google.com/search?q="
        case .bing: "https://www.bing.com/search?q="
        case .ecosia: "https://www.ecosia.org/search?q="
        case .startpage: "https://www.startpage.com/do/search?q="
        }
    }
}

struct GalleryTheme: Identifiable {
    let id: String
    let name: String
    let colorHex: String
    let dark: Bool
    let colors: [Color]

    static let all: [GalleryTheme] = [
        GalleryTheme(id: "aurora", name: "Aurora", colorHex: "#2fb39a", dark: true, colors: [Color(hex: "#061826"), Color(hex: "#0b1f3a"), Color(hex: "#3fe0b0")]),
        GalleryTheme(id: "ocean", name: "Ocean", colorHex: "#1e7fd8", dark: true, colors: [Color(hex: "#021b3a"), Color(hex: "#013a63"), Color(hex: "#00c6ff")]),
        GalleryTheme(id: "sunset", name: "Sunset", colorHex: "#ff6f61", dark: true, colors: [Color(hex: "#2b1055"), Color(hex: "#ff5f6d"), Color(hex: "#ffb347")]),
        GalleryTheme(id: "forest", name: "Forest", colorHex: "#3f9b54", dark: true, colors: [Color(hex: "#081c10"), Color(hex: "#133d22"), Color(hex: "#4caf50")]),
        GalleryTheme(id: "nebula", name: "Nebula", colorHex: "#b44be1", dark: true, colors: [Color(hex: "#05030f"), Color(hex: "#4361ee"), Color(hex: "#ff4ecd")]),
        GalleryTheme(id: "midnight", name: "Midnight", colorHex: "#4a5aa8", dark: true, colors: [Color(hex: "#05070f"), Color(hex: "#0d1330"), Color(hex: "#3a4a8a")]),
        GalleryTheme(id: "ember", name: "Ember", colorHex: "#ff5a1f", dark: true, colors: [Color(hex: "#120404"), Color(hex: "#4a1206"), Color(hex: "#ff6a00")]),
        GalleryTheme(id: "sakura", name: "Sakura", colorHex: "#f06292", dark: false, colors: [Color(hex: "#fde4ec"), Color(hex: "#ffadc2"), Color(hex: "#fff0f5")]),
        GalleryTheme(id: "desert", name: "Desert", colorHex: "#d4774a", dark: false, colors: [Color(hex: "#f3c58f"), Color(hex: "#d98c5f"), Color(hex: "#c1663c")]),
        GalleryTheme(id: "lavender", name: "Lavender", colorHex: "#8e7cf0", dark: false, colors: [Color(hex: "#c9b6f2"), Color(hex: "#a5b8f3"), Color(hex: "#e0c3fc")]),
        GalleryTheme(id: "glacier", name: "Glacier", colorHex: "#4a90d9", dark: false, colors: [Color(hex: "#e6f0fa"), Color(hex: "#b8d4f0"), Color(hex: "#ffffff")]),
        GalleryTheme(id: "citrus", name: "Citrus", colorHex: "#6aa84f", dark: false, colors: [Color(hex: "#d4fc79"), Color(hex: "#96e6a1"), Color(hex: "#f9f871")])
    ]

    static func find(_ id: String?) -> GalleryTheme? {
        all.first { $0.id == id }
    }
}

struct BrowserSettings: Codable, Equatable {
    var colorScheme = "system"
    var tabLayout = "automatic"
    var addressBar = "top"
    var loadStyle = "buffer"
    var glassOpacity = 14.0
    var showHomeButton = true
    var reduceMotion = false
    var startupMode = "home"
    var warnBeforeQuit = false
    var showClock = true
    var clock24Hour = false
    var showSpeedDials = true
    var showRecentSites = true
    var searchEngine = "google"
    var showBookmarksBar = false
    var openBookmarksInNewTab = false
    var cookiePolicy = "allow-all"
    var clearOnQuit = false
    var autoCheckUpdates = true
    var pauseDays = 0
    var pausedUntil: Date?
    var fastDownload = true
    var hideNowPlaying = false
    var forceDarkPages = false
    var activityDashboard = true

    enum CodingKeys: String, CodingKey {
        case colorScheme, tabLayout, addressBar, loadStyle, glassOpacity, showHomeButton, reduceMotion, startupMode, warnBeforeQuit
        case showClock, clock24Hour, showSpeedDials, showRecentSites, searchEngine, showBookmarksBar, openBookmarksInNewTab
        case cookiePolicy, clearOnQuit, autoCheckUpdates, pauseDays, pausedUntil, fastDownload, hideNowPlaying, forceDarkPages, activityDashboard
    }

    init() {}

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        colorScheme = try container.decodeIfPresent(String.self, forKey: .colorScheme) ?? "system"
        tabLayout = try container.decodeIfPresent(String.self, forKey: .tabLayout) ?? "automatic"
        addressBar = try container.decodeIfPresent(String.self, forKey: .addressBar) ?? "top"
        let storedLoad = try container.decodeIfPresent(String.self, forKey: .loadStyle) ?? "buffer"
        loadStyle = ["buffer", "pill", "address", "tab"].contains(storedLoad) ? storedLoad : "buffer"
        glassOpacity = try container.decodeIfPresent(Double.self, forKey: .glassOpacity) ?? 14
        showHomeButton = try container.decodeIfPresent(Bool.self, forKey: .showHomeButton) ?? true
        reduceMotion = try container.decodeIfPresent(Bool.self, forKey: .reduceMotion) ?? false
        startupMode = try container.decodeIfPresent(String.self, forKey: .startupMode) ?? "home"
        warnBeforeQuit = try container.decodeIfPresent(Bool.self, forKey: .warnBeforeQuit) ?? false
        showClock = try container.decodeIfPresent(Bool.self, forKey: .showClock) ?? true
        clock24Hour = try container.decodeIfPresent(Bool.self, forKey: .clock24Hour) ?? false
        showSpeedDials = try container.decodeIfPresent(Bool.self, forKey: .showSpeedDials) ?? true
        showRecentSites = try container.decodeIfPresent(Bool.self, forKey: .showRecentSites) ?? true
        searchEngine = try container.decodeIfPresent(String.self, forKey: .searchEngine) ?? "google"
        showBookmarksBar = try container.decodeIfPresent(Bool.self, forKey: .showBookmarksBar) ?? false
        openBookmarksInNewTab = try container.decodeIfPresent(Bool.self, forKey: .openBookmarksInNewTab) ?? false
        cookiePolicy = try container.decodeIfPresent(String.self, forKey: .cookiePolicy) ?? "allow-all"
        clearOnQuit = try container.decodeIfPresent(Bool.self, forKey: .clearOnQuit) ?? false
        autoCheckUpdates = try container.decodeIfPresent(Bool.self, forKey: .autoCheckUpdates) ?? true
        pauseDays = try container.decodeIfPresent(Int.self, forKey: .pauseDays) ?? 0
        pausedUntil = try container.decodeIfPresent(Date.self, forKey: .pausedUntil)
        fastDownload = try container.decodeIfPresent(Bool.self, forKey: .fastDownload) ?? true
        hideNowPlaying = try container.decodeIfPresent(Bool.self, forKey: .hideNowPlaying) ?? false
        forceDarkPages = try container.decodeIfPresent(Bool.self, forKey: .forceDarkPages) ?? false
        activityDashboard = try container.decodeIfPresent(Bool.self, forKey: .activityDashboard) ?? true
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(colorScheme, forKey: .colorScheme)
        try container.encode(tabLayout, forKey: .tabLayout)
        try container.encode(addressBar, forKey: .addressBar)
        try container.encode(loadStyle, forKey: .loadStyle)
        try container.encode(glassOpacity, forKey: .glassOpacity)
        try container.encode(showHomeButton, forKey: .showHomeButton)
        try container.encode(reduceMotion, forKey: .reduceMotion)
        try container.encode(startupMode, forKey: .startupMode)
        try container.encode(warnBeforeQuit, forKey: .warnBeforeQuit)
        try container.encode(showClock, forKey: .showClock)
        try container.encode(clock24Hour, forKey: .clock24Hour)
        try container.encode(showSpeedDials, forKey: .showSpeedDials)
        try container.encode(showRecentSites, forKey: .showRecentSites)
        try container.encode(searchEngine, forKey: .searchEngine)
        try container.encode(showBookmarksBar, forKey: .showBookmarksBar)
        try container.encode(openBookmarksInNewTab, forKey: .openBookmarksInNewTab)
        try container.encode(cookiePolicy, forKey: .cookiePolicy)
        try container.encode(clearOnQuit, forKey: .clearOnQuit)
        try container.encode(autoCheckUpdates, forKey: .autoCheckUpdates)
        try container.encode(pauseDays, forKey: .pauseDays)
        try container.encodeIfPresent(pausedUntil, forKey: .pausedUntil)
        try container.encode(fastDownload, forKey: .fastDownload)
        try container.encode(hideNowPlaying, forKey: .hideNowPlaying)
        try container.encode(forceDarkPages, forKey: .forceDarkPages)
        try container.encode(activityDashboard, forKey: .activityDashboard)
    }
}

struct Bookmark: Codable, Identifiable, Equatable {
    var id = UUID()
    var title: String
    var url: String
    var pinned = false
}

struct HistoryEntry: Codable, Identifiable, Equatable {
    var id = UUID()
    var title: String
    var url: String
    var visitedAt = Date()
}

struct ActivitySite: Identifiable, Equatable {
    var site: String
    var visits: Int
    var share: Double
    var id: String { site }
}

struct ActivityReport: Equatable {
    var total = 0
    var sites: [ActivitySite] = []
}

enum ActivityRange: String, CaseIterable, Identifiable {
    case day, month, half, year, life
    var id: String { rawValue }
    var title: String {
        switch self {
        case .day: "Daily"
        case .month: "Monthly"
        case .half: "Half yearly"
        case .year: "Yearly"
        case .life: "Lifetime"
        }
    }

    func starts(at now: Date = Date()) -> Date? {
        let calendar = Calendar.current
        switch self {
        case .day: return calendar.startOfDay(for: now)
        case .month: return calendar.date(from: calendar.dateComponents([.year, .month], from: now))
        case .half: return calendar.date(byAdding: .month, value: -6, to: calendar.startOfDay(for: now))
        case .year: return calendar.date(from: calendar.dateComponents([.year], from: now))
        case .life: return nil
        }
    }
}

enum WebsiteName {
    static func of(_ urlString: String) -> String {
        guard var host = URL(string: urlString)?.host?.lowercased() else { return "" }
        if host.hasPrefix("www.") { host.removeFirst(4) }
        let parts = host.split(separator: ".").map(String.init)
        let shared: Set<String> = ["ac", "co", "com", "edu", "go", "gov", "ne", "net", "or", "org"]
        if parts.count >= 3, parts[parts.count - 1].count == 2, shared.contains(parts[parts.count - 2]) {
            return parts.suffix(3).joined(separator: ".")
        }
        if parts.count >= 2 { return parts.suffix(2).joined(separator: ".") }
        return host
    }
}

struct DownloadEntry: Codable, Identifiable, Equatable {
    var id: UUID
    var title: String
    var path: String
    var createdAt: Date
    var sourceURL: String
    var state: String
    var received: Int64
    var expected: Int64
    var kind: String
    var speed: Double
    var streams: Int

    var category: String {
        if kind == "video" { return "videos" }
        let ext = DownloadFiles.fileExtension(title: title, path: path, source: sourceURL)
        if DownloadFiles.images.contains(ext) { return "images" }
        if DownloadFiles.videos.contains(ext) { return "videos" }
        if DownloadFiles.docs.contains(ext) { return "docs" }
        return "others"
    }

    var fraction: Double {
        guard expected > 0 else { return state == "finished" ? 1 : 0 }
        return min(1, Double(received) / Double(expected))
    }

    init(title: String, path: String = "", sourceURL: String = "", state: String = "finished", kind: String = "file") {
        id = UUID()
        self.title = title
        self.path = path
        createdAt = Date()
        self.sourceURL = sourceURL
        self.state = state
        received = 0
        expected = 0
        self.kind = kind
        speed = 0
        streams = 1
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decodeIfPresent(UUID.self, forKey: .id) ?? UUID()
        title = try container.decodeIfPresent(String.self, forKey: .title) ?? "Download"
        path = try container.decodeIfPresent(String.self, forKey: .path) ?? ""
        createdAt = try container.decodeIfPresent(Date.self, forKey: .createdAt) ?? Date()
        sourceURL = try container.decodeIfPresent(String.self, forKey: .sourceURL) ?? ""
        state = try container.decodeIfPresent(String.self, forKey: .state) ?? "finished"
        received = try container.decodeIfPresent(Int64.self, forKey: .received) ?? 0
        expected = try container.decodeIfPresent(Int64.self, forKey: .expected) ?? 0
        kind = try container.decodeIfPresent(String.self, forKey: .kind) ?? "file"
        speed = try container.decodeIfPresent(Double.self, forKey: .speed) ?? 0
        streams = try container.decodeIfPresent(Int.self, forKey: .streams) ?? 1
    }
}

struct BrowserProfile: Codable, Identifiable, Equatable {
    var id = UUID()
    var name: String
    var color: String
    var themeColor: String
    var galleryID: String?
    var backgroundImagePath: String?
    var bookmarks: [Bookmark] = []
    var history: [HistoryEntry] = []
    var downloads: [DownloadEntry] = []
    var savedTabs: [String] = []

    var themeHex: String {
        if let preset = FrameColor(rawValue: themeColor) { return preset.hex }
        if themeColor.hasPrefix("#"), themeColor.count == 7 { return themeColor.lowercased() }
        return FrameColor.purple.hex
    }

    var themeTitle: String {
        if backgroundImagePath != nil { return "Photo" }
        if let gallery = GalleryTheme.find(galleryID) { return gallery.name }
        return FrameColor(rawValue: themeColor)?.title ?? "Custom"
    }

    var newTabIsDark: Bool {
        if backgroundImagePath != nil { return true }
        if let gallery = GalleryTheme.find(galleryID) { return gallery.dark }
        return colorIsDark(themeHex)
    }
}

struct LockState: Codable, Equatable {
    var enabled = false
    var salt = Data()
    var hash = Data()
    var failures = 0
    var lockedOutUntil: Date?
    var autoLockMinutes = 0
    var lockOnLaunch = false
    var lockOnBackground = false
    var isLocked = false
}

struct ArtemisDocument: Codable {
    var settings = BrowserSettings()
    var profiles: [BrowserProfile] = [BrowserProfile(name: "Personal", color: "purple", themeColor: "purple")]
    var activeProfileID = UUID()
    var lock = LockState()
    var timedSessionEnds: Date?
    var showWelcome = true

    init() {
        activeProfileID = profiles[0].id
    }
}

@MainActor
@Observable
final class SettingsStore {
    var document = ArtemisDocument()
    var blocker = BlockerSettings()
    var lastActivity = Date()
    private(set) var updateMessage = "Updates aren’t set up for this build."

    init() {
        if let data = try? Data(contentsOf: Self.fileURL),
           let stored = try? JSONDecoder().decode(ArtemisDocument.self, from: data) {
            document = stored
        } else if let legacy = UserDefaults.standard.string(forKey: "artemis.paneTint"), FrameColor(rawValue: legacy) != nil {
            document.profiles[0].themeColor = legacy
            document.profiles[0].color = legacy == "green" ? "green" : legacy
        }
        if document.lock.enabled && (document.lock.lockOnLaunch || document.lock.isLocked) {
            document.lock.isLocked = true
        }
        if let until = document.settings.pausedUntil, until <= Date() {
            document.settings.pauseDays = 0
            document.settings.pausedUntil = nil
        }
        if let data = try? Data(contentsOf: Self.blockerURL),
           let stored = try? JSONDecoder().decode(BlockerSettings.self, from: data) {
            blocker = stored
        }
        _ = applySettingsAppValues()
        save()
    }

    var active: BrowserProfile {
        document.profiles.first { $0.id == document.activeProfileID } ?? document.profiles[0]
    }

    var frameHex: String { active.themeHex }
    var frameColor: Color { Color(hex: frameHex) }
    var preferredScheme: ColorScheme? {
        switch document.settings.colorScheme {
        case "light": .light
        case "dark": .dark
        default: nil
        }
    }

    var searchEngine: SearchEngine {
        SearchEngine(rawValue: document.settings.searchEngine) ?? .google
    }

    func setting<T>(_ keyPath: WritableKeyPath<BrowserSettings, T>) -> Binding<T> {
        Binding(
            get: { self.document.settings[keyPath: keyPath] },
            set: { value in self.mutate { $0.settings[keyPath: keyPath] = value } }
        )
    }

    func mutate(_ body: (inout ArtemisDocument) -> Void, save: Bool = true) {
        body(&document)
        if save { self.save() }
    }

    func updateActive(_ body: (inout BrowserProfile) -> Void, save: Bool = true) {
        mutate({ document in
            guard let index = document.profiles.firstIndex(where: { $0.id == document.activeProfileID }) else { return }
            body(&document.profiles[index])
        }, save: save)
    }

    func touch() { lastActivity = Date() }

    func setThemeColor(_ value: String) {
        updateActive { $0.themeColor = value }
    }

    func setGallery(_ id: String?) {
        updateActive {
            $0.galleryID = id
            $0.backgroundImagePath = nil
            if let theme = GalleryTheme.find(id) {
                $0.themeColor = theme.colorHex
            }
        }
    }

    func setBackgroundImage(_ data: Data) {
        let url = Self.themesDirectory.appendingPathComponent("\(active.id.uuidString).jpg")
        try? data.write(to: url, options: .atomic)
        updateActive {
            $0.backgroundImagePath = url.path
            $0.galleryID = nil
        }
    }

    func resetTheme() {
        let path = active.backgroundImagePath
        updateActive {
            $0.themeColor = "purple"
            $0.galleryID = nil
            $0.backgroundImagePath = nil
        }
        if let path { try? FileManager.default.removeItem(atPath: path) }
    }

    func setPause(days: Int) {
        let choice = [0, 7, 14, 30, 60].contains(days) ? days : 0
        mutate {
            $0.settings.pauseDays = choice
            $0.settings.pausedUntil = choice == 0 ? nil : Date().addingTimeInterval(Double(choice) * 86_400)
        }
    }

    func checkForUpdates() {
        if let until = document.settings.pausedUntil, until > Date(), document.settings.pauseDays > 0 {
            updateMessage = "Automatic checks are paused. A manual check still needs an update source, and this build doesn’t have one yet."
        } else {
            updateMessage = "Updates aren’t set up for this build."
        }
    }

    func addBookmark(title: String, url: String) {
        guard url.hasPrefix("http://") || url.hasPrefix("https://") else { return }
        updateActive { profile in
            if let index = profile.bookmarks.firstIndex(where: { $0.url == url }) {
                profile.bookmarks[index].title = title
            } else {
                profile.bookmarks.insert(Bookmark(title: title, url: url), at: 0)
            }
        }
    }

    func removeBookmark(_ id: UUID) {
        updateActive { $0.bookmarks.removeAll { $0.id == id } }
    }

    func togglePin(_ id: UUID) {
        updateActive { profile in
            guard let index = profile.bookmarks.firstIndex(where: { $0.id == id }) else { return }
            profile.bookmarks[index].pinned.toggle()
        }
    }

    func deleteAllBookmarks() {
        updateActive { $0.bookmarks.removeAll() }
    }

    func importBookmarks(html: String) -> Int {
        guard let regex = try? NSRegularExpression(pattern: "<a\\s[^>]*href\\s*=\\s*[\"']([^\"']+)[\"'][^>]*>(.*?)</a>", options: [.caseInsensitive, .dotMatchesLineSeparators]) else { return 0 }
        let range = NSRange(html.startIndex..., in: html)
        var added = 0
        var found: [Bookmark] = []
        regex.enumerateMatches(in: html, range: range) { match, _, _ in
            guard let match, match.numberOfRanges > 2,
                  let urlRange = Range(match.range(at: 1), in: html),
                  let titleRange = Range(match.range(at: 2), in: html) else { return }
            let url = String(html[urlRange])
            guard url.hasPrefix("http://") || url.hasPrefix("https://") else { return }
            let title = String(html[titleRange]).replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
            found.append(Bookmark(title: title.isEmpty ? url : title, url: url))
        }
        updateActive { profile in
            for bookmark in found where !profile.bookmarks.contains(where: { $0.url == bookmark.url }) {
                profile.bookmarks.append(bookmark)
                added += 1
            }
        }
        return added
    }

    func bookmarkExport() -> String {
        var lines = [
            "<!DOCTYPE NETSCAPE-Bookmark-file-1>",
            "<META HTTP-EQUIV=\"Content-Type\" CONTENT=\"text/html; charset=UTF-8\">",
            "<TITLE>Bookmarks</TITLE>",
            "<H1>Bookmarks</H1>",
            "<DL><p>"
        ]
        for bookmark in active.bookmarks {
            let title = bookmark.title.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
            lines.append("<DT><A HREF=\"\(bookmark.url)\">\(title)</A>")
        }
        lines.append("</DL><p>")
        return lines.joined(separator: "\n")
    }

    func recordVisit(title: String, url: URL) {
        guard url.scheme == "http" || url.scheme == "https" else { return }
        updateActive { profile in
            if let latest = profile.history.first, latest.url == url.absoluteString, Date().timeIntervalSince(latest.visitedAt) < 5 {
                return
            }
            profile.history.insert(HistoryEntry(title: title.isEmpty ? (url.host ?? url.absoluteString) : title, url: url.absoluteString), at: 0)
            if profile.history.count > 5000 { profile.history.removeLast(profile.history.count - 5000) }
        }
    }

    func clearHistory() {
        updateActive { $0.history.removeAll() }
    }

    func activityReport(_ range: ActivityRange) -> ActivityReport {
        let start = range.starts()
        var counts: [String: Int] = [:]
        var total = 0
        for entry in active.history {
            if let start, entry.visitedAt < start { continue }
            let site = WebsiteName.of(entry.url)
            guard !site.isEmpty else { continue }
            counts[site, default: 0] += 1
            total += 1
        }
        let ranked = counts.sorted { $0.value == $1.value ? $0.key < $1.key : $0.value > $1.value }.prefix(12)
        let maxVisits = ranked.first?.value ?? 1
        return ActivityReport(total: total, sites: ranked.map {
            ActivitySite(site: $0.key, visits: $0.value, share: Double($0.value) / Double(maxVisits))
        })
    }

    func recordDownload(title: String, path: String) {
        updateActive { profile in
            profile.downloads.insert(DownloadEntry(title: title, path: path, state: "finished"), at: 0)
            if profile.downloads.count > 200 { profile.downloads.removeLast(profile.downloads.count - 200) }
        }
    }

    @discardableResult
    func insertDownload(title: String, sourceURL: String, kind: String) -> UUID {
        let entry = DownloadEntry(title: title, sourceURL: sourceURL, state: "downloading", kind: kind)
        updateActive { profile in
            profile.downloads.insert(entry, at: 0)
            if profile.downloads.count > 200 { profile.downloads.removeLast(profile.downloads.count - 200) }
        }
        return entry.id
    }

    func noteDownloadProgress(id: UUID, received: Int64, expected: Int64, speed: Double = 0, streams: Int = 0) {
        let now = Date()
        let persist = now.timeIntervalSince(lastProgressSave) > 0.4
        if persist { lastProgressSave = now }
        modifyDownload(id, save: persist) { entry in
            guard entry.state == "downloading" else { return }
            entry.received = received
            if expected > 0 { entry.expected = expected }
            if speed > 0 { entry.speed = speed }
            if streams > 1 { entry.streams = streams }
        }
    }

    func rememberDownloadFile(id: UUID, path: String, streams: Int, expected: Int64) {
        modifyDownload(id) { entry in
            guard entry.state == "downloading" else { return }
            entry.path = path
            entry.streams = streams
            if expected > 0 { entry.expected = expected }
        }
    }

    func finishDownload(id: UUID, path: String, title: String) -> String {
        var kind = "file"
        modifyDownload(id) { entry in
            kind = entry.kind
            entry.state = "finished"
            entry.path = path
            entry.title = title
            if entry.expected <= 0 { entry.expected = max(entry.received, 1) }
            entry.received = max(entry.received, entry.expected)
        }
        return kind
    }

    func failDownload(id: UUID) -> String? {
        var kind: String?
        modifyDownload(id) { entry in
            guard entry.state == "downloading" else { return }
            entry.state = "failed"
            kind = entry.kind
        }
        return kind
    }

    func markAbandonedDownloads(except live: Set<UUID>) {
        let cutoff = Date().addingTimeInterval(-3)
        mutate { document in
            for profileIndex in document.profiles.indices {
                for index in document.profiles[profileIndex].downloads.indices {
                    let entry = document.profiles[profileIndex].downloads[index]
                    guard entry.state == "downloading", !live.contains(entry.id), entry.createdAt < cutoff else { continue }
                    document.profiles[profileIndex].downloads[index].state = "failed"
                }
            }
        }
    }

    func clearDownloads() {
        DownloadCenter.shared.cancelAll()
        updateActive { $0.downloads.removeAll() }
    }

    private var lastProgressSave = Date.distantPast

    private func modifyDownload(_ id: UUID, save: Bool = true, _ body: (inout DownloadEntry) -> Void) {
        mutate({ document in
            for profileIndex in document.profiles.indices {
                guard let index = document.profiles[profileIndex].downloads.firstIndex(where: { $0.id == id }) else { continue }
                body(&document.profiles[profileIndex].downloads[index])
                return
            }
        }, save: save)
    }

    func addProfile(name: String, color: String) {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        let profile = BrowserProfile(name: String(trimmed.prefix(40)), color: color, themeColor: color)
        mutate {
            $0.profiles.append(profile)
            $0.activeProfileID = profile.id
        }
    }

    func deleteProfile(_ id: UUID) {
        guard document.profiles.count > 1 else { return }
        let path = document.profiles.first { $0.id == id }?.backgroundImagePath
        mutate { document in
            document.profiles.removeAll { $0.id == id }
            if document.activeProfileID == id { document.activeProfileID = document.profiles[0].id }
        }
        if let path { try? FileManager.default.removeItem(atPath: path) }
        WKWebsiteDataStore(forIdentifier: id).removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) { }
    }

    func dataStore(isPrivate: Bool) -> WKWebsiteDataStore {
        if isPrivate || document.settings.cookiePolicy == "block-all" { return .nonPersistent() }
        return WKWebsiteDataStore(forIdentifier: active.id)
    }

    func clearWebsiteData() {
        let store = WKWebsiteDataStore(forIdentifier: active.id)
        store.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) { }
    }

    func setPasscode(current: String, new: String, confirm: String) -> String? {
        if document.lock.enabled && !passcodeMatches(current) { return "Current passcode is incorrect." }
        guard new.count >= 4, new.count <= 32 else { return "Use 4 to 32 characters." }
        guard new == confirm else { return "Those passcodes don’t match." }
        let salt = Data((0..<16).map { _ in UInt8.random(in: 0...255) })
        mutate {
            $0.lock.enabled = true
            $0.lock.salt = salt
            $0.lock.hash = derive(new, salt: salt)
            $0.lock.failures = 0
            $0.lock.lockedOutUntil = nil
            $0.lock.isLocked = false
        }
        return nil
    }

    func removePasscode(_ current: String) -> String? {
        guard passcodeMatches(current) else { return "Current passcode is incorrect." }
        mutate { $0.lock = LockState() }
        return nil
    }

    func unlock(_ passcode: String) -> String? {
        if let until = document.lock.lockedOutUntil, until > Date() {
            let seconds = Int(until.timeIntervalSinceNow.rounded(.up))
            return "Try again in \(max(seconds, 1)) seconds."
        }
        guard passcodeMatches(passcode) else {
            mutate {
                $0.lock.failures += 1
                if $0.lock.failures >= 5 {
                    $0.lock.failures = 0
                    $0.lock.lockedOutUntil = Date().addingTimeInterval(30)
                }
            }
            return "Incorrect passcode."
        }
        mutate {
            $0.lock.failures = 0
            $0.lock.lockedOutUntil = nil
            $0.lock.isLocked = false
        }
        touch()
        return nil
    }

    func lockNow() {
        guard document.lock.enabled else { return }
        mutate { $0.lock.isLocked = true }
    }

    func lockIfIdle() {
        guard document.lock.enabled, !document.lock.isLocked, document.lock.autoLockMinutes > 0 else { return }
        if Date().timeIntervalSince(lastActivity) >= Double(document.lock.autoLockMinutes) * 60 {
            lockNow()
        }
    }

    func handleBackground() {
        if document.settings.clearOnQuit { clearWebsiteData() }
        if document.lock.enabled && document.lock.lockOnBackground { lockNow() }
    }

    func resetEverything() {
        let ids = document.profiles.map(\.id)
        for id in ids {
            WKWebsiteDataStore(forIdentifier: id).removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) { }
        }
        WKWebsiteDataStore.default().removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) { }
        try? FileManager.default.removeItem(at: Self.themesDirectory)
        document = ArtemisDocument()
        document.showWelcome = false
        blocker = BlockerSettings()
        save()
        saveBlocker()
    }

    func setBlockerLevel(_ level: String) {
        let known = ["off", "light", "strong", "aggressive"] + blocker.custom.map(\.id)
        guard known.contains(level) else { return }
        var next = blocker
        next.level = level
        blocker = next
        saveBlocker()
    }

    func saveBlockerEdit(level: String, blockText: String, allowText: String) -> [String] {
        guard ["light", "strong", "aggressive"].contains(level) else { return [] }
        let block = BlockerDomains.parse(blockText)
        let allow = BlockerDomains.parse(allowText)
        var next = blocker
        next.edits[level] = BlockerEdit(block: block.domains, allow: allow.domains)
        blocker = next
        saveBlocker()
        return block.ignored + allow.ignored
    }

    func addBlockerLevel(name: String, domainText: String) -> String? {
        let title = name.split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(40)
        guard !title.isEmpty else { return "Give the level a name." }
        guard blocker.custom.count < 12 else { return "You can keep up to 12 custom levels." }
        let parsed = BlockerDomains.parse(domainText)
        guard !parsed.domains.isEmpty else { return "Add at least one domain, like ads.example.com." }
        var next = blocker
        let id = "custom-\(String(UUID().uuidString.prefix(8)).lowercased())"
        next.custom.append(CustomBlockerLevel(id: id, name: String(title), domains: parsed.domains))
        next.level = id
        blocker = next
        saveBlocker()
        return nil
    }

    func updateBlockerLevel(id: String, domainText: String) -> String? {
        guard let index = blocker.custom.firstIndex(where: { $0.id == id }) else { return "That level is gone." }
        let parsed = BlockerDomains.parse(domainText)
        guard !parsed.domains.isEmpty else { return "Add at least one domain, like ads.example.com." }
        var next = blocker
        next.custom[index].domains = parsed.domains
        blocker = next
        saveBlocker()
        return nil
    }

    func deleteBlockerLevel(id: String) {
        var next = blocker
        next.custom.removeAll { $0.id == id }
        if next.level == id { next.level = "strong" }
        blocker = next
        saveBlocker()
    }

    private func saveBlocker() {
        try? FileManager.default.createDirectory(at: Self.supportDirectory, withIntermediateDirectories: true)
        guard let data = try? JSONEncoder().encode(blocker) else { return }
        try? data.write(to: Self.blockerURL, options: .atomic)
        publishSettingsApp()
    }

    func dismissWelcome() {
        mutate { $0.showWelcome = false }
    }

    func replayWelcome() {
        mutate { $0.showWelcome = true }
    }

    private func passcodeMatches(_ passcode: String) -> Bool {
        guard document.lock.enabled else { return false }
        let derived = derive(passcode, salt: document.lock.salt)
        guard derived.count == document.lock.hash.count, !derived.isEmpty else { return false }
        return zip(derived, document.lock.hash).reduce(UInt8(0)) { $0 | ($1.0 ^ $1.1) } == 0
    }

    private func derive(_ password: String, salt: Data) -> Data {
        let passwordBytes = Array(password.utf8)
        let saltBytes = Array(salt)
        var derived = [UInt8](repeating: 0, count: 32)
        let derivedCount = derived.count
        let status = passwordBytes.withUnsafeBufferPointer { passwordBuffer in
            saltBytes.withUnsafeBufferPointer { saltBuffer in
                derived.withUnsafeMutableBufferPointer { derivedBuffer in
                    CCKeyDerivationPBKDF(
                        CCPBKDFAlgorithm(kCCPBKDF2),
                        passwordBuffer.baseAddress,
                        passwordBytes.count,
                        saltBuffer.baseAddress,
                        saltBytes.count,
                        CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256),
                        50_000,
                        derivedBuffer.baseAddress,
                        derivedCount
                    )
                }
            }
        }
        return status == kCCSuccess ? Data(derived) : Data()
    }

    private func save() {
        try? FileManager.default.createDirectory(at: Self.supportDirectory, withIntermediateDirectories: true)
        guard let data = try? JSONEncoder().encode(document) else { return }
        try? data.write(to: Self.fileURL, options: .atomic)
        publishSettingsApp()
    }

    func applySettingsAppValues() -> (blocker: Bool, cookies: Bool) {
        let defaults = UserDefaults.standard
        let previousCookies = document.settings.cookiePolicy
        var next = document.settings
        var changed = false
        func take(_ key: String, _ allowed: Set<String>, _ path: WritableKeyPath<BrowserSettings, String>) {
            guard let value = defaults.string(forKey: key), allowed.contains(value), next[keyPath: path] != value else { return }
            next[keyPath: path] = value
            changed = true
        }
        func takeBool(_ key: String, _ path: WritableKeyPath<BrowserSettings, Bool>) {
            guard defaults.object(forKey: key) != nil else { return }
            let value = defaults.bool(forKey: key)
            guard next[keyPath: path] != value else { return }
            next[keyPath: path] = value
            changed = true
        }
        take("artemis.colorScheme", ["light", "dark", "system"], \.colorScheme)
        take("artemis.tabLayout", ["automatic", "horizontal", "vertical"], \.tabLayout)
        take("artemis.addressBar", ["top", "bottom"], \.addressBar)
        take("artemis.loadStyle", ["buffer", "pill", "address", "tab"], \.loadStyle)
        take("artemis.startupMode", ["home", "restore"], \.startupMode)
        take("artemis.searchEngine", ["google", "bing", "ecosia", "startpage"], \.searchEngine)
        take("artemis.cookiePolicy", ["allow-all", "block-third-party", "block-all"], \.cookiePolicy)
        takeBool("artemis.showHomeButton", \.showHomeButton)
        takeBool("artemis.reduceMotion", \.reduceMotion)
        takeBool("artemis.warnBeforeQuit", \.warnBeforeQuit)
        takeBool("artemis.showClock", \.showClock)
        takeBool("artemis.clock24Hour", \.clock24Hour)
        takeBool("artemis.showSpeedDials", \.showSpeedDials)
        takeBool("artemis.showRecentSites", \.showRecentSites)
        takeBool("artemis.showBookmarksBar", \.showBookmarksBar)
        takeBool("artemis.openBookmarksInNewTab", \.openBookmarksInNewTab)
        takeBool("artemis.clearOnQuit", \.clearOnQuit)
        takeBool("artemis.fastDownload", \.fastDownload)
        takeBool("artemis.hideNowPlaying", \.hideNowPlaying)
        takeBool("artemis.forceDarkPages", \.forceDarkPages)
        takeBool("artemis.activityDashboard", \.activityDashboard)
        if defaults.object(forKey: "artemis.glassOpacity") != nil {
            let value = min(100, max(10, defaults.double(forKey: "artemis.glassOpacity")))
            if abs(next.glassOpacity - value) > 0.4 {
                next.glassOpacity = value
                changed = true
            }
        }
        let builtinLevels: Set<String> = ["off", "light", "strong", "aggressive"]
        var blockerChanged = false
        if builtinLevels.contains(blocker.level),
           let level = defaults.string(forKey: "artemis.blockerLevel"),
           builtinLevels.contains(level),
           level != blocker.level {
            var nextBlocker = blocker
            nextBlocker.level = level
            blocker = nextBlocker
            blockerChanged = true
        }
        let cookiesChanged = next.cookiePolicy != previousCookies
        if changed || blockerChanged {
            document.settings = next
            save()
            if blockerChanged { saveBlocker() }
        } else {
            publishSettingsApp()
        }
        return (blockerChanged, cookiesChanged)
    }

    func publishSettingsApp() {
        let settings = document.settings
        let defaults = UserDefaults.standard
        defaults.set(settings.colorScheme, forKey: "artemis.colorScheme")
        defaults.set(settings.tabLayout, forKey: "artemis.tabLayout")
        defaults.set(settings.addressBar, forKey: "artemis.addressBar")
        defaults.set(settings.loadStyle, forKey: "artemis.loadStyle")
        defaults.set(settings.glassOpacity, forKey: "artemis.glassOpacity")
        defaults.set(settings.showHomeButton, forKey: "artemis.showHomeButton")
        defaults.set(settings.reduceMotion, forKey: "artemis.reduceMotion")
        defaults.set(settings.startupMode, forKey: "artemis.startupMode")
        defaults.set(settings.warnBeforeQuit, forKey: "artemis.warnBeforeQuit")
        defaults.set(settings.showClock, forKey: "artemis.showClock")
        defaults.set(settings.clock24Hour, forKey: "artemis.clock24Hour")
        defaults.set(settings.showSpeedDials, forKey: "artemis.showSpeedDials")
        defaults.set(settings.showRecentSites, forKey: "artemis.showRecentSites")
        defaults.set(settings.showBookmarksBar, forKey: "artemis.showBookmarksBar")
        defaults.set(settings.openBookmarksInNewTab, forKey: "artemis.openBookmarksInNewTab")
        defaults.set(settings.searchEngine, forKey: "artemis.searchEngine")
        defaults.set(settings.cookiePolicy, forKey: "artemis.cookiePolicy")
        defaults.set(settings.clearOnQuit, forKey: "artemis.clearOnQuit")
        defaults.set(settings.fastDownload, forKey: "artemis.fastDownload")
        defaults.set(settings.hideNowPlaying, forKey: "artemis.hideNowPlaying")
        defaults.set(settings.forceDarkPages, forKey: "artemis.forceDarkPages")
        defaults.set(settings.activityDashboard, forKey: "artemis.activityDashboard")
        if ["off", "light", "strong", "aggressive"].contains(blocker.level) {
            defaults.set(blocker.level, forKey: "artemis.blockerLevel")
        }
    }

    private static var supportDirectory: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Artemis", isDirectory: true)
    }

    private static var fileURL: URL { supportDirectory.appendingPathComponent("browser.json") }
    private static var blockerURL: URL { supportDirectory.appendingPathComponent("blocker.json") }
    static var themesDirectory: URL {
        let url = supportDirectory.appendingPathComponent("Themes", isDirectory: true)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    nonisolated static var downloadsDirectory: URL {
        let url = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Downloads", isDirectory: true)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }
}

func colorIsDark(_ hex: String) -> Bool {
    let cleaned = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
    var value: UInt64 = 0
    Scanner(string: cleaned).scanHexInt64(&value)
    func channel(_ shift: Int) -> Double {
        let piece = Double((value >> shift) & 255) / 255
        return piece <= 0.04045 ? piece / 12.92 : pow((piece + 0.055) / 1.055, 2.4)
    }
    let luminance = 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0)
    return luminance < 0.32
}

extension Color {
    init(hex: String) {
        let cleaned = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        var value: UInt64 = 0
        Scanner(string: cleaned).scanHexInt64(&value)
        self.init(
            .sRGB,
            red: Double((value >> 16) & 255) / 255,
            green: Double((value >> 8) & 255) / 255,
            blue: Double(value & 255) / 255,
            opacity: 1
        )
    }
}

struct BookmarkHTML: FileDocument {
    static var readableContentTypes: [UTType] { [.html] }
    var text: String

    init(text: String) { self.text = text }
    init(configuration: ReadConfiguration) throws {
        text = configuration.file.regularFileContents.flatMap { String(data: $0, encoding: .utf8) } ?? ""
    }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: Data(text.utf8))
    }
}
