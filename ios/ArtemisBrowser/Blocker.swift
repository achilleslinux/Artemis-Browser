import Foundation
import WebKit

struct BlockerEdit: Codable, Equatable {
    var block: [String] = []
    var allow: [String] = []
}

struct CustomBlockerLevel: Codable, Identifiable, Equatable {
    var id: String
    var name: String
    var domains: [String]
}

struct BlockerSettings: Codable, Equatable {
    var level = "strong"
    var edits: [String: BlockerEdit] = [:]
    var custom: [CustomBlockerLevel] = []
}

struct BlockerLists: Decodable {
    var trackers: [String]
    var ads: [String]
    var aggressiveLabels: [String]
    var cosmetic: String

    static func load() -> BlockerLists {
        if let url = Bundle.main.url(forResource: "blocker-lists", withExtension: "json"),
           let data = try? Data(contentsOf: url),
           let lists = try? JSONDecoder().decode(BlockerLists.self, from: data) {
            return lists
        }
        return BlockerLists(
            trackers: ["google-analytics.com", "googletagmanager.com", "doubleclick.net", "googlesyndication.com", "googleadservices.com", "facebook.net", "scorecardresearch.com"],
            ads: ["adnxs.com", "criteo.com", "taboola.com", "outbrain.com", "rubiconproject.com", "pubmatic.com", "amazon-adsystem.com"],
            aggressiveLabels: ["ads", "ad", "analytics", "tracker", "tracking", "pixel"],
            cosmetic: ".adsbygoogle, [id^=\"google_ads\"], [id^=\"div-gpt-ad\"], iframe[src*=\"doubleclick\"]"
        )
    }
}

enum BlockerDomains {
    static func normalise(_ value: String) -> String {
        var text = value.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if let scheme = text.range(of: "://") { text = String(text[scheme.upperBound...]) }
        text = text.split(separator: "/").first.map(String.init) ?? text
        text = text.split(separator: ":").first.map(String.init) ?? text
        if text.hasPrefix("*.") { text.removeFirst(2) }
        while text.hasSuffix(".") { text.removeLast() }
        guard text.count <= 253, text.contains("."),
              text.range(of: #"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$"#, options: .regularExpression) != nil else { return "" }
        return text
    }

    static func parse(_ text: String, limit: Int = 80) -> (domains: [String], ignored: [String]) {
        var domains: [String] = []
        var ignored: [String] = []
        for line in text.split(whereSeparator: \.isNewline) {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.isEmpty || trimmed.hasPrefix("#") { continue }
            let domain = normalise(trimmed)
            if domain.isEmpty { ignored.append(trimmed); continue }
            if domains.count < limit && !domains.contains(domain) { domains.append(domain) }
        }
        return (domains, ignored)
    }
}

@MainActor
final class BlockerEngine {
    static let shared = BlockerEngine()
    private(set) var ruleList: WKContentRuleList?
    private(set) var level = "strong"
    private let types = ["image", "style-sheet", "script", "font", "raw", "svg-document", "media", "popup", "ping"]

    func rebuild(_ settings: BlockerSettings) async {
        level = settings.level
        let rules = rules(for: settings)
        guard !rules.isEmpty,
              let data = try? JSONSerialization.data(withJSONObject: rules),
              let json = String(data: data, encoding: .utf8) else {
            ruleList = nil
            return
        }
        do {
            ruleList = try await WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "artemis-blocker", encodedContentRuleList: json)
        } catch {
            print("Artemis blocker rules failed: \(error)")
            ruleList = nil
        }
    }

    static let youtubeScript = """
    (() => {
      if (window.__artemisYouTubeAds) return;
      window.__artemisYouTubeAds = true;
      const skip = () => {
        if (window.__artemisBlockYouTube === false) return;
        document.querySelectorAll('.ytp-ad-overlay-close-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button').forEach((button) => button.click());
        const player = document.querySelector('.html5-video-player.ad-showing, .html5-video-player.ad-interrupting');
        const video = player && player.querySelector('video');
        if (!video) return;
        video.muted = true;
        if (Number.isFinite(video.duration) && video.duration > 0) {
          try { video.currentTime = Math.max(0, video.duration - 0.05); } catch (e) {}
        }
        try { video.playbackRate = 16; } catch (e) {}
      };
      skip();
      new MutationObserver(skip).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
      setInterval(skip, 300);
    })();
    """

