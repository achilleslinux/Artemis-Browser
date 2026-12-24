import AVFoundation
import MediaPlayer
import SwiftUI
import WebKit

struct VideoOffer: Equatable {
    var url: URL
    var page: URL?
    var name: String

    init?(_ body: [String: Any]) {
        guard let raw = body["url"] as? String, let url = URL(string: raw) else { return nil }
        let scheme = url.scheme?.lowercased() ?? ""
        guard scheme == "http" || scheme == "https" else { return nil }
        var path = url.path.lowercased()
        while path.hasSuffix("/") { path.removeLast() }
        if path.hasSuffix(".m3u8") || path.hasSuffix(".mpd") { return nil }
        self.url = url
        if let pageRaw = body["page"] as? String,
           let page = URL(string: pageRaw),
           let pageScheme = page.scheme?.lowercased(),
           pageScheme == "http" || pageScheme == "https" {
            self.page = page
        }
        let file = (url.lastPathComponent.removingPercentEncoding ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmed = file.isEmpty || file == "/" ? (url.host ?? "video") : file
        name = trimmed.count > 80 ? String(trimmed.prefix(80)) : trimmed
    }
}

private final class VideoGestureBridge: NSObject, WKScriptMessageHandler {
    weak var owner: BrowserTab?
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        let body = message.body
        Task { @MainActor in
            owner?.receiveVideoGesture(body)
        }
    }
}

private enum VideoGesture {
    static let script = """
    (() => {
      const channel = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.artemisVideo;
      if (!channel || window.__artemisVideoGesture) return;
      window.__artemisVideoGesture = true;
      let timer = 0;
      let started = 0;
      let origin = null;
      let current = null;
      let cancelled = false;
      function saveable(url) {
        if (!/^https?:/i.test(url)) return false;
        try {
          let path = new URL(url).pathname.toLowerCase();
          while (path.endsWith('/')) path = path.slice(0, -1);
          return !path.endsWith('.m3u8') && !path.endsWith('.mpd');
        } catch (error) { return false; }
      }
      function describe(video) {
        const urls = [];
        const push = (value) => { if (typeof value === 'string' && value && urls.indexOf(value) === -1) urls.push(value); };
        push(video.currentSrc);
        push(video.src);
        const sources = video.querySelectorAll('source');
        for (let i = 0; i < sources.length; i += 1) push(sources[i].src);
        let chosen = '';
        for (let i = 0; i < urls.length; i += 1) if (saveable(urls[i])) { chosen = urls[i]; break; }
        return { url: chosen, video: true, page: String(location.href || ''), title: String(document.title || '') };
      }
      function videoFromEvent(event) {
        const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
        for (const node of path) if (node && node.tagName === 'VIDEO') return node;
        const touch = event.touches && event.touches[0];
        if (!touch || !document.elementsFromPoint) return null;
        const stack = document.elementsFromPoint(touch.clientX, touch.clientY);
        for (const node of stack) {
          if (node && node.tagName === 'VIDEO') return node;
          const inner = node && node.shadowRoot && node.shadowRoot.elementFromPoint(touch.clientX, touch.clientY);
          if (inner && inner.tagName === 'VIDEO') return inner;
        }
        return null;
      }
      function post(phase, info) {
        channel.postMessage({
          phase: phase,
          url: info && info.url ? info.url : '',
          video: Boolean(info),
          page: info && info.page ? info.page : String(location.href || ''),
          title: info && info.title ? info.title : ''
        });
      }
      function hold() {
        timer = 0;
        if (!cancelled && current && current.url) post('hold', current);
      }
      document.addEventListener('touchstart', (event) => {
        if (timer) window.clearTimeout(timer);
        timer = 0;
        cancelled = false;
        const video = videoFromEvent(event);
        if (!video) {
          current = null;
          origin = null;
          post('clear');
          return;
        }
        current = describe(video);
        const touch = event.touches[0];
        origin = touch ? { x: touch.clientX, y: touch.clientY } : null;
        started = Date.now();
        post('down', current);
        if (current.url) timer = window.setTimeout(hold, 700);
      }, true);
      document.addEventListener('touchmove', (event) => {
        if (!origin || !timer) return;
        const touch = event.touches && event.touches[0];
        if (!touch) return;
        const dx = touch.clientX - origin.x;
        const dy = touch.clientY - origin.y;
        if (Math.hypot(dx, dy) > 16) {
          window.clearTimeout(timer);
          timer = 0;
          cancelled = true;
        }
      }, true);
      document.addEventListener('touchend', () => {
        const elapsed = Date.now() - started;
        const pending = timer;
        if (timer) window.clearTimeout(timer);
        timer = 0;
        origin = null;
        if (pending && !cancelled && elapsed >= 480 && current && current.url) post('hold', current);
      }, true);
      document.addEventListener('touchcancel', () => { origin = null; }, true);
      document.addEventListener('contextmenu', (event) => {
        const video = videoFromEvent(event);
        if (video && describe(video).url) event.preventDefault();
      }, true);
    })();
    """
}

