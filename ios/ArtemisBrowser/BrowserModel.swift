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
        let world = WKContentWorld.world(name: "artemis")
        configuration.userContentController.add(videoBridge, contentWorld: world, name: "artemisVideo")
        configuration.userContentController.addUserScript(WKUserScript(source: VideoGesture.script, injectionTime: .atDocumentStart, forMainFrameOnly: false, in: world))
        webView = WKWebView(frame: .zero, configuration: configuration)
        webView.allowsBackForwardNavigationGestures = true
        webView.scrollView.contentInsetAdjustmentBehavior = .never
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
    private var downloadNoticeTick = 0

    var active: BrowserTab? { tabs.first { $0.id == activeID } }

    var isCurrentBookmarked: Bool {
        guard let url = active?.url?.absoluteString else { return false }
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
        if store.document.settings.startupMode == "restore" {
            for url in store.active.savedTabs {
                let tab = makeTab(isPrivate: false)
                tabs.append(tab)
                if let target = URL(string: url) {
                    tab.url = target
                    tab.title = target.host ?? "Loading"
                    tab.webView.load(URLRequest(url: target))
                }
            }
        }
        if tabs.isEmpty { addTab(isPrivate: false) }
        else if let first = tabs.first { select(first) }
        DownloadCenter.shared.onNotice = { [weak self] text in
            self?.showDownloadNotice(text)
        }
        applyNowPlayingPolicy()
    }

    func makeTab(isPrivate: Bool) -> BrowserTab {
        let tab = BrowserTab(isPrivate: isPrivate, dataStore: store.dataStore(isPrivate: isPrivate))
        BlockerEngine.shared.install(on: tab.webView)
        return tab
    }

    func refreshBlocker(reloadPages: Bool) async {
        await BlockerEngine.shared.rebuild(store.blocker)
        for tab in tabs {
            BlockerEngine.shared.install(on: tab.webView)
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
        activeID = tab.id
        if !isEditingAddress { addressDraft = tab.url?.absoluteString ?? "" }
        applyNowPlayingPolicy()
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
        tabs.remove(at: index)
        tabPendingClose = nil
        if tabs.isEmpty {
            addTab(isPrivate: false)
            return
        }
        if activeID == tab.id { select(tabs[min(index, tabs.count - 1)]) }
        persistOpenTabs()
    }

    func go(to input: String) {
        guard let tab = active, let url = url(for: input) else { return }
        store.touch()
        tab.url = url
        tab.title = url.host ?? "Loading"
        addressDraft = url.absoluteString
        isEditingAddress = false
        tab.webView.load(URLRequest(url: url))
        persistOpenTabs()
    }

    func goHome() {
        guard let tab = active else { return }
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
        if newTab { addTab(isPrivate: active?.isPrivate ?? false) }
        go(to: urlString)
    }

    func toggleBookmark() {
        guard let url = active?.url else { return }
        if let existing = store.active.bookmarks.first(where: { $0.url == url.absoluteString }) {
            store.removeBookmark(existing.id)
        } else {
            store.addBookmark(title: active?.title ?? url.host ?? url.absoluteString, url: url.absoluteString)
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
        guard let tab = active, !isEditingAddress else { return }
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
        if store.document.settings.startupMode == "restore" {
            for url in store.active.savedTabs {
                let tab = makeTab(isPrivate: false)
                tabs.append(tab)
                if let target = URL(string: url) {
                    tab.url = target
                    tab.webView.load(URLRequest(url: target))
                }
            }
        }
        if tabs.isEmpty { addTab(isPrivate: false) }
        else if let first = tabs.first { select(first) }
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
        let pages = tabs.map { ($0.isPrivate, $0.url, $0.title, $0.id == activeID) }
        tabs.removeAll()
        var selected: BrowserTab?
        for (isPrivate, url, title, wasActive) in pages {
            let tab = makeTab(isPrivate: isPrivate)
            tab.title = title
            tab.url = url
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
        let urls = normal.compactMap { $0.url?.absoluteString }
        store.updateActive { $0.savedTabs = urls }
    }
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
