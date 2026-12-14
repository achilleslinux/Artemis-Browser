# Artemis architecture and product path

## The first durable decision

Artemis uses Electron as its Chromium delivery layer. Electron embeds Chromium and exposes a macOS-native application runtime, which makes it a practical way to build a browser product before taking on the enormous operational cost of maintaining Chromium itself. Artemis is therefore Chromium-based today; it is not a Safari/WebKit wrapper.

The boundary is intentional: the browser interface is a trusted local renderer, and each website lives in its own sandboxed `WebContentsView`. That maps well to a future move to CEF if Artemis needs lower-level Chromium control without changing the browser's product concepts.

## Current trust model

| Surface | Responsibility | Trust level |
| --- | --- | --- |
| Main process | Windows, tabs, navigation, native menus, permission policy | Privileged |
| Browser chrome | Address bar, tabs, navigation buttons | Trusted local content |
| Website tab | Arbitrary internet content | Sandboxed and isolated |
| Preload bridge | Small set of browser commands | Capability boundary |

Website tabs have Node integration disabled, context isolation enabled, the Electron sandbox enabled, and no `<webview>` tag. Site permission checks are denied until Artemis has a user-visible permission controller; silently allowing camera, microphone, location, or notification access would be a poor foundation.

## Delivery phases

1. **Foundation (this repository):** reliable tabs, navigation, new-tab page, a secure process split, and a signed-build-ready package layout.
2. **Everyday browsing:** persistent profiles, downloads with a shelf, bookmarks/history, find-in-page, zoom, a settings surface, and user-controlled permissions.
3. **Safety and privacy:** content blocking, per-site controls, clear-data controls, crash recovery, safe browsing integration, and telemetry only with an explicit policy.
4. **Mac product quality:** an Artemis icon, keychain-backed secrets, app signing/notarization, auto-updates, accessibility audits, and performance/power testing on Apple Silicon and Intel.
5. **Engine decision:** stay on maintained Electron Chromium while product velocity matters, adopt CEF for tighter embedder control, or fork Chromium only if Artemis has a funded team for continuous security merges, macOS build infrastructure, and release engineering.

## What not to do yet

Do not fork Chromium merely to change the app name or toolbar. Chromium ships frequent security fixes and consumes substantial build, CI, and release capacity. Artemis should earn a fork only with a specific engine-level requirement that Electron and CEF cannot satisfy.

## Near-term product choices to make

- Account model: local-first only, optional sync, or a full Artemis account.
- Privacy posture: a simple browser, a strict privacy browser, or a workspace browser.
- Default search and whether it is configurable.
- Extension compatibility: none initially, Chrome extensions later, or a curated model.
- Business model before adding any data collection or sponsored placement.
