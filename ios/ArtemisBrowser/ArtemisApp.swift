import SwiftUI
import UIKit

final class ArtemisAppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String, completionHandler: @escaping () -> Void) {
        DownloadCenter.shared.storeBackgroundCompletion(completionHandler)
    }
}

@main
struct ArtemisApp: App {
    @UIApplicationDelegateAdaptor(ArtemisAppDelegate.self) private var appDelegate
    @State private var browser = BrowserModel(store: SettingsStore())

    var body: some Scene {
        WindowGroup {
            BrowserView()
                .environment(browser)
                .preferredColorScheme(browser.store.preferredScheme)
                .onOpenURL { url in
                    guard let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" else { return }
                    browser.open(url.absoluteString, newTab: browser.active?.url != nil)
                }
        }
    }
}
