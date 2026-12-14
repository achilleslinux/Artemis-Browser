import SwiftUI

struct BrowserView: View {
    @Environment(BrowserModel.self) private var model
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    @State private var showSettings = false
    @State private var welcomePage = 0
    @State private var showLandscapeTabs = false

    private var chromeColor: Color {
        model.active?.isPrivate == true ? Color(hex: "#6d4aff") : model.store.frameColor
    }

    private var ink: Color { colorScheme == .dark ? .white : Color(white: 0.12) }
    private var settings: BrowserSettings { model.store.document.settings }
    private var addressAtBottom: Bool { settings.addressBar == "bottom" }
    private var landscape: Bool { verticalSizeClass == .compact }
    private var tabsVisible: Bool { !landscape || showLandscapeTabs }
    private var usesVerticalTabs: Bool {
        switch settings.tabLayout {
        case "vertical": return true
        case "horizontal": return false
        default: return verticalSizeClass == .compact
        }
    }

    var body: some View {
        ZStack {
            LinearGradient(colors: [chromeColor.opacity(0.72), Color.black.opacity(0.88)], startPoint: .top, endPoint: .bottom)
                .ignoresSafeArea()
            if tabsVisible && usesVerticalTabs {
                HStack(spacing: 0) {
                    tabStrip(axis: .vertical)
                    pageColumn
                }
            } else if tabsVisible {
                VStack(spacing: 0) {
                    tabStrip(axis: .horizontal)
                    pageColumn
                }
            } else {
                pageColumn
            }
            if model.store.document.lock.isLocked {
                LockScreen()
            } else if model.store.document.showWelcome {
                WelcomeTour(page: $welcomePage) { model.store.dismissWelcome() }
            }
            if let notice = model.downloadNotice, model.store.document.lock.isLocked == false {
                VStack {
                    Spacer()
                    Text(notice)
                        .font(.subheadline.weight(.semibold))
                        .padding(.horizontal, 16)
                        .padding(.vertical, 10)
                        .background(.ultraThinMaterial, in: Capsule())
                        .padding(.bottom, 72)
                }
                .allowsHitTesting(false)
            }
        }
        .foregroundStyle(ink)
        .tint(chromeColor)
        .transaction { transaction in
            if model.store.document.settings.reduceMotion { transaction.animation = nil }
        }
        .sheet(isPresented: $showSettings) {
            SettingsView().environment(model)
        }
        .confirmationDialog(
            "Save this video?",
            isPresented: Binding(
                get: { model.videoPrompt != nil },
                set: { if !$0 { model.videoPrompt = nil } }
            ),
            titleVisibility: .visible
        ) {
            Button("Save Video") { model.confirmVideoDownload() }
            Button("Cancel", role: .cancel) { model.videoPrompt = nil }
        } message: {
            Text("Saves \(model.videoPrompt?.name ?? "this video") in Downloads. It keeps going if you leave Artemis.")
        }
        .confirmationDialog(
            "Close this tab?",
            isPresented: Binding(
                get: { model.tabPendingClose != nil },
                set: { if !$0 { model.tabPendingClose = nil } }
            ),
            titleVisibility: .visible
        ) {
            Button("Close Tab", role: .destructive) {
                if let tab = model.tabPendingClose { model.close(tab) }
            }
            Button("Cancel", role: .cancel) { model.tabPendingClose = nil }
        } message: {
            Text("Several tabs are still open.")
        }
        .onChange(of: scenePhase) { _, phase in
            model.handleScenePhase(phase)
        }
        .onChange(of: verticalSizeClass) { _, size in
            if size == .compact { showLandscapeTabs = false }
        }
        .onChange(of: model.store.document.lock.isLocked) { _, locked in
            if locked { showSettings = false }
        }
        .onChange(of: model.store.document.showWelcome) { _, welcome in
            if welcome { showSettings = false }
        }
        .task {
            await model.refreshBlocker(reloadPages: true)
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(20))
                model.store.lockIfIdle()
                model.expireTimedSessionIfNeeded()
            }
        }
    }

    private func tabStrip(axis: Axis) -> some View {
        ScrollView(axis == .horizontal ? .horizontal : .vertical, showsIndicators: false) {
            let stack = axis == .horizontal ? AnyLayout(HStackLayout(spacing: 8)) : AnyLayout(VStackLayout(spacing: 8))
            stack {
                ForEach(model.tabs) { tab in
                    let selected = tab.id == model.activeID
                    HStack(spacing: 6) {
                        if tab.isPrivate {
                            Image(systemName: "eye.slash").font(.caption2)
                        }
                        Text(tab.title).lineLimit(1).font(.subheadline.weight(.semibold))
                        if axis == .horizontal { Spacer(minLength: 0) }
                        Button { model.requestClose(tab) } label: {
                            Image(systemName: "xmark").font(.caption2.weight(.bold))
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .frame(maxWidth: axis == .vertical ? .infinity : 180, alignment: .leading)
                    .foregroundStyle(selected ? Color.white : ink.opacity(0.72))
                    .background(selected ? chromeColor.opacity(0.9) : Color.white.opacity(model.store.document.settings.glassOpacity / 280), in: Capsule())
                    .onTapGesture {
                        model.select(tab)
                        if landscape { showLandscapeTabs = false }
                    }
                }
                Button { model.addTab(isPrivate: false) } label: {
                    Image(systemName: "plus").font(.headline).frame(width: 36, height: 36)
                        .background(Color.white.opacity(0.12), in: Circle())
                }
                .buttonStyle(.plain)
                .contextMenu {
                    Button("New private tab") { model.addTab(isPrivate: true) }
                }
            }
            .padding(8)
        }
        .frame(width: axis == .vertical ? (verticalSizeClass == .compact ? 196 : 128) : nil)
        .frame(height: axis == .horizontal ? 58 : nil)
    }

    private var pageColumn: some View {
        VStack(spacing: 0) {
            if !addressAtBottom {
                addressBar
                bookmarksBar
            }
            page
            if addressAtBottom { bookmarksBar }
            bottomBar
            if addressAtBottom { addressBar }
        }
    }

    private var addressBar: some View {
        @Bindable var model = model
        return HStack(spacing: 8) {
            Image(systemName: model.active?.isPrivate == true ? "eye.slash" : "magnifyingglass")
                .foregroundStyle(ink.opacity(0.7))
            TextField("Search \(model.store.searchEngine.title) or enter website", text: $model.addressDraft)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .keyboardType(.webSearch)
                .submitLabel(.go)
                .onSubmit { model.go(to: model.addressDraft) }
                .onTapGesture { model.isEditingAddress = true }
            if let remaining = model.timedRemaining, model.active?.isPrivate == true {
                Text(remaining).font(.caption.monospacedDigit()).foregroundStyle(ink.opacity(0.8))
            }
            if model.active?.isLoading == true {
                ProgressView().controlSize(.small).tint(ink)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, verticalSizeClass == .compact ? 6 : 10)
        .background { Capsule().fill(.ultraThinMaterial).opacity(model.store.document.settings.glassOpacity / 100) }
        .padding(.horizontal, 12)
        .padding(.top, addressAtBottom ? 6 : 0)
        .padding(.bottom, addressAtBottom ? 4 : 8)
    }

    @ViewBuilder
    private var bookmarksBar: some View {
        if model.store.document.settings.showBookmarksBar && !model.store.active.bookmarks.isEmpty && model.store.document.lock.isLocked == false {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(model.store.active.bookmarks) { bookmark in
                        Button {
                            model.open(bookmark.url, newTab: model.store.document.settings.openBookmarksInNewTab)
                        } label: {
                            Text(bookmark.title).lineLimit(1).font(.caption.weight(.semibold))
                                .padding(.horizontal, 10)
                                .padding(.vertical, 6)
                                .background(Color.white.opacity(0.14), in: Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.bottom, 8)
            }
        }
    }

    private var page: some View {
        ZStack {
            ForEach(model.tabs) { tab in
                TabWebView(
                    tab: tab,
                    onOpen: { model.openNewWindow($0) },
                    onNavigate: { model.noteNavigation() },
                    onVisit: { url, title in
                        model.recordVisit(url: url, title: title, isPrivate: tab.isPrivate)
                        model.stripThirdPartyCookies(in: tab.webView)
                    },
                    onDownload: { title, path in model.store.recordDownload(title: title, path: path) },
                    onVideoHold: { model.presentVideoDownload($0, tabID: tab.id) },
                    onSaveVideo: { model.saveVideo($0, from: tab) },
                    onStartDownload: { url, name in model.startFileDownload(url: url, name: name) },
                    onNotice: { model.showDownloadNotice($0) }
                )
                .opacity(tab.id == model.activeID && tab.url != nil ? 1 : 0)
                .allowsHitTesting(tab.id == model.activeID && tab.url != nil)
            }
            if model.active?.url == nil {
                NewTabPage()
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
        .padding(.horizontal, 8)
    }

    private var bottomBar: some View {
        HStack(spacing: 14) {
            barButton("chevron.left", enabled: model.active?.canGoBack == true) { model.active?.webView.goBack() }
            barButton("chevron.right", enabled: model.active?.canGoForward == true) { model.active?.webView.goForward() }
            barButton(model.active?.isLoading == true ? "xmark" : "arrow.clockwise", enabled: true) {
                if model.active?.isLoading == true { model.active?.webView.stopLoading() }
                else if model.active?.url == nil { model.go(to: model.addressDraft) }
                else { model.active?.webView.reload() }
            }
            if model.store.document.settings.showHomeButton {
                barButton("house", enabled: true) { model.goHome() }
            }
            Spacer(minLength: 0)
            if landscape {
                barButton(showLandscapeTabs ? "rectangle.stack.fill" : "rectangle.stack", enabled: true) {
                    showLandscapeTabs.toggle()
                }
            }
            if model.active?.url != nil {
                barButton(model.isCurrentBookmarked ? "star.fill" : "star", enabled: true) { model.toggleBookmark() }
            }
            if let url = model.active?.url {
                ShareLink(item: url) {
                    Image(systemName: "square.and.arrow.up").font(.title3).frame(width: 36, height: 36)
                }
            }
            barButton("gearshape", enabled: true) { showSettings = true }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
    }

    private func barButton(_ system: String, enabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: system).font(.title3).frame(width: 36, height: 36)
        }
        .disabled(!enabled)
        .opacity(enabled ? 1 : 0.35)
    }
}

private struct NewTabPage: View {
    @Environment(BrowserModel.self) private var model
    @State private var draft = ""

    var body: some View {
        let profile = model.store.active
        let settings = model.store.document.settings
        let dark = model.active?.isPrivate == true || profile.newTabIsDark
        let text = dark ? Color.white : Color.black
        ZStack {
            if model.active?.isPrivate == true {
                LinearGradient(colors: [Color(hex: "#2a1d66"), Color(hex: "#120c2e")], startPoint: .top, endPoint: .bottom)
            } else if let path = profile.backgroundImagePath, let image = UIImage(contentsOfFile: path) {
                Image(uiImage: image).resizable().scaledToFill()
            } else if let gallery = GalleryTheme.find(profile.galleryID) {
                LinearGradient(colors: gallery.colors, startPoint: .topLeading, endPoint: .bottomTrailing)
            } else {
                LinearGradient(colors: [model.store.frameColor.opacity(0.85), .black], startPoint: .top, endPoint: .bottom)
            }
            GeometryReader { geo in
                let compact = geo.size.height < 460
                ScrollView {
                    VStack(spacing: compact ? 12 : 18) {
                        if settings.showClock && model.active?.isPrivate != true {
                            TimelineView(.periodic(from: .now, by: 30)) { context in
                                Text(context.date, format: clockFormat)
                                    .font(.system(size: compact ? 36 : 48, weight: .medium, design: .rounded))
                                    .foregroundStyle(text)
                            }
                        }
                        Text("A")
                            .font(.system(size: compact ? 48 : 72, weight: .bold, design: .rounded))
                            .foregroundStyle(LinearGradient(colors: [.white.opacity(0.95), model.store.frameColor], startPoint: .topLeading, endPoint: .bottomTrailing))
                            .shadow(color: model.store.document.settings.reduceMotion ? .clear : model.store.frameColor.opacity(0.8), radius: 16)
                        Text(model.active?.isPrivate == true ? "Private tab" : "Artemis")
                            .font(.title2.weight(.semibold))
                            .foregroundStyle(text)
                        TextField("Search \(model.store.searchEngine.title) or enter website", text: $draft)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .submitLabel(.go)
                            .padding(12)
                            .background(.ultraThinMaterial, in: Capsule())
                            .onSubmit {
                                model.go(to: draft)
                                draft = ""
                            }
                        if model.active?.isPrivate == true {
                            Text("Pages in this tab stay out of the shared cookie store.")
                                .font(.subheadline)
                                .foregroundStyle(text.opacity(0.75))
                                .multilineTextAlignment(.center)
                        } else if settings.showSpeedDials {
                            let pinned = profile.bookmarks.filter(\.pinned)
                            let dials = Array((pinned.isEmpty ? profile.bookmarks : pinned).prefix(6))
                            VStack(alignment: .leading, spacing: 8) {
                                Text("Speed dials")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(text.opacity(0.7))
                                if dials.isEmpty {
                                    Text("Bookmark a page with the star and it shows up here.")
                                        .font(.footnote)
                                        .foregroundStyle(text.opacity(0.7))
                                } else {
                                    LazyVGrid(columns: [GridItem(.adaptive(minimum: compact ? 120 : 88), spacing: 10)], spacing: 10) {
                                        ForEach(dials) { bookmark in
                                            Button { model.open(bookmark.url, newTab: false) } label: {
                                                Text(bookmark.title).font(.caption.weight(.semibold)).lineLimit(2)
                                                    .frame(maxWidth: .infinity, minHeight: 44)
                                                    .padding(6)
                                                    .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                                            }
                                            .buttonStyle(.plain)
                                        }
                                    }
                                }
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        Spacer(minLength: compact ? 12 : 28)
                        if model.active?.isPrivate != true && settings.showRecentSites {
                            let recent = recentSites
                            if !recent.isEmpty {
                                VStack(alignment: .leading, spacing: 8) {
                                    Text("Recently visited").font(.caption.weight(.semibold)).foregroundStyle(text.opacity(0.7))
                                    ForEach(recent, id: \.url) { entry in
                                        Button { model.open(entry.url, newTab: false) } label: {
                                            HStack {
                                                Text(entry.title).lineLimit(1)
                                                Spacer()
                                            }
                                            .font(.subheadline)
                                            .padding(.horizontal, 12)
                                            .padding(.vertical, 8)
                                            .background(.ultraThinMaterial, in: Capsule())
                                        }
                                        .buttonStyle(.plain)
                                    }
                                }
                                .frame(maxWidth: .infinity, alignment: .leading)
                            }
                        }
                        Text("Avinash Kumar aka Achilles' HEEL")
                            .font(.footnote)
                            .foregroundStyle(text.opacity(0.55))
                            .padding(.top, 8)
                    }
                    .padding(compact ? 16 : 24)
                    .frame(maxWidth: .infinity, minHeight: geo.size.height, alignment: .top)
                }
            }
        }
        .foregroundStyle(text)
    }

    private var clockFormat: Date.FormatStyle {
        model.store.document.settings.clock24Hour
            ? Date.FormatStyle(date: .omitted, time: .shortened).hour(.twoDigits(amPM: .omitted)).minute(.twoDigits)
            : Date.FormatStyle(date: .omitted, time: .shortened)
    }

    private var recentSites: [HistoryEntry] {
        var seen = Set<String>()
        var items: [HistoryEntry] = []
        for entry in model.store.active.history {
            let host = URL(string: entry.url)?.host ?? entry.url
            if seen.insert(host).inserted { items.append(entry) }
            if items.count == 8 { break }
        }
        return items
    }
}

private struct LockScreen: View {
    @Environment(BrowserModel.self) private var model
    @State private var passcode = ""
    @State private var feedback = ""
    @State private var confirmErase = false

    var body: some View {
        VStack(spacing: 16) {
            Text("A")
                .font(.system(size: 64, weight: .bold, design: .rounded))
                .frame(width: 96, height: 96)
                .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
            Text("Artemis is locked").font(.title2.bold())
            Text(feedback.isEmpty ? "Enter your passcode to continue." : feedback)
                .font(.subheadline)
                .multilineTextAlignment(.center)
                .foregroundStyle(.white.opacity(0.75))
            SecureField("Passcode", text: $passcode)
                .textContentType(.password)
                .padding(12)
                .background(.ultraThinMaterial, in: Capsule())
                .onSubmit(unlock)
            Button("Unlock", action: unlock)
                .buttonStyle(.borderedProminent)
            Button("Forgot passcode") { confirmErase = true }
                .font(.footnote)
                .foregroundStyle(.white.opacity(0.7))
        }
        .padding(28)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color.black.opacity(0.55).ignoresSafeArea())
        .foregroundStyle(.white)
        .confirmationDialog("Erase Artemis on this iPhone?", isPresented: $confirmErase, titleVisibility: .visible) {
            Button("Erase everything", role: .destructive) { model.forgotPasscode() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("This deletes every profile, including history, bookmarks, cookies and the passcode.")
        }
    }

    private func unlock() {
        feedback = model.store.unlock(passcode) ?? ""
        if feedback.isEmpty { passcode = "" }
    }
}

private struct WelcomeTour: View {
    @Binding var page: Int
    var finish: () -> Void

    private let pages: [(String, String)] = [
        ("Search", "Type a website or a few words. Artemis uses the search engine you pick in Settings."),
        ("Private", "A private tab keeps its cookies to itself. A timed session closes those tabs and drops their data when time runs out."),
        ("Make it yours", "Themes, profiles, bookmarks and the browser lock live in Settings, behind the gear.")
    ]

    var body: some View {
        VStack(spacing: 18) {
            Text("A").font(.system(size: 64, weight: .bold, design: .rounded))
            Text(pages[page].0).font(.title.bold())
            Text(pages[page].1)
                .multilineTextAlignment(.center)
                .foregroundStyle(.white.opacity(0.78))
            HStack {
                ForEach(pages.indices, id: \.self) { index in
                    Circle().fill(index == page ? Color.white : Color.white.opacity(0.35)).frame(width: 7, height: 7)
                }
            }
            Button(page == pages.count - 1 ? "Start browsing" : "Next") {
                if page == pages.count - 1 { finish() } else { page += 1 }
            }
            .buttonStyle(.borderedProminent)
            Button("Skip") { finish() }
                .font(.footnote)
                .foregroundStyle(.white.opacity(0.75))
        }
        .padding(28)
        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color.black.opacity(0.35).ignoresSafeArea())
        .foregroundStyle(.white)
    }
}
