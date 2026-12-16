import PhotosUI
import SwiftUI
import UIKit
import UniformTypeIdentifiers
import WebKit

private struct AppIconOption: Identifiable {
    var id: String
    var title: String
    var alternateName: String?
    var preview: String
}

private let appIconOptions: [AppIconOption] = [
    AppIconOption(id: "Violet", title: "Violet", alternateName: nil, preview: "IconViolet"),
    AppIconOption(id: "Ocean", title: "Ocean", alternateName: "Ocean", preview: "IconOcean"),
    AppIconOption(id: "Bloom", title: "Bloom", alternateName: "Bloom", preview: "IconBloom"),
    AppIconOption(id: "Grove", title: "Grove", alternateName: "Grove", preview: "IconGrove"),
    AppIconOption(id: "Ember", title: "Ember", alternateName: "Ember", preview: "IconEmber")
]

struct SettingsView: View {
    @Environment(BrowserModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var iconMessage = ""
    @State private var selectedIcon = UIApplication.shared.alternateIconName

    var body: some View {
        NavigationStack {
            List {
                Section("Library") {
                    NavigationLink("History") { HistorySettings() }
                    NavigationLink("Activity") { ActivityDashboard() }
                    NavigationLink("Downloads") { DownloadsSettings() }
                    NavigationLink("Bookmarks") { BookmarksLibrary() }
                }
                Section {
                    Button("Set as Default Browser", action: openDefaultBrowserSettings)
                }
                Section("App icon") {
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 5), spacing: 12) {
                        ForEach(appIconOptions) { option in
                            Button { selectIcon(option) } label: {
                                VStack(spacing: 6) {
                                    Image(option.preview)
                                        .resizable()
                                        .scaledToFill()
                                        .frame(width: 52, height: 52)
                                        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                                        .overlay {
                                            if isSelected(option) {
                                                RoundedRectangle(cornerRadius: 12, style: .continuous)
                                                    .strokeBorder(Color.primary, lineWidth: 2)
                                            }
                                        }
                                    Text(option.title).font(.caption2)
                                }
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.vertical, 4)
                    if !iconMessage.isEmpty {
                        Text(iconMessage).font(.footnote).foregroundStyle(.secondary)
                    }
                }
                Section {
                    NavigationLink("Appearance") { AppearanceSettings() }
                    NavigationLink("Themes") { ThemesSettings() }
                    NavigationLink("Home and startup") { StartupSettings() }
                    NavigationLink("Profiles and private") { ProfilesSettings() }
                    NavigationLink("Browser lock") { LockSettings() }
                    NavigationLink("Search engine") { SearchSettings() }
                    NavigationLink("Bookmark settings") { BookmarkSettings() }
                    NavigationLink("Ad blocker") { AdBlockerSettings() }
                    NavigationLink("Privacy and security") { PrivacySettings() }
                    NavigationLink("About Artemis") { AboutSettings() }
                }
            }
            .navigationTitle("Settings")
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
        .tint(model.store.frameColor)
    }

    private func isSelected(_ option: AppIconOption) -> Bool {
        selectedIcon == option.alternateName
    }

    private func selectIcon(_ option: AppIconOption) {
        iconMessage = ""
        UIApplication.shared.setAlternateIconName(option.alternateName) { error in
            Task { @MainActor in
                if let error {
                    iconMessage = error.localizedDescription
                } else {
                    selectedIcon = option.alternateName
                }
            }
        }
    }

    private func openDefaultBrowserSettings() {
        let raw = if #available(iOS 18.3, *) {
            UIApplication.openDefaultApplicationsSettingsURLString
        } else {
            UIApplication.openSettingsURLString
        }
        guard let url = URL(string: raw) else { return }
        UIApplication.shared.open(url)
    }
}

private struct AppearanceSettings: View {
    @Environment(BrowserModel.self) private var model