@MainActor
@Observable
final class BrowserTab: Identifiable {
    let id = UUID()
    let isPrivate: Bool
    let webView: WKWebView
    var title = "New Tab"
    var url: URL?
    var isLoading = false
    var canGoBack = false
    var canGoForward = false
    var progress = 0.0
    var videoCandidate: VideoOffer?
    var videoCandidateAt = Date.distantPast
    var videoMenuPresented = false
    var videoHoldPresented = false
    var pinned = false
    var spaceID = "personal"
    var beginVideoDownload: ((VideoOffer) -> Void)?
    var onVideoHold: ((VideoOffer) -> Void)?
    private let videoBridge = VideoGestureBridge()

    init(isPrivate: Bool, dataStore: WKWebsiteDataStore) {
        self.isPrivate = isPrivate
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = dataStore
        configuration.allowsInlineMediaPlayback = true
        configuration.allowsAirPlayForMediaPlayback = !isPrivate
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        configuration.userContentController.addUserScript(WKUserScript(source: NowPlayingGuard.script, injectionTime: .atDocumentStart, forMainFrameOnly: false))
        configuration.userContentController.addUserScript(WKUserScript(source: BlockerEngine.youtubeScript, injectionTime: .atDocumentEnd, forMainFrameOnly: false))
        let world = WKContentWorld.world(name: "artemis")
        configuration.userContentController.add(videoBridge, contentWorld: world, name: "artemisVideo")
        configuration.userContentController.addUserScript(WKUserScript(source: VideoGesture.script, injectionTime: .atDocumentStart, forMainFrameOnly: false, in: world))
        webView = WKWebView(frame: .zero, configuration: configuration)
        webView.allowsBackForwardNavigationGestures = true
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.underPageBackgroundColor = .clear
        videoBridge.owner = self
    }

    func receiveVideoGesture(_ body: Any) {
        guard let dict = body as? [String: Any] else { return }
        let phase = dict["phase"] as? String ?? ""
        if phase == "clear" {
            videoCandidate = nil
            return
        }
        guard let offer = VideoOffer(dict) else {
            if phase == "down" { videoCandidate = nil }
            return
        }
        if phase == "down" {
            videoCandidate = offer
            videoCandidateAt = Date()
            videoMenuPresented = false
            videoHoldPresented = false
            return
        }
        if phase == "hold" {
            guard !videoMenuPresented, !videoHoldPresented else { return }
            videoHoldPresented = true
            onVideoHold?(offer)
        }
    }

    func refreshNavigation() {
        isLoading = webView.isLoading
        progress = webView.estimatedProgress
        canGoBack = webView.canGoBack
        canGoForward = webView.canGoForward
        if let current = webView.url, current.scheme == "http" || current.scheme == "https" {
            url = current
        }
        if let pageTitle = webView.title, !pageTitle.isEmpty, pageTitle != "about:blank" {
            title = pageTitle
        } else if let host = url?.host {
            title = host
        }
    }
}

@MainActor
@Observable
final class BrowserModel {
    let store: SettingsStore
    var tabs: [BrowserTab] = []
    var activeID: UUID?
    var addressDraft = ""
    var isEditingAddress = false
    var tabPendingClose: BrowserTab?
    var settingsMessage = ""
    var videoPrompt: VideoOffer?
    var videoPromptTabID: UUID?
    var downloadNotice: String?
    var spaces: [StudioSpace] = [StudioSpace(id: "personal", name: "Personal", color: "blue")]
    var activeSpaceID = "personal"
    var splitID: UUID?
    var focusedID: UUID?
    private var downloadNoticeTick = 0

