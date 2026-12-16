# Artemis Browser

A glass browser for Apple silicon Macs, with a companion app for iPhone.

**[Website](https://achilleslinux.github.io/Artemis-Browser/)** · **[Download](https://github.com/achilleslinux/Artemis-Browser/releases/latest)**

## Install

Download the latest Apple silicon DMG from [Releases](https://github.com/achilleslinux/Artemis-Browser/releases/latest), open it, and drag Artemis Browser into Applications.

macOS blocks the first launch because the build is not notarized. Open the app once, then choose **Open Anyway** in **System Settings › Privacy & Security**.

The iPhone package in each release is unsigned. Sign it in Xcode before installing it. On the phone, trust the developer certificate in **Settings › General › VPN & Device Management**, then open Artemis.

## What it does

The window is Liquid Glass. Tabs can sit in a strip, a sidebar, or switch as the window changes shape. The address bar can sit at the top or the bottom. Split view keeps two pages side by side, and pinned tabs stay put.

While you type, Artemis suggests pages from your history first. If nothing in history matches, and the window is not private, it asks Google. Enter keeps what you typed until you move onto a suggestion.

The home page has speed dials and a daily wallpaper. Themes, pane colors, and a photo from your Mac change the chrome. Search can use Google, Bing, Ecosia, or Startpage.

History, bookmarks, downloads, and saved passwords stay on the device. Downloads show progress and speed. An activity view charts the sites you open most, by day, month, half year, year, or lifetime, and it can be switched off. Private windows do not keep that history.

A passcode can lock the app. Profiles open in their own windows. A private window, or a timed private session, keeps pages out of the profile’s history. The ad blocker is on by default at Strong, including in private windows. Web pages can be forced into dark mode. On Mac, extensions install from the Chrome Web Store.

Check for Updates reads [this repository’s releases](https://github.com/achilleslinux/Artemis-Browser/releases) and downloads a newer Apple silicon DMG. Updates can be paused for up to two months.

The iPhone app follows the same browsing model: tabs, private tabs, split view, suggestions, activity, and the lock. Extensions are Mac only.

## Build

Node.js 26 or later, on macOS.

```sh
npm install
npm run dev
npm run package
```

`npm run package` builds an Apple silicon DMG and ZIP into `dist/`. Pushing a `v*` tag runs the release workflow, which publishes that DMG and an unsigned iOS package.

## License

MIT