    var body: some View {
        Form {
            Section {
                Picker("Color scheme", selection: model.store.setting(\.colorScheme)) {
                    Text("Light").tag("light")
                    Text("Dark").tag("dark")
                    Text("System").tag("system")
                }
                .pickerStyle(.segmented)
            } header: {
                Text("Color scheme")
            } footer: {
                Text("System follows the iPhone appearance.")
            }
            Section {
                Toggle("Force dark mode", isOn: model.store.setting(\.forceDarkPages))
                    .onChange(of: model.store.document.settings.forceDarkPages) { _, _ in
                        model.applyForceDark(reload: true)
                    }
            } footer: {
                Text("Pages use their dark theme. Pages that only have a light theme are darkened.")
            }
            Section {
                Picker("Tab layout", selection: model.store.setting(\.tabLayout)) {
                    Text("Automatic").tag("automatic")
                    Text("Horizontal").tag("horizontal")
                    Text("Vertical").tag("vertical")
                }
            } header: {
                Text("Tab layout")
            } footer: {
                Text("Automatic uses a top strip in portrait and a side strip in landscape, so the page keeps its width.")
            }
            Section {
                Picker("Page loading", selection: model.store.setting(\.loadStyle)) {
                    Text("Buffering").tag("buffer")
                    Text("Tab").tag("tab")
                    Text("Pill").tag("pill")
                    Text("Full bar").tag("address")
                }
            } header: {
                Text("Page loading")
            } footer: {
                Text("Buffering draws a bar across the top of the page. Tab draws that bar inside the tab that is loading. Pill and Full bar use the address field.")
            }
            Section {
                Picker("Address bar", selection: model.store.setting(\.addressBar)) {
                    Text("Top").tag("top")
                    Text("Bottom").tag("bottom")
                }
                .pickerStyle(.segmented)
            } footer: {
                Text("Bottom places the address field along the lower edge, above the Home indicator.")
            }
            Section {
                HStack {
                    Text("Glass opacity")
                    Spacer()
                    Text("\(Int(model.store.document.settings.glassOpacity))%")
                        .foregroundStyle(.secondary)
                }
                Slider(value: model.store.setting(\.glassOpacity), in: 10...100, step: 1)
            } footer: {
                Text("Lower values make the toolbar more translucent.")
            }
            Toggle("Show Home button", isOn: model.store.setting(\.showHomeButton))
            Toggle("Reduce motion", isOn: model.store.setting(\.reduceMotion))
        }
        .navigationTitle("Appearance")
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct ThemesSettings: View {
    @Environment(BrowserModel.self) private var model
    @State private var photo: PhotosPickerItem?

    var body: some View {
        let profile = model.store.active
        Form {
            Section {
                HStack(spacing: 14) {
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .fill(LinearGradient(colors: [model.store.frameColor, .black.opacity(0.55)], startPoint: .topLeading, endPoint: .bottomTrailing))
                        .frame(width: 64, height: 48)
                    VStack(alignment: .leading) {
                        Text(profile.themeTitle).font(.headline)
                        Text("Frame and New Tab background for \(profile.name).")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                }
                Button("Reset to Default", role: .none) { model.store.resetTheme() }
            }
            Section("Frame color") {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 44))], spacing: 12) {
                    ForEach(FrameColor.allCases) { color in
                        Button {
                            model.store.setThemeColor(color.rawValue)
                        } label: {
                            Circle()
                                .fill(Color(hex: color.hex))
                                .frame(width: 36, height: 36)
                                .overlay {
                                    if profile.themeColor == color.rawValue {
                                        Image(systemName: "checkmark").font(.caption.bold()).foregroundStyle(.white)
                                    }
                                }
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(color.title)
                    }
                }
                ColorPicker("Custom color", selection: customColor, supportsOpacity: false)
            }
            Section("Artemis collection") {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 96), spacing: 10)], spacing: 10) {
                    ForEach(GalleryTheme.all) { theme in
                        Button {
                            model.store.setGallery(theme.id)
                        } label: {
                            VStack(alignment: .leading, spacing: 6) {
                                RoundedRectangle(cornerRadius: 10, style: .continuous)
                                    .fill(LinearGradient(colors: theme.colors, startPoint: .topLeading, endPoint: .bottomTrailing))
                                    .frame(height: 58)
                                    .overlay(alignment: .topTrailing) {
                                        if profile.galleryID == theme.id {
                                            Image(systemName: "checkmark.circle.fill").padding(6)
                                        }
                                    }
                                Text(theme.name).font(.caption).foregroundStyle(.primary)
                            }
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            Section {
                PhotosPicker(selection: $photo, matching: .images) {
                    Label("Choose a photo", systemImage: "photo")
                }
                if profile.backgroundImagePath != nil {
                    Button("Remove photo") { model.store.setGallery(nil) }
                }
            } header: {
                Text("Your photos")
            } footer: {
                Text("Each profile keeps its own theme. Chrome Web Store themes stay on the Mac app.")
            }
        }
        .navigationTitle("Themes")
        .navigationBarTitleDisplayMode(.inline)
        .onChange(of: photo) { _, item in
            guard let item else { return }
            Task {
                if let data = try? await item.loadTransferable(type: Data.self) {
                    model.store.setBackgroundImage(data)
                }
            }
        }
    }

    private var customColor: Binding<Color> {
        Binding(
            get: { model.store.frameColor },
            set: { color in
                if let hex = color.hexString { model.store.setThemeColor(hex) }
            }
        )
    }
}

private struct StartupSettings: View {
    @Environment(BrowserModel.self) private var model