    var active: BrowserTab? { tabs.first { $0.id == activeID } }
    var chrome: BrowserTab? {
        if let focusedID, let tab = tabs.first(where: { $0.id == focusedID }) {
            if splitTab == nil || tab.id == activeID || tab.id == splitID { return tab }
        }
        return active
    }
    var splitTab: BrowserTab? {
        guard let splitID else { return nil }
        return tabs.first { $0.id == splitID && $0.spaceID == activeSpaceID && $0.id != activeID }
    }
    var visibleTabs: [BrowserTab] {
        let mine = tabs.filter { $0.spaceID == activeSpaceID }
        return mine.filter(\.pinned) + mine.filter { !$0.pinned }
    }

    var isCurrentBookmarked: Bool {
        guard let url = chrome?.url?.absoluteString else { return false }
        return store.active.bookmarks.contains { $0.url == url }
    }

    var timedRemaining: String? {
        guard let end = store.document.timedSessionEnds, end > Date() else { return nil }
        let seconds = Int(end.timeIntervalSinceNow)
        return String(format: "%d:%02d", seconds / 60, seconds % 60)
    }

    init(store: SettingsStore) {
        self.store = store
        DownloadCenter.shared.attach(store)
        loadStudio()
        if store.document.settings.startupMode == "restore" {
            restoreSavedTabs(store.active.savedTabs)
        }
        if tabs.isEmpty { addTab(isPrivate: false) }
        else if visibleTabs.isEmpty, let first = tabs.first {
            activeSpaceID = first.spaceID
            saveStudio()
            select(first)
        } else if let first = visibleTabs.first { select(first) }
        DownloadCenter.shared.onNotice = { [weak self] text in
            self?.showDownloadNotice(text)
        }
        applyNowPlayingPolicy()
    }

    func makeTab(isPrivate: Bool) -> BrowserTab {
        let tab = BrowserTab(isPrivate: isPrivate, dataStore: store.dataStore(isPrivate: isPrivate))
        tab.spaceID = activeSpaceID
        BlockerEngine.shared.install(on: tab.webView)
        tab.webView.overrideUserInterfaceStyle = store.document.settings.forceDarkPages ? .dark : .unspecified
        return tab
    }

    func refreshBlocker(reloadPages: Bool) async {
        await BlockerEngine.shared.rebuild(store.blocker)
        for tab in tabs {
            BlockerEngine.shared.install(on: tab.webView)
            BlockerEngine.shared.applyYouTube(on: tab.webView)
            if reloadPages, tab.url != nil { tab.webView.reload() }
        }
    }

    func addTab(isPrivate: Bool) {
        store.touch()
        let tab = makeTab(isPrivate: isPrivate)
        tabs.append(tab)
        select(tab)
        persistOpenTabs()
    }

    func select(_ tab: BrowserTab) {
        store.touch()
        if splitTab != nil && (tab.id == activeID || tab.id == splitID) {
            focusPane(tab)
            return
        }
        if splitID != nil { splitID = nil }
        activeID = tab.id
        focusedID = tab.id
        if !isEditingAddress { addressDraft = tab.url?.absoluteString ?? "" }
        applyNowPlayingPolicy()
    }

    func focusPane(_ tab: BrowserTab) {
        guard tab.id == activeID || tab.id == splitID else { return }
        focusedID = tab.id
        if !isEditingAddress { addressDraft = tab.url?.absoluteString ?? "" }
    }

    func applyForceDark(reload: Bool) {
        let enabled = store.document.settings.forceDarkPages
        for tab in tabs {
            tab.webView.overrideUserInterfaceStyle = enabled ? .dark : .unspecified
            tab.webView.underPageBackgroundColor = enabled ? .black : .clear
            if reload, tab.url != nil { tab.webView.reload() }
        }
    }

    func applyNowPlayingPolicy() {
        let setting = store.document.settings.hideNowPlaying
        NowPlayingGuard.shared.setHidden(active?.isPrivate == true || setting)
        for tab in tabs {
            let hidden = tab.isPrivate || setting
            tab.webView.evaluateJavaScript("window.__artemisHideNowPlaying = \(hidden)") { _, _ in }
        }
    }

