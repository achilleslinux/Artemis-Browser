# Artemis Browser

A glass browser for Apple silicon Macs, with a companion app for iPhone.

**[Website](https://achilleslinux.github.io/Artemis-Browser/)** · **[Download](https://github.com/achilleslinux/Artemis-Browser/releases/latest)**

## Install

Download the latest Apple silicon DMG from [Releases](https://github.com/achilleslinux/Artemis-Browser/releases/latest), open it, and drag Artemis Browser into Applications.

macOS blocks the first launch because the build is not notarized. Open the app once, then choose **Open Anyway** in **System Settings › Privacy & Security**.

The iPhone package in each release is unsigned. Sign it in Xcode before installing it.

## What it does

Liquid Glass window, themes, and a home page with speed dials. Tabs can sit in a strip, a sidebar, or switch automatically. Profiles, private windows, and timed private sessions keep browsing separate. A passcode can lock the app. History, bookmarks, and downloads stay on the device, with a built-in ad blocker. On Mac, extensions install from the Chrome Web Store.

Check for Updates reads [this repository’s releases](https://github.com/achilleslinux/Artemis-Browser/releases) and downloads a newer Apple silicon DMG.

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