    func install(on webView: WKWebView) {
        let controller = webView.configuration.userContentController
        controller.removeAllContentRuleLists()
        if let ruleList { controller.add(ruleList) }
    }

    func applyYouTube(on webView: WKWebView, level: String? = nil) {
        let current = level ?? self.level
        let active = current == "strong" || current == "aggressive"
        webView.evaluateJavaScript("window.__artemisBlockYouTube = \(active ? "true" : "false");", completionHandler: nil)
    }

    private func rules(for settings: BlockerSettings) -> [[String: Any]] {
        if settings.level == "off" { return [] }
        let lists = BlockerLists.load()
        let custom = settings.custom.first { $0.id == settings.level }
        var domains: [String]
        let thirdPartyOnly: Bool
        let cosmetic: Bool
        let allow: [String]
        if let custom {
            domains = custom.domains
            thirdPartyOnly = true
            cosmetic = true
            allow = []
        } else {
            let edit = settings.edits[settings.level] ?? BlockerEdit()
            switch settings.level {
            case "light":
                domains = lists.trackers + edit.block
                thirdPartyOnly = true
                cosmetic = false
            case "aggressive":
                domains = lists.trackers + lists.ads + edit.block
                thirdPartyOnly = false
                cosmetic = true
            default:
                domains = lists.trackers + lists.ads + edit.block
                thirdPartyOnly = true
                cosmetic = true
            }
            allow = edit.allow
        }
        let unless = allow.map { "*\($0)" }
        var rules = domains.map { domain -> [String: Any] in
            let escaped = NSRegularExpression.escapedPattern(for: domain)
            var trigger: [String: Any] = [
                "url-filter": "^https?://([^/]*\\.)?\(escaped)",
                "resource-type": types
            ]
            if thirdPartyOnly { trigger["load-type"] = ["third-party"] }
            if !unless.isEmpty { trigger["unless-domain"] = unless }
            return ["trigger": trigger, "action": ["type": "block"]]
        }
        if settings.level == "aggressive" {
            for label in lists.aggressiveLabels where label.allSatisfy({ $0.isLetter || $0.isNumber }) {
                var trigger: [String: Any] = [
                    "url-filter": "^https?://\(label)\\.[^/]+",
                    "resource-type": types,
                    "load-type": ["third-party"]
                ]
                if !unless.isEmpty { trigger["unless-domain"] = unless }
                rules.append(["trigger": trigger, "action": ["type": "block"]])
            }
        }
        if cosmetic {
            var trigger: [String: Any] = ["url-filter": ".*"]
            if !unless.isEmpty { trigger["unless-domain"] = unless }
            rules.append(["trigger": trigger, "action": ["type": "css-display-none", "selector": lists.cosmetic]])
        }
        if cosmetic && settings.level != "light" {
            let youtubeAds = [
                "^https?://([^/]+\\.)?youtube\\.com/pagead",
                "^https?://([^/]+\\.)?youtube\\.com/ptracking",
                "^https?://([^/]+\\.)?youtube\\.com/api/stats/ads",
                "^https?://([^/]+\\.)?youtube\\.com/api/stats/atr",
                "^https?://([^/]+\\.)?youtube\\.com/pcs/activeview",
                "^https?://([^/]+\\.)?youtube\\.com/get_midroll_info",
                "^https?://([^/]+\\.)?youtube\\.com/youtubei/v1/player/ad_break",
                "^https?://([^/]+\\.)?youtube-nocookie\\.com/pagead",
                "^https?://([^/]+\\.)?google\\.com/pagead/"
            ]
            for filter in youtubeAds {
                var trigger: [String: Any] = ["url-filter": filter, "resource-type": types]
                if !unless.isEmpty { trigger["unless-domain"] = unless }
                rules.append(["trigger": trigger, "action": ["type": "block"]])
            }
        }
        return rules
    }
}