    func requestClose(_ tab: BrowserTab) {
        if store.document.settings.warnBeforeQuit && tabs.count > 1 {
            tabPendingClose = tab
        } else {
            close(tab)
        }
    }

    func close(_ tab: BrowserTab) {
        guard let index = tabs.firstIndex(where: { $0.id == tab.id }) else { return }
        if splitID == tab.id || activeID == tab.id { splitID = nil }
        if focusedID == tab.id { focusedID = nil }
        let space = tab.spaceID
        let wasActive = activeID == tab.id
        tabs.remove(at: index)
        tabPendingClose = nil
        if tabs.isEmpty {
            addTab(isPrivate: false)
            return
        }
        if wasActive {
            if let next = tabs.first(where: { $0.spaceID == space }) { select(next) }
            else { addTab(isPrivate: false) }
        }
        persistOpenTabs()
    }

    func load(_ input: String, in tab: BrowserTab) {
        guard let url = url(for: input) else { return }
        store.touch()
        tab.url = url
        tab.title = url.host ?? "Loading"
        focusPane(tab)
        addressDraft = url.absoluteString
        isEditingAddress = false
        tab.webView.load(URLRequest(url: url))
        persistOpenTabs()
    }

    func go(to input: String) {
        guard let tab = chrome else { return }
        load(input, in: tab)
    }

    func omniboxSuggestions(for raw: String) async -> [OmniboxSuggestion] {
        let query = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty, active?.isPrivate != true, chrome?.isPrivate != true else { return [] }
        let history = Self.historySuggestions(query, entries: store.active.history)
        if !history.isEmpty { return history }
        return await GoogleSuggest.fetch(query)
    }

    func acceptSuggestion(_ item: OmniboxSuggestion, fromStartPage: Bool) {
        if item.kind == "history" {
            if fromStartPage { open(item.url, newTab: false) } else { go(to: item.url) }
        } else if fromStartPage {
            openFromStartPage(item.title)
        } else {
            go(to: item.title)
        }
    }

    private static func historySuggestions(_ query: String, entries: [HistoryEntry]) -> [OmniboxSuggestion] {
        let needle = query.lowercased()
        var hits: [String: (item: OmniboxSuggestion, score: Double, visited: Date)] = [:]
        for (index, entry) in entries.enumerated() {
            guard let rawHost = URL(string: entry.url)?.host?.lowercased() else { continue }
            let host = rawHost.hasPrefix("www.") ? String(rawHost.dropFirst(4)) : rawHost
            let title = entry.title.lowercased()
            let url = entry.url.lowercased()
            guard title.contains(needle) || host.contains(needle) || url.contains(needle) else { continue }
            let rank: Double = host.hasPrefix(needle) ? 80 : title.hasPrefix(needle) ? 60 : host.contains(needle) ? 40 : title.contains(needle) ? 30 : 12
            let recency = max(0, 24 - Double(index) / 25)
            if var existing = hits[entry.url] {
                existing.score += 4
                if entry.visitedAt > existing.visited {
                    existing.visited = entry.visitedAt
                    existing.item = OmniboxSuggestion(kind: "history", title: entry.title, url: entry.url, detail: host)
                }
                hits[entry.url] = existing
            } else if hits.count < 40 {
                hits[entry.url] = (OmniboxSuggestion(kind: "history", title: entry.title, url: entry.url, detail: host), rank + recency, entry.visitedAt)
            }
        }
        return hits.values
            .sorted { $0.score == $1.score ? $0.visited > $1.visited : $0.score > $1.score }
            .prefix(6)
            .map(\.item)
    }

    func openFromStartPage(_ input: String) {
        if let partner = splitTab {
            load(input, in: partner)
            return
        }
        go(to: input)
    }

    func goHome() {
        guard let tab = chrome else { return }
        store.touch()
        tab.webView.stopLoading()
        tab.url = nil
        tab.title = "New Tab"
        tab.isLoading = false
        addressDraft = ""
        isEditingAddress = false
        tab.webView.load(URLRequest(url: URL(string: "about:blank")!))
    }

