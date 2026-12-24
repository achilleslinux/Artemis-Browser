<p align="center">
  <img src="build/icon.png" width="128" height="128" alt="Artemis Browser icon">
</p>

<h1 align="center">Artemis Browser</h1>

<p align="center">
  A glass browser for Apple silicon Macs, with a companion app for iPhone.
</p>

<p align="center">
  <a href="https://achilleslinux.github.io/Artemis-Browser/">Website</a>
  ·
  <a href="https://github.com/achilleslinux/Artemis-Browser/releases/latest">Download</a>
  ·
  <a href="https://github.com/achilleslinux/Artemis-Browser/releases">Releases</a>
</p>

<p align="center">
  <img src="https://img.shields.io/github/downloads/achilleslinux/Artemis-Browser/total?label=downloads&color=7c5cff" alt="Downloads">
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20iPhone-111111" alt="macOS and iPhone">
  <img src="https://img.shields.io/badge/license-MIT-111111" alt="MIT license">
</p>

<p align="center">
  The download badge counts every Mac and iPhone package downloaded from GitHub Releases.
</p>

## Features

| | |
| --- | --- |
| **Liquid Glass** | The window takes on the light around it. Tabs can sit in a strip, a sidebar, or switch as the window changes. |
| **Suggestions** | History comes first. Google is asked only when history has nothing, and never from a private window. |
| **Split view** | Two pages sit side by side. The address bar follows the pane you are using. Pinned tabs stay put. |
| **Home** | Speed dials and a daily wallpaper. Themes, pane colors, and a photo from your Mac change the chrome. |
| **On this device** | History, bookmarks, downloads, and saved passwords stay on the Mac. Downloads show progress and speed. |
| **Activity** | A chart of the sites you open most, by day, month, half year, year, or lifetime. It can be switched off. |
| **Private** | A private window stays out of history. A timed session closes itself and erases what it held. |
| **Lock and profiles** | A passcode hides every window. Each profile opens in its own window. |
| **Ad blocker** | On by default at Strong, including private windows and YouTube. |
| **Updates** | Check for Updates installs a newer Apple silicon build and restarts. Updates can be paused for up to two months. |
| **iPhone** | Tabs, private tabs, split view, suggestions, activity, and the lock. Extensions stay on the Mac. |

Search can use Google, Bing, Ecosia, or Startpage. The address bar can sit at the top or the bottom. Web pages can be forced into dark mode. On Mac, extensions install from the Chrome Web Store.

## Install

1. Download the latest Apple silicon DMG from [Releases](https://github.com/achilleslinux/Artemis-Browser/releases/latest).
2. Open it and drag **Artemis Browser** into Applications.
3. macOS blocks the first launch because the build is not notarized. Open the app once, then choose **Open Anyway** in **System Settings › Privacy & Security**.

The iPhone package in each release is unsigned. Sign it in Xcode before installing it. On the phone, trust the developer certificate in **Settings › General › VPN & Device Management**, then open Artemis.

## Build

Node.js 26 or later, on macOS.

```sh
npm install
npm run dev
npm run package
```

`npm run package` builds an Apple silicon DMG into `dist/`. Pushing a `v*` tag runs the release workflow, which publishes that DMG and an unsigned iOS package.

## License

MIT

<p align="center">
  Authored by Avinash Kumar aka Achilles' HEEL
</p>
