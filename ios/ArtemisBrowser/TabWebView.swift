import SwiftUI
import UIKit
import UniformTypeIdentifiers
import WebKit

struct TabWebView: UIViewRepresentable {
    var tab: BrowserTab
    var onOpen: (URL) -> Void
    var onNavigate: () -> Void
    var onVisit: (URL, String) -> Void
    var onDownload: (String, String) -> Void
    var onVideoHold: (VideoOffer) -> Void
    var onSaveVideo: (VideoOffer) -> Void
    var onStartDownload: (URL, String) -> Void
    var onNotice: (String) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(tab: tab, onOpen: onOpen, onNavigate: onNavigate, onVisit: onVisit, onDownload: onDownload, onVideoHold: onVideoHold, onSaveVideo: onSaveVideo, onStartDownload: onStartDownload, onNotice: onNotice)
    }

    func makeUIView(context: Context) -> WKWebView {
        let webView = tab.webView
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        context.coordinator.observe(webView)
        context.coordinator.bindVideoDownloads()
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        context.coordinator.onOpen = onOpen
        context.coordinator.onNavigate = onNavigate
        context.coordinator.onVisit = onVisit
        context.coordinator.onDownload = onDownload
        context.coordinator.onVideoHold = onVideoHold
        context.coordinator.onSaveVideo = onSaveVideo
        context.coordinator.onStartDownload = onStartDownload
        context.coordinator.onNotice = onNotice
        context.coordinator.bindVideoDownloads()
    }

    static func dismantleUIView(_ uiView: WKWebView, coordinator: Coordinator) {
        coordinator.stop(uiView)
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
        let tab: BrowserTab
        var onOpen: (URL) -> Void
        var onNavigate: () -> Void
        var onVisit: (URL, String) -> Void
        var onDownload: (String, String) -> Void
        var onVideoHold: (VideoOffer) -> Void
        var onSaveVideo: (VideoOffer) -> Void
        var onStartDownload: (URL, String) -> Void
        var onNotice: (String) -> Void
        private var observing = false
        private var destinations: [ObjectIdentifier: URL] = [:]

        init(tab: BrowserTab, onOpen: @escaping (URL) -> Void, onNavigate: @escaping () -> Void, onVisit: @escaping (URL, String) -> Void, onDownload: @escaping (String, String) -> Void, onVideoHold: @escaping (VideoOffer) -> Void, onSaveVideo: @escaping (VideoOffer) -> Void, onStartDownload: @escaping (URL, String) -> Void, onNotice: @escaping (String) -> Void) {
            self.tab = tab
            self.onOpen = onOpen
            self.onNavigate = onNavigate
            self.onVisit = onVisit
            self.onDownload = onDownload
            self.onVideoHold = onVideoHold
            self.onSaveVideo = onSaveVideo
            self.onStartDownload = onStartDownload
            self.onNotice = onNotice
        }

        func bindVideoDownloads() {
            tab.onVideoHold = { [weak self] offer in
                self?.onVideoHold(offer)
            }
            tab.beginVideoDownload = { [weak self] offer in
                self?.onSaveVideo(offer)
            }
        }

        func observe(_ webView: WKWebView) {
            guard !observing else { return }
            observing = true
            webView.addObserver(self, forKeyPath: #keyPath(WKWebView.estimatedProgress), options: .new, context: nil)
            webView.addObserver(self, forKeyPath: #keyPath(WKWebView.url), options: .new, context: nil)
        }

        func stop(_ webView: WKWebView) {
            guard observing else { return }
            observing = false
            webView.removeObserver(self, forKeyPath: #keyPath(WKWebView.estimatedProgress))
            webView.removeObserver(self, forKeyPath: #keyPath(WKWebView.url))
        }

        override func observeValue(forKeyPath keyPath: String?, of object: Any?, change: [NSKeyValueChangeKey: Any]?, context: UnsafeMutableRawPointer?) {
            tab.refreshNavigation()
            onNavigate()
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            tab.refreshNavigation()
            onNavigate()
            if let url = webView.url, url.scheme == "http" || url.scheme == "https" {
                onVisit(url, webView.title ?? "")
            }
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            tab.isLoading = false
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            if (error as NSError).code == NSURLErrorCancelled { return }
            tab.isLoading = false
        }

        func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
            if navigationResponse.canShowMIMEType {
                decisionHandler(.allow)
                return
            }
            if let url = navigationResponse.response.url, url.scheme == "http" || url.scheme == "https" {
                let name = navigationResponse.response.suggestedFilename ?? url.lastPathComponent
                decisionHandler(.cancel)
                onStartDownload(url, name)
                return
            }
            decisionHandler(.download)
        }

        func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
            download.delegate = self
        }

        func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
            let destination = Self.destination(suggestedFilename: suggestedFilename, response: response)
            destinations[ObjectIdentifier(download)] = destination
            completionHandler(destination)
        }

        func downloadDidFinish(_ download: WKDownload) {
            let key = ObjectIdentifier(download)
            guard let destination = destinations.removeValue(forKey: key) else { return }
            guard FileManager.default.fileExists(atPath: destination.path) else { return }
            onDownload(destination.lastPathComponent, destination.path)
            onNotice("Saved to Downloads")
        }

        func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
            destinations.removeValue(forKey: ObjectIdentifier(download))
            onNotice("Couldn't download this file.")
        }

        private static func destination(suggestedFilename: String, response: URLResponse) -> URL {
            var name = URL(fileURLWithPath: suggestedFilename).lastPathComponent.replacingOccurrences(of: "/", with: "-")
            if name.isEmpty || name == "." || name == ".." { name = "video" }
            if (name as NSString).pathExtension.isEmpty,
               let mime = response.mimeType,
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

        func webView(_ webView: WKWebView, contextMenuConfigurationForElement elementInfo: WKContextMenuElementInfo, completionHandler: @escaping (UIContextMenuConfiguration?) -> Void) {
            guard !tab.videoHoldPresented, let offer = tab.videoCandidate, Date().timeIntervalSince(tab.videoCandidateAt) < 2 else {
                completionHandler(nil)
                return
            }
            tab.videoMenuPresented = true
            let configuration = UIContextMenuConfiguration(identifier: nil, previewProvider: nil) { [weak tab] _ in
                let download = UIAction(title: "Save Video", image: UIImage(systemName: "arrow.down.circle")) { [weak self] _ in
                    self?.onSaveVideo(offer)
                }
                return UIMenu(title: offer.name, children: [download])
            }
            completionHandler(configuration)
        }

        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if navigationAction.targetFrame == nil, let url = navigationAction.request.url {
                onOpen(url)
            }
            return nil
        }
    }
}