    func openNewWindow(_ url: URL) {
        let tab = makeTab(isPrivate: active?.isPrivate ?? false)
        tabs.append(tab)
        select(tab)
        go(to: url.absoluteString)
    }

    func open(_ urlString: String, newTab: Bool) {
        if newTab {
            addTab(isPrivate: chrome?.isPrivate ?? false)
            go(to: urlString)
            return
        }
        if let partner = splitTab, active?.url == nil {
            load(urlString, in: partner)
            return
        }
        go(to: urlString)
    }

    func toggleBookmark() {
        guard let url = chrome?.url else { return }
        if let existing = store.active.bookmarks.first(where: { $0.url == url.absoluteString }) {
            store.removeBookmark(existing.id)
        } else {
            store.addBookmark(title: chrome?.title ?? url.host ?? url.absoluteString, url: url.absoluteString)
        }
    }

    func presentVideoDownload(_ offer: VideoOffer, tabID: UUID) {
        videoPrompt = offer
        videoPromptTabID = tabID
    }

    func confirmVideoDownload() {
        guard let offer = videoPrompt, let tabID = videoPromptTabID, let tab = tabs.first(where: { $0.id == tabID }) else {
            videoPrompt = nil
            return
        }
        videoPrompt = nil
        videoPromptTabID = nil
        saveVideo(offer, from: tab)
    }

    func saveVideo(_ offer: VideoOffer, from tab: BrowserTab) {
        let id = store.insertDownload(title: offer.name, sourceURL: offer.url.absoluteString, kind: "video")
        showDownloadNotice("Saving video…")
        let webView = tab.webView
        let page = offer.page ?? webView.url
        Task {
            await DownloadCenter.shared.start(entryID: id, url: offer.url, page: page, webView: webView, store: store)
        }
    }

    func startFileDownload(url: URL, name: String) {
        guard let webView = active?.webView else { return }
        let title = name.isEmpty ? (url.lastPathComponent.isEmpty ? "download" : url.lastPathComponent) : name
        let id = store.insertDownload(title: title, sourceURL: url.absoluteString, kind: "file")
        let page = webView.url
        Task {
            await DownloadCenter.shared.start(entryID: id, url: url, page: page, webView: webView, store: store)
        }
    }

    func showDownloadNotice(_ text: String) {
        downloadNoticeTick += 1
        downloadNotice = text
        let tick = downloadNoticeTick
        Task {
            try? await Task.sleep(for: .seconds(3))
            if downloadNoticeTick == tick { downloadNotice = nil }
        }
    }

    func noteNavigation() {
        guard let tab = chrome, !isEditingAddress else { return }
        addressDraft = tab.url?.absoluteString ?? ""
    }

    func recordVisit(url: URL, title: String, isPrivate: Bool) {
        guard !isPrivate else { return }
        store.recordVisit(title: title, url: url)
        persistOpenTabs()
    }