    var body: some View {
        Form {
            Picker("On startup", selection: model.store.setting(\.startupMode)) {
                Text("Home page").tag("home")
                Text("Continue where you left off").tag("restore")
            }
            Toggle("Warn before quitting", isOn: model.store.setting(\.warnBeforeQuit))
            Section("Home page") {
                Toggle("Show clock", isOn: model.store.setting(\.showClock))
                Toggle("Use 24-hour time", isOn: model.store.setting(\.clock24Hour))
                Toggle("Show speed dials", isOn: model.store.setting(\.showSpeedDials))
                Toggle("Show recently visited", isOn: model.store.setting(\.showRecentSites))
            }
        }
        .navigationTitle("Home and startup")
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct ProfilesSettings: View {
    @Environment(BrowserModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var color = "blue"
    @State private var minutes = 30

    var body: some View {
        Form {
            Section {
                ForEach(model.store.document.profiles) { profile in
                    HStack {
                        Circle().fill(Color(hex: FrameColor(rawValue: profile.color)?.hex ?? FrameColor.blue.hex)).frame(width: 14, height: 14)
                        VStack(alignment: .leading) {
                            Text(profile.name)
                            Text(profile.themeTitle).font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        if profile.id == model.store.document.activeProfileID {
                            Image(systemName: "checkmark")
                        }
                    }
                    .contentShape(Rectangle())
                    .onTapGesture { model.switchProfile(profile.id) }
                    .swipeActions {
                        if model.store.document.profiles.count > 1 {
                            Button("Delete", role: .destructive) { model.deleteProfile(profile.id) }
                        }
                    }
                }
            } footer: {
                Text("Each profile has its own history, bookmarks, cookies and theme.")
            }
            Section("Add a profile") {
                TextField("Profile name", text: $name)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack {
                        ForEach(FrameColor.allCases) { item in
                            Button {
                                color = item.rawValue
                            } label: {
                                Circle()
                                    .fill(Color(hex: item.hex))
                                    .frame(width: 28, height: 28)
                                    .overlay { if color == item.rawValue { Image(systemName: "checkmark").font(.caption2.bold()).foregroundStyle(.white) } }
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                Button("Add Profile") {
                    model.addProfile(name: name, color: color)
                    name = ""
                }
                .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
            }
            Section {
                Button("New private tab") {
                    model.addTab(isPrivate: true)
                    dismiss()
                }
                Picker("Session length", selection: $minutes) {
                    Text("10 minutes").tag(10)
                    Text("30 minutes").tag(30)
                    Text("1 hour").tag(60)
                    Text("2 hours").tag(120)
                }
                if model.store.document.timedSessionEnds != nil {
                    Button("Stop timed session", role: .destructive) { model.stopTimedSession() }
                } else {
                    Button("Start timed private session") {
                        model.startTimedSession(minutes: minutes)
                        dismiss()
                    }
                }
            } header: {
                Text("Private browsing")
            } footer: {
                Text("A timed session closes its private tabs and drops their cookies when the time runs out or you stop it.")
            }
        }
        .navigationTitle("Profiles")
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct LockSettings: View {
    @Environment(BrowserModel.self) private var model
    @State private var current = ""
    @State private var newCode = ""
    @State private var confirm = ""
    @State private var feedback = ""

    var body: some View {
        let lock = model.store.document.lock
        Form {
            Section {
                LabeledContent("Status", value: lock.enabled ? "On" : "Off")
                if lock.enabled {
                    Button("Lock Now") { model.store.lockNow() }
                }
            }
            Section {
                if lock.enabled {
                    SecureField("Current passcode", text: $current)
                }
                SecureField("New passcode", text: $newCode)
                SecureField("Confirm new passcode", text: $confirm)
                Button(lock.enabled ? "Change Passcode" : "Turn On Lock") {
                    feedback = model.store.setPasscode(current: current, new: newCode, confirm: confirm) ?? "Passcode saved."
                    if feedback == "Passcode saved." { current = ""; newCode = ""; confirm = "" }
                }
                if lock.enabled {
                    Button("Turn Off Lock", role: .destructive) {
                        feedback = model.store.removePasscode(current) ?? "Browser lock is off."
                        if feedback == "Browser lock is off." { current = ""; newCode = ""; confirm = "" }
                    }
                }
                if !feedback.isEmpty {
                    Text(feedback).font(.footnote).foregroundStyle(.secondary)
                }
            } header: {
                Text(lock.enabled ? "Change passcode" : "Set a passcode")
            } footer: {
                Text("Use 4 to 32 characters. Forgetting the passcode erases every profile on this iPhone.")
            }
            Section {
                Picker("Lock automatically", selection: model.store.binding(\.autoLockMinutes, on: \.lock)) {
                    Text("Never").tag(0)
                    Text("After 1 minute").tag(1)
                    Text("After 5 minutes").tag(5)
                    Text("After 15 minutes").tag(15)
                    Text("After 30 minutes").tag(30)
                    Text("After 1 hour").tag(60)
                }
                Toggle("Lock when Artemis opens", isOn: model.store.binding(\.lockOnLaunch, on: \.lock))
                Toggle("Lock when the iPhone sleeps", isOn: model.store.binding(\.lockOnBackground, on: \.lock))
            }
            .disabled(!lock.enabled)
        }
        .navigationTitle("Browser lock")
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct SearchSettings: View {
    @Environment(BrowserModel.self) private var model

    var body: some View {
        Form {
            Picker("Search with", selection: model.store.setting(\.searchEngine)) {
                ForEach(SearchEngine.allCases) { engine in
                    Text(engine.title).tag(engine.rawValue)
                }
            }
        }
        .navigationTitle("Search")
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct BookmarkSettings: View {
    @Environment(BrowserModel.self) private var model
    @State private var importing = false
    @State private var exporting = false
    @State private var feedback = ""
    @State private var confirmDelete = false

    var body: some View {
        Form {
            Toggle("Show bookmarks bar", isOn: model.store.setting(\.showBookmarksBar))
            Toggle("Open bookmarks in a new tab", isOn: model.store.setting(\.openBookmarksInNewTab))
            Section("Import and export") {
                Button("Import…") { importing = true }
                Button("Export…") { exporting = true }
                if !feedback.isEmpty { Text(feedback).font(.footnote).foregroundStyle(.secondary) }
            }
            Section {
                LabeledContent("Saved", value: bookmarkCount)
                Button("Delete all…", role: .destructive) { confirmDelete = true }
                    .disabled(model.store.active.bookmarks.isEmpty)
            }
        }
        .navigationTitle("Bookmarks")
        .navigationBarTitleDisplayMode(.inline)
        .fileImporter(isPresented: $importing, allowedContentTypes: [.html, .plainText]) { result in
            if case let .success(url) = result {
                let accessed = url.startAccessingSecurityScopedResource()
                defer { if accessed { url.stopAccessingSecurityScopedResource() } }
                let html = (try? String(contentsOf: url)) ?? ""
                let count = model.store.importBookmarks(html: html)
                feedback = count == 1 ? "Imported 1 bookmark." : "Imported \(count) bookmarks."
            }
        }
        .fileExporter(isPresented: $exporting, document: BookmarkHTML(text: model.store.bookmarkExport()), contentType: .html, defaultFilename: "Artemis Bookmarks") { result in
            if case .success = result { feedback = "Bookmarks exported." }
        }
        .confirmationDialog("Delete all bookmarks?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Delete all", role: .destructive) { model.store.deleteAllBookmarks() }
            Button("Cancel", role: .cancel) {}
        }
    }

    private var bookmarkCount: String {
        let count = model.store.active.bookmarks.count
        return count == 1 ? "1 bookmark" : "\(count) bookmarks"
    }
}

private struct BookmarksLibrary: View {
    @Environment(BrowserModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""

    var body: some View {
        let bookmarks = filtered
        List {
            if bookmarks.isEmpty {
                Text(model.store.active.bookmarks.isEmpty ? "No bookmarks yet." : "No matches.")
                    .foregroundStyle(.secondary)
            }
            ForEach(bookmarks) { bookmark in
                Button {
                    model.open(bookmark.url, newTab: model.store.document.settings.openBookmarksInNewTab)
                    dismiss()
                } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(bookmark.title).foregroundStyle(.primary)
                        Text(bookmark.url).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                    }
                }
                .swipeActions {
                    Button(bookmark.pinned ? "Unpin" : "Pin") { model.store.togglePin(bookmark.id) }
                        .tint(.orange)
                    Button("Delete", role: .destructive) { model.store.removeBookmark(bookmark.id) }
                }
            }
        }
        .searchable(text: $query, prompt: "Search bookmarks")
        .navigationTitle("Bookmarks")
        .navigationBarTitleDisplayMode(.inline)
    }

    private var filtered: [Bookmark] {
        let items = model.store.active.bookmarks
        let text = query.trimmingCharacters(in: .whitespaces).lowercased()
        guard !text.isEmpty else { return items }
        return items.filter { $0.title.lowercased().contains(text) || $0.url.lowercased().contains(text) }
    }
}

private struct ActivityDashboard: View {
    @Environment(BrowserModel.self) private var model
    @State private var range = ActivityRange.day
    @State private var selected = ""

    var body: some View {
        let enabled = model.store.document.settings.activityDashboard
        let report = model.store.activityReport(range)
        List {
            Section {
                Toggle("Activity dashboard", isOn: model.store.setting(\.activityDashboard))
            } footer: {
                Text("Shows which websites you open most. Turning this off hides the chart. History itself stays.")
            }
            if enabled {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(ActivityRange.allCases) { item in
                            Button(item.title) { range = item }
                                .buttonStyle(.bordered)
                                .tint(range == item ? Color.primary : Color.secondary)
                        }
                    }
                }
                .listRowSeparator(.hidden)
                if report.total == 0 {
                    Text("No visits in this period.")
                        .foregroundStyle(.secondary)
                } else {
                    Section {
                        Text("\(report.total) \(report.total == 1 ? "visit" : "visits"). Tap a bar to see its count.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                        ForEach(report.sites) { site in
                            Button {
                                selected = selected == site.site ? "" : site.site
                            } label: {
                                VStack(alignment: .leading, spacing: 6) {
                                    Text(site.site).font(.subheadline).foregroundStyle(.primary).lineLimit(1)
                                    GeometryReader { geo in
                                        Capsule()
                                            .fill(Color.primary.opacity(0.16))
                                            .overlay(alignment: .leading) {
                                                Capsule()
                                                    .fill(Color.primary.opacity(0.85))
                                                    .frame(width: max(8, geo.size.width * site.share))
                                            }
                                    }
                                    .frame(height: 10)
                                    if selected == site.site {
                                        Text("\(site.visits) \(site.visits == 1 ? "visit" : "visits")")
                                            .font(.caption.weight(.semibold))
                                            .foregroundStyle(.primary)
                                    }
                                }
                                .padding(.vertical, 4)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
        }
        .navigationTitle("Activity")
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct HistorySettings: View {
    @Environment(BrowserModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var confirm = false

    var body: some View {
        List {
            if filtered.isEmpty {
                Text(model.store.active.history.isEmpty ? "No history yet." : "No matches.")
                    .foregroundStyle(.secondary)
            }
            ForEach(filtered) { entry in
                Button {
                    model.open(entry.url, newTab: false)
                    dismiss()
                } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(entry.title).foregroundStyle(.primary).lineLimit(1)
                        Text(entry.url).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                        Text(entry.visitedAt, format: .dateTime.month().day().hour().minute())
                            .font(.caption2)
                            .foregroundStyle(.tertiary)
                    }
                }
            }
        }
        .searchable(text: $query, prompt: "Search history")
        .navigationTitle("History")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if !model.store.active.history.isEmpty {
                Button("Clear…") { confirm = true }
            }
        }
        .confirmationDialog("Clear history?", isPresented: $confirm, titleVisibility: .visible) {
            Button("Clear history", role: .destructive) { model.store.clearHistory() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("This removes history for the \(model.store.active.name) profile on this iPhone.")
        }
    }

    private var filtered: [HistoryEntry] {
        let items = model.store.active.history
        let text = query.trimmingCharacters(in: .whitespaces).lowercased()
        guard !text.isEmpty else { return items }
        return items.filter { $0.title.lowercased().contains(text) || $0.url.lowercased().contains(text) }
    }
}

private struct DownloadsSettings: View {
    @Environment(BrowserModel.self) private var model
    @State private var filter = "all"

    private let filters: [(id: String, title: String)] = [
        ("all", "All"),
        ("images", "Images"),
        ("videos", "Videos"),
        ("docs", "Docs"),
        ("others", "Others")
    ]

    private var visibleDownloads: [DownloadEntry] {
        model.store.active.downloads.filter { filter == "all" || $0.category == filter }
    }

    var body: some View {
        VStack(spacing: 0) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(filters, id: \.id) { item in
                        Button {
                            filter = item.id
                        } label: {
                            Text(item.title)
                                .font(.subheadline.weight(.semibold))
                                .padding(.horizontal, 12)
                                .padding(.vertical, 6)
                                .foregroundStyle(filter == item.id ? Color.white : Color.primary)
                                .background(filter == item.id ? Color.accentColor : Color.primary.opacity(0.08), in: Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
            }
            List {
                Section {
                    Toggle("Fast download", isOn: model.store.setting(\.fastDownload))
                } footer: {
                    Text("Large files open up to 8 connections at once when the site allows it, so the save can use more of your connection. Downloads continue if you leave Artemis.")
                }
                if visibleDownloads.isEmpty {
                    Text(model.store.active.downloads.isEmpty
                         ? "Saved files stay in Artemis’s folder in the Files app."
                         : "Nothing in \(filters.first { $0.id == filter }?.title.lowercased() ?? "this filter").")
                        .foregroundStyle(.secondary)
                }
                ForEach(visibleDownloads) { item in
                    downloadRow(item)
                }
            }
        }
        .navigationTitle("Downloads")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if !model.store.active.downloads.isEmpty {
                Button("Clear list") { model.store.clearDownloads() }
            }
        }
    }

    @ViewBuilder
    private func downloadRow(_ item: DownloadEntry) -> some View {
        let body = VStack(alignment: .leading, spacing: 6) {
            Text(item.title).foregroundStyle(.primary)
            if item.state == "downloading" {
                if item.expected > 0 {
                    ProgressView(value: item.fraction)
                } else {
                    ProgressView()
                }
                Text(progressText(item))
                    .font(.caption)
                    .foregroundStyle(.secondary)
            } else if item.state == "failed" {
                Text("Couldn't save this file").font(.caption).foregroundStyle(.secondary)
            } else {
                Text(item.createdAt, format: .dateTime.month().day().hour().minute())
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
        if item.state == "finished", FileManager.default.fileExists(atPath: item.path) {
            ShareLink(item: URL(fileURLWithPath: item.path)) { body }
        } else if item.state == "finished" {
            VStack(alignment: .leading, spacing: 4) {
                Text(item.title)
                Text("File no longer on this iPhone").font(.caption).foregroundStyle(.secondary)
            }
        } else {
            body
        }
    }

    private func progressText(_ item: DownloadEntry) -> String {
        let amount: String
        if item.expected > 0 {
            amount = "\(byteText(item.received)) of \(byteText(item.expected))"
        } else if item.received > 0 {
            amount = byteText(item.received)
        } else {
            amount = "Waiting to start…"
        }
        var parts = [amount]
        if item.speed > 1 { parts.append("\(byteText(Int64(item.speed)))/s") }
        if item.streams > 1 { parts.append("\(item.streams) connections") }
        return parts.joined(separator: " · ")
    }

    private func byteText(_ value: Int64) -> String {
        ByteCountFormatter.string(fromByteCount: value, countStyle: .file)
    }
}

private struct AdBlockerSettings: View {
    @Environment(BrowserModel.self) private var model
    @State private var editing: String?
    @State private var blockText = ""
    @State private var allowText = ""
    @State private var feedback = ""
    @State private var customName = ""
    @State private var customDomains = ""
    @State private var showCustom = false

    private let builtin: [(id: String, title: String, detail: String)] = [
        ("off", "Off", "Disable the Ad and Tracker Blocker."),
        ("light", "Light", "Blocks most trackers and some ads."),
        ("strong", "Strong", "Blocks more trackers and ads. Sites might break."),
        ("aggressive", "Aggressive", "Blocks almost all trackers and ads. Sites will break.")
    ]

    var body: some View {
        let settings = model.store.blocker
        Form {
            Section {
                ForEach(builtin, id: \.id) { level in
                    levelButton(id: level.id, title: level.title, detail: level.detail, selected: settings.level == level.id)
                }
                ForEach(settings.custom) { level in
                    levelButton(id: level.id, title: level.name, detail: "Blocks \(level.domains.count) domains you chose.", selected: settings.level == level.id)
                }
            } header: {
                Text("Set your default blocking level")
            } footer: {
                Text("Light and Strong block requests from other sites. Aggressive also hides common ad slots and blocks ad, tracker, and analytics subdomains.")
            }
            if let editing {
                Section(editorTitle(editing)) {
                    TextEditor(text: $blockText)
                        .font(.system(.body, design: .monospaced))
                        .frame(minHeight: 120)
                    if !editing.hasPrefix("custom-") {
                        Text("Don’t block these sites").font(.subheadline.weight(.semibold))
                        TextEditor(text: $allowText)
                            .font(.system(.body, design: .monospaced))
                            .frame(minHeight: 80)
                    }
                    Button("Save") { saveEdit(editing) }
                    if editing.hasPrefix("custom-") {
                        Button("Delete level", role: .destructive) {
                            model.store.deleteBlockerLevel(id: editing)
                            self.editing = nil
                            Task { await model.refreshBlocker(reloadPages: true) }
                        }
                    }
                    if !feedback.isEmpty {
                        Text(feedback).font(.footnote).foregroundStyle(.secondary)
                    }
                }
            }
            Section {
                Button("Add custom level") { showCustom = true }
            }
        }
        .navigationTitle("Ad blocker")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $showCustom) {
            NavigationStack {
                Form {
                    TextField("Name", text: $customName)
                    Text("Domains").font(.subheadline.weight(.semibold))
                    TextEditor(text: $customDomains)
                        .font(.system(.body, design: .monospaced))
                        .frame(minHeight: 140)
                    if !feedback.isEmpty { Text(feedback).foregroundStyle(.secondary) }
                }
                .navigationTitle("Custom level")
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { showCustom = false } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Add") { addCustom() }
                    }
                }
            }
        }
    }

    private func levelButton(id: String, title: String, detail: String, selected: Bool) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: selected ? "checkmark.shield.fill" : (id == "off" ? "shield.slash" : "shield"))
                .foregroundStyle(selected ? Color.accentColor : .secondary)
                .frame(width: 24)
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.headline)
                Text(detail).font(.subheadline).foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
            if id != "off" {
                Button("Edit") { beginEdit(id) }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
            }
        }
        .contentShape(Rectangle())
        .onTapGesture { choose(id) }
    }

    private func choose(_ id: String) {
        model.store.setBlockerLevel(id)
        Task { await model.refreshBlocker(reloadPages: true) }
    }

    private func beginEdit(_ id: String) {
        editing = id
        feedback = ""
        if let custom = model.store.blocker.custom.first(where: { $0.id == id }) {
            blockText = custom.domains.joined(separator: "\n")
            allowText = ""
        } else {
            let edit = model.store.blocker.edits[id] ?? BlockerEdit()
            blockText = edit.block.joined(separator: "\n")
            allowText = edit.allow.joined(separator: "\n")
        }
    }

    private func editorTitle(_ id: String) -> String {
        if let custom = model.store.blocker.custom.first(where: { $0.id == id }) { return custom.name }
        return "Edit \(builtin.first { $0.id == id }?.title ?? "level")"
    }

    private func saveEdit(_ id: String) {
        if id.hasPrefix("custom-") {
            if let error = model.store.updateBlockerLevel(id: id, domainText: blockText) {
                feedback = error
                return
            }
            feedback = "Saved."
        } else {
            let ignored = model.store.saveBlockerEdit(level: id, blockText: blockText, allowText: allowText)
            feedback = ignored.isEmpty ? "Saved." : "Saved. Skipped \(ignored.count) lines that were not domains."
        }
        Task { await model.refreshBlocker(reloadPages: true) }
    }

    private func addCustom() {
        if let error = model.store.addBlockerLevel(name: customName, domainText: customDomains) {
            feedback = error
            return
        }
        customName = ""
        customDomains = ""
        feedback = ""
        showCustom = false
        Task { await model.refreshBlocker(reloadPages: true) }
    }
}

private struct PrivacySettings: View {
    @Environment(BrowserModel.self) private var model
    @State private var records: [WKWebsiteDataRecord] = []
    @State private var query = ""
    @State private var confirm = false

    var body: some View {
        Form {
            Picker("Cookies and site data", selection: cookiePolicy) {
                Text("Allow all").tag("allow-all")
                Text("Block third-party").tag("block-third-party")
                Text("Block all").tag("block-all")
            }
            Section {
                Toggle("Hide Now Playing", isOn: hideNowPlaying)
            } footer: {
                Text("Removes the playback card from the Lock Screen and Notification Center. Private tabs always hide it. Video keeps playing while Artemis is open.")
            }
            Toggle("Clear cookies and site data when you leave Artemis", isOn: model.store.setting(\.clearOnQuit))
            Section {
                TextField("Search sites", text: $query)
                if filtered.isEmpty {
                    Text(records.isEmpty ? "No cookies stored for this profile." : "No matches.")
                        .foregroundStyle(.secondary)
                }
                ForEach(filtered, id: \.displayName) { record in
                    HStack {
                        Text(record.displayName)
                        Spacer()
                        Button("Delete", role: .destructive) { delete(record) }
                            .font(.caption)
                    }
                }
                Button("Delete all cookies and site data", role: .destructive) { confirm = true }
                    .disabled(records.isEmpty)
            } header: {
                Text("Stored cookies")
            } footer: {
                Text("Blocking all cookies uses a fresh site store, so sites will not keep you signed in. Third-party cookies are removed after each page.")
            }
        }
        .navigationTitle("Privacy")
        .navigationBarTitleDisplayMode(.inline)
        .task { await reload() }
        .confirmationDialog("Delete all cookies and site data?", isPresented: $confirm, titleVisibility: .visible) {
            Button("Delete all", role: .destructive) {
                model.store.clearWebsiteData()
                records = []
            }
            Button("Cancel", role: .cancel) {}
        }
    }

    private var hideNowPlaying: Binding<Bool> {
        Binding(
            get: { model.store.document.settings.hideNowPlaying },
            set: { value in
                model.store.mutate { $0.settings.hideNowPlaying = value }
                model.applyNowPlayingPolicy()
            }
        )
    }

    private var cookiePolicy: Binding<String> {
        Binding(
            get: { model.store.document.settings.cookiePolicy },
            set: { value in
                model.store.mutate { $0.settings.cookiePolicy = value }
                model.applyCookiePolicy()
                Task { await reload() }
            }
        )
    }

    private var filtered: [WKWebsiteDataRecord] {
        let text = query.trimmingCharacters(in: .whitespaces).lowercased()
        guard !text.isEmpty else { return records }
        return records.filter { $0.displayName.lowercased().contains(text) }
    }

    private func reload() async {
        let store = WKWebsiteDataStore(forIdentifier: model.store.active.id)
        let found = await store.dataRecords(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes())
        records = found.sorted { $0.displayName.localizedCaseInsensitiveCompare($1.displayName) == .orderedAscending }
    }

    private func delete(_ record: WKWebsiteDataRecord) {
        let store = WKWebsiteDataStore(forIdentifier: model.store.active.id)
        store.removeData(ofTypes: record.dataTypes, for: [record]) {
            Task { @MainActor in records.removeAll { $0.displayName == record.displayName } }
        }
    }
}

private struct AboutSettings: View {
    @Environment(BrowserModel.self) private var model

    var body: some View {
        Form {
            Section {
                VStack(spacing: 8) {
                    Text("A")
                        .font(.system(size: 56, weight: .bold, design: .rounded))
                        .foregroundStyle(LinearGradient(colors: [.white, model.store.frameColor], startPoint: .top, endPoint: .bottom))
                        .frame(width: 84, height: 84)
                        .background(model.store.frameColor.gradient, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                    Text("Artemis Browser").font(.title2.bold())
                    Text("A calm browser for iPhone and iPad.")
                        .foregroundStyle(.secondary)
                    Text("Authored by Avinash Kumar aka Achilles' HEEL")
                        .font(.subheadline.weight(.semibold))
                        .multilineTextAlignment(.center)
                    Text("Version \(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0.9.0")")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 8)
            }
            LabeledContent("Engine", value: "WebKit")
            LabeledContent("iOS", value: UIDevice.current.systemVersion)
            LabeledContent("Device", value: deviceName)
            Toggle("Check for updates automatically", isOn: model.store.setting(\.autoCheckUpdates))
            Picker("Pause updates", selection: pauseSelection) {
                Text("Not paused").tag(0)
                Text("1 week").tag(7)
                Text("2 weeks").tag(14)
                Text("1 month").tag(30)
                Text("2 months").tag(60)
            }
            if let until = model.store.document.settings.pausedUntil, until > Date(), model.store.document.settings.pauseDays > 0 {
                Text("Automatic checks resume \(until.formatted(date: .abbreviated, time: .omitted)).")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            Button("Check for Updates") { model.store.checkForUpdates() }
            Text(model.store.updateMessage).font(.footnote).foregroundStyle(.secondary)
            Button("Show welcome tour") {
                model.store.replayWelcome()
            }
        }
        .navigationTitle("About")
        .navigationBarTitleDisplayMode(.inline)
    }

    private var pauseSelection: Binding<Int> {
        Binding(
            get: { model.store.document.settings.pauseDays },
            set: { model.store.setPause(days: $0) }
        )
    }

    private var deviceName: String {
        var system = utsname()
        uname(&system)
        return withUnsafePointer(to: &system.machine) {
            $0.withMemoryRebound(to: CChar.self, capacity: 1) { String(cString: $0) }
        }
    }
}

private extension SettingsStore {
    func binding<T>(_ keyPath: WritableKeyPath<LockState, T>, on lock: WritableKeyPath<ArtemisDocument, LockState>) -> Binding<T> {
        Binding(
            get: { self.document[keyPath: lock][keyPath: keyPath] },
            set: { value in
                self.mutate { document in
                    var state = document[keyPath: lock]
                    state[keyPath: keyPath] = value
                    document[keyPath: lock] = state
                }
            }
        )
    }
}

private extension Color {
    var hexString: String? {
        let ui = UIColor(self)
        var red: CGFloat = 0
        var green: CGFloat = 0
        var blue: CGFloat = 0
        var alpha: CGFloat = 0
        guard ui.getRed(&red, green: &green, blue: &blue, alpha: &alpha) else { return nil }
        return String(format: "#%02x%02x%02x", Int(red * 255), Int(green * 255), Int(blue * 255))
    }
}