    func stripThirdPartyCookies(in webView: WKWebView) {
        guard store.document.settings.cookiePolicy == "block-third-party",
              let host = webView.url?.host?.lowercased() else { return }
        let cookieStore = webView.configuration.websiteDataStore.httpCookieStore
        cookieStore.getAllCookies { cookies in
            let page = host.trimmingCharacters(in: CharacterSet(charactersIn: "."))
            for cookie in cookies {
                let domain = cookie.domain.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "."))
                if page == domain || page.hasSuffix("." + domain) { continue }
                cookieStore.delete(cookie)
            }
        }
    }

    func applyCookiePolicy() {
        rebuildKeepingPages()
    }

    func switchProfile(_ id: UUID) {
        guard id != store.document.activeProfileID else { return }
        persistOpenTabs()
        store.mutate { $0.activeProfileID = id }
        tabs.removeAll()
        splitID = nil
        loadStudio()
        if store.document.settings.startupMode == "restore" {
            restoreSavedTabs(store.active.savedTabs)
        }
        if tabs.isEmpty { addTab(isPrivate: false) }
        else if visibleTabs.isEmpty, let first = tabs.first {
            activeSpaceID = first.spaceID
            saveStudio()
            select(first)
        } else if let first = visibleTabs.first { select(first) }
    }

    func addProfile(name: String, color: String) {
        persistOpenTabs()
        store.addProfile(name: name, color: color)
        tabs.removeAll()
        addTab(isPrivate: false)
    }

    func deleteProfile(_ id: UUID) {
        let wasActive = store.document.activeProfileID == id
        store.deleteProfile(id)
        guard wasActive else { return }
        tabs.removeAll()
        addTab(isPrivate: false)
    }

    func startTimedSession(minutes: Int) {
        store.mutate { $0.timedSessionEnds = Date().addingTimeInterval(Double(minutes) * 60) }
        addTab(isPrivate: true)
    }

    func stopTimedSession() {
        store.mutate { $0.timedSessionEnds = nil }
        tabs.removeAll { $0.isPrivate }
        if tabs.isEmpty { addTab(isPrivate: false) }
        else if active == nil, let first = tabs.first { select(first) }
        persistOpenTabs()
    }

    func expireTimedSessionIfNeeded() {
        guard let end = store.document.timedSessionEnds, end <= Date() else { return }
        stopTimedSession()
    }

    func handleScenePhase(_ phase: ScenePhase) {
        switch phase {
        case .active:
            let external = store.applySettingsAppValues()
            store.touch()
            expireTimedSessionIfNeeded()
            store.lockIfIdle()
            DownloadCenter.shared.refreshSnapshots()
            applyNowPlayingPolicy()
            if external.cookies { applyCookiePolicy() }
            if external.blocker {
                Task { await refreshBlocker(reloadPages: true) }
            }
        case .background:
            persistOpenTabs()
            store.handleBackground()
        default:
            break
        }
    }

    func forgotPasscode() {
        store.resetEverything()
        tabs.removeAll()
        addTab(isPrivate: false)
    }

    func url(for input: String) -> URL? {
        let text = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return nil }
        if text.contains("://"), let url = URL(string: text), url.host != nil { return url }
        let hostLike = !text.contains(" ") && (text.contains(".") || text.lowercased().hasPrefix("localhost"))
        if hostLike, let url = URL(string: "https://\(text)") { return url }
        let query = text.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? text
        return URL(string: store.searchEngine.queryPrefix + query)
    }

    private func rebuildKeepingPages() {
        let pages = tabs.map { ($0.isPrivate, $0.url, $0.title, $0.id == activeID, $0.spaceID, $0.pinned) }
        tabs.removeAll()
        var selected: BrowserTab?
        for (isPrivate, url, title, wasActive, spaceID, pinned) in pages {
            let tab = makeTab(isPrivate: isPrivate)
            tab.title = title
            tab.url = url
            tab.spaceID = spaceID
            tab.pinned = pinned
            tabs.append(tab)
            if let url { tab.webView.load(URLRequest(url: url)) }
            if wasActive { selected = tab }
        }
        if tabs.isEmpty { addTab(isPrivate: false) }
        else { select(selected ?? tabs[0]) }
    }

    private func persistOpenTabs() {
        let normal = tabs.filter { !$0.isPrivate }
        guard !normal.isEmpty else { return }
        let urls = normal.compactMap { tab -> String? in
            guard let url = tab.url?.absoluteString, url.hasPrefix("http") else { return nil }
            if tab.pinned || tab.spaceID != "personal" {
                return "artemis1\t\(tab.spaceID)\t\(tab.pinned ? "1" : "0")\t\(url)"
            }
            return url
        }
        store.updateActive { $0.savedTabs = urls }
    }

    func restoreSavedTabs(_ saved: [String]) {
        for raw in saved {
            let parsed = Self.savedTab(raw)
            guard let target = URL(string: parsed.url), target.scheme == "http" || target.scheme == "https" else { continue }
            let tab = makeTab(isPrivate: false)
            tab.spaceID = spaces.contains { $0.id == parsed.space } ? parsed.space : activeSpaceID
            tab.pinned = parsed.pinned
            tab.url = target
            tab.title = target.host ?? "Loading"
            tabs.append(tab)
            tab.webView.load(URLRequest(url: target))
        }
    }

    static func savedTab(_ raw: String) -> (space: String, pinned: Bool, url: String) {
        guard raw.hasPrefix("artemis1\t") else { return ("personal", false, raw) }
        let parts = raw.split(separator: "\t", maxSplits: 3, omittingEmptySubsequences: false).map(String.init)
        guard parts.count == 4 else { return ("personal", false, raw) }
        return (parts[1], parts[2] == "1", parts[3])
    }

    func selectSpace(_ id: String) {
        guard spaces.contains(where: { $0.id == id }) else { return }
        activeSpaceID = id
        splitID = nil
        saveStudio()
        if let tab = tabs.first(where: { $0.spaceID == id }) { select(tab) }
        else { addTab(isPrivate: false) }
    }

    func addSpace(name: String) {
        guard spaces.count < 6 else { return }
        let used = Set(spaces.map(\.color))
        let palette = ["blue", "purple", "pink", "red", "orange", "yellow", "green", "graphite"]
        let color = palette.first { !used.contains($0) } ?? "blue"
        let id = "space-" + String(UUID().uuidString.prefix(8)).lowercased()
        spaces.append(StudioSpace(id: id, name: Self.cleanTitle(name, fallback: "Space"), color: color))
        selectSpace(id)
    }

    func renameSpace(_ id: String, name: String) {
        guard let index = spaces.firstIndex(where: { $0.id == id }) else { return }
        spaces[index].name = Self.cleanTitle(name, fallback: spaces[index].name)
        saveStudio()
    }

    func removeSpace(_ id: String) {
        guard spaces.count > 1, let index = spaces.firstIndex(where: { $0.id == id }) else { return }
        spaces.remove(at: index)
        let next = spaces.contains { $0.id == activeSpaceID } ? activeSpaceID : spaces[0].id
        for tab in tabs where tab.spaceID == id { tab.spaceID = next }
        selectSpace(next)
    }

    func togglePin(_ tab: BrowserTab?) {
        guard let tab else { return }
        tab.pinned = !tab.pinned
        persistOpenTabs()
    }

    func toggleSplit() {
        guard let active else { return }
        if splitID != nil { splitID = nil; return }
        if let partner = visibleTabs.first(where: { $0.id != active.id }) {
            splitID = partner.id
            return
        }
        let tab = makeTab(isPrivate: active.isPrivate)
        tabs.append(tab)
        splitID = tab.id
        persistOpenTabs()
    }

    func focusSplit(_ tab: BrowserTab) {
        focusPane(tab)
    }

    func loadStudio() {
        let slice = StudioDisk.slice(for: store.document.activeProfileID.uuidString)
        spaces = slice.spaces
        activeSpaceID = slice.activeID
    }

    func saveStudio() {
        StudioDisk.save(StudioSlice(spaces: spaces, activeID: activeSpaceID), profile: store.document.activeProfileID.uuidString)
    }

    static func cleanTitle(_ value: String, fallback: String, limit: Int = 32) -> String {
        let cleaned = value.unicodeScalars.filter { $0.value >= 32 }.map(String.init).joined().trimmingCharacters(in: .whitespacesAndNewlines)
        let clipped = String(cleaned.prefix(limit))
        return clipped.isEmpty ? fallback : clipped
    }
}

struct OmniboxSuggestion: Identifiable, Equatable {
    var kind: String
    var title: String
    var url: String
    var detail: String
    var id: String { kind + "\n" + title + "\n" + url }
}

enum GoogleSuggest {
    static func fetch(_ query: String) async -> [OmniboxSuggestion] {
        let text = String(query.prefix(200)).trimmingCharacters(in: .whitespacesAndNewlines)
        guard text.count >= 2,
              var parts = URLComponents(string: "https://suggestqueries.google.com/complete/search") else { return [] }
        parts.queryItems = [URLQueryItem(name: "client", value: "firefox"), URLQueryItem(name: "q", value: text)]
        guard let url = parts.url else { return [] }
        var request = URLRequest(url: url, timeoutInterval: 2.5)
        request.setValue("ArtemisBrowser/0.9.0", forHTTPHeaderField: "User-Agent")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        let session = URLSession(configuration: .ephemeral)
        do {
            let (data, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse, http.statusCode == 200,
                  let payload = try JSONSerialization.jsonObject(with: data) as? [Any],
                  payload.count > 1, let list = payload[1] as? [String] else { return [] }
            return list.prefix(6).map { item in
                let title = String(item.prefix(200))
                return OmniboxSuggestion(kind: "search", title: title, url: "", detail: "Google")
            }
        } catch {
            return []
        }
    }
}

struct StudioSpace: Codable, Identifiable, Equatable {
    var id: String
    var name: String
    var color: String
}

struct StudioSlice: Codable, Equatable {
    var spaces: [StudioSpace]
    var activeID: String

    static var fresh: StudioSlice {
        StudioSlice(
            spaces: [StudioSpace(id: "personal", name: "Personal", color: "blue")],
            activeID: "personal"
        )
    }
}

enum StudioDisk {
    private static var fileURL: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Artemis", isDirectory: true)
            .appendingPathComponent("studio.json")
    }

    static func slice(for profile: String) -> StudioSlice {
        guard let data = try? Data(contentsOf: fileURL),
              let file = try? JSONDecoder().decode(StudioFile.self, from: data),
              let slice = file.profiles[profile] else { return .fresh }
        return normalised(slice)
    }

    static func save(_ slice: StudioSlice, profile: String) {
        var file = (try? Data(contentsOf: fileURL)).flatMap { try? JSONDecoder().decode(StudioFile.self, from: $0) } ?? StudioFile()
        file.profiles[profile] = normalised(slice)
        let directory = fileURL.deletingLastPathComponent()
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        if let data = try? JSONEncoder().encode(file) {
            try? data.write(to: fileURL, options: .atomic)
        }
    }

    private static func normalised(_ slice: StudioSlice) -> StudioSlice {
        var spaces = slice.spaces.filter { !$0.id.isEmpty && !$0.name.isEmpty }
        if spaces.isEmpty { spaces = StudioSlice.fresh.spaces }
        if spaces.count > 6 { spaces = Array(spaces.prefix(6)) }
        let active = spaces.contains { $0.id == slice.activeID } ? slice.activeID : spaces[0].id
        return StudioSlice(spaces: spaces, activeID: active)
    }
}

private struct StudioFile: Codable {
    var profiles: [String: StudioSlice] = [:]
}

@MainActor
final class NowPlayingGuard {
    static let shared = NowPlayingGuard()
    static let script = """
    (() => {
      const apply = () => {
        if (!window.__artemisHideNowPlaying) return;
        document.querySelectorAll('video, audio').forEach((element) => { element.disableRemotePlayback = true; });
        if (navigator.mediaSession) {
          try { navigator.mediaSession.metadata = null; } catch (error) {}
          ['play', 'pause', 'seekbackward', 'seekforward', 'previoustrack', 'nexttrack', 'stop'].forEach((action) => {
            try { navigator.mediaSession.setActionHandler(action, null); } catch (error) {}
          });
        }
      };
      const root = document.documentElement || document;
      new MutationObserver(apply).observe(root, { childList: true, subtree: true });
      document.addEventListener('play', apply, true);
      apply();
    })();
    """
    private var timer: Timer?

    func setHidden(_ hidden: Bool) {
        if hidden {
            suppress()
            guard timer == nil else { return }
            timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
                Task { @MainActor in self?.suppress() }
            }
        } else {
            timer?.invalidate()
            timer = nil
            let commands = MPRemoteCommandCenter.shared()
            commands.playCommand.isEnabled = true
            commands.pauseCommand.isEnabled = true
            commands.togglePlayPauseCommand.isEnabled = true
            commands.changePlaybackPositionCommand.isEnabled = true
        }
    }

    private func suppress() {
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
        MPNowPlayingInfoCenter.default().playbackState = .stopped
        let commands = MPRemoteCommandCenter.shared()
        commands.playCommand.isEnabled = false
        commands.pauseCommand.isEnabled = false
        commands.togglePlayPauseCommand.isEnabled = false
        commands.stopCommand.isEnabled = false
        commands.nextTrackCommand.isEnabled = false
        commands.previousTrackCommand.isEnabled = false
        commands.changePlaybackPositionCommand.isEnabled = false
        commands.skipForwardCommand.isEnabled = false
        commands.skipBackwardCommand.isEnabled = false
        try? AVAudioSession.sharedInstance().setCategory(.ambient, mode: .default, options: [.mixWithOthers])
        UIApplication.shared.endReceivingRemoteControlEvents()
    }
}
