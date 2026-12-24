const { app, BrowserWindow, Menu, WebContentsView, clipboard, dialog, ipcMain, nativeImage, nativeTheme, net, powerMonitor, screen, session, shell, systemPreferences } = require('electron');
const { execFile, spawn } = require('node:child_process');
const https = require('node:https');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { promisify } = require('node:util');
const THEMES = require('./themes.js');
const { AdBlocker } = require('./blocker');
const { PasswordVault, originOf, fillLogin } = require('./passwords.cjs');
const { pictureOfTheDay } = require('./daily-wallpaper.cjs');
const { Studio } = require('./studio.cjs');

const APP_CHROME_HEIGHT = 106;
const TAB_STRIP_HEIGHT = 45;
const HORIZONTAL_TOOLBAR_HEIGHT = 61;
// Keep in sync with the layout variables in shell.css.
const VERTICAL_TOOLBAR_HEIGHT = 52;
const VERTICAL_SIDEBAR_WIDTH = 240;
const VERTICAL_TAB_EDGE = 12;
// An auto-hidden sidebar slides the page over instead of resizing it, so the page never re-lays out.
const SIDEBAR_SHIFT = VERTICAL_SIDEBAR_WIDTH - VERTICAL_TAB_EDGE;
const SIDEBAR_SLIDE_MS = 180;
const SIDEBAR_HIDE_DELAY_MS = 280;
// Each side of a split view gets its own address bar above it. Keep in sync with shell.css.
const SPLIT_HEADER_HEIGHT = 40;
const SPLIT_GAP = 8;
const BOOKMARKS_BAR_HEIGHT = 34;
const TAB_LAYOUTS = new Set(['horizontal', 'vertical', 'automatic']);
const ADDRESS_BARS = new Set(['top', 'bottom']);
const LOAD_STYLES = new Set(['buffer', 'pill', 'address', 'tab']);
const TOOLBAR_BUTTONS = ['copy', 'paste', 'screenshot', 'save', 'home'];
const isBoolean = (value) => typeof value === 'boolean';
const isToolbarButtons = (value) => Array.isArray(value)
  && value.length <= TOOLBAR_BUTTONS.length
  && new Set(value).size === value.length
  && value.every((id) => TOOLBAR_BUTTONS.includes(id));
const PREFERENCES = {
  tabLayout: { fallback: 'automatic', valid: (value) => TAB_LAYOUTS.has(value) },
  addressBar: { fallback: 'top', valid: (value) => ADDRESS_BARS.has(value) },
  loadStyle: { fallback: 'buffer', valid: (value) => LOAD_STYLES.has(value) },
  showBookmarksBar: { fallback: false, valid: isBoolean },
  openBookmarksInNewTab: { fallback: false, valid: isBoolean },
  autoHideVerticalTabs: { fallback: false, valid: isBoolean },
  toolbarButtons: { fallback: ['home'], valid: isToolbarButtons },
  showHomeButton: { fallback: true, valid: isBoolean },
  reduceMotion: { fallback: false, valid: isBoolean },
  showClock: { fallback: true, valid: isBoolean },
  clock24Hour: { fallback: false, valid: isBoolean },
  showSpeedDials: { fallback: true, valid: isBoolean },
  showRecentSites: { fallback: true, valid: isBoolean },
  dailyWallpaper: { fallback: true, valid: isBoolean },
  forceDarkPages: { fallback: false, valid: isBoolean },
  activityDashboard: { fallback: true, valid: isBoolean },
  fontFamily: { fallback: THEMES.DEFAULT_FONT, valid: (value) => THEMES.FONTS.some((font) => font.id === value) },
  startupMode: { fallback: 'home', valid: (value) => value === 'home' || value === 'restore' },
  warnBeforeQuit: { fallback: false, valid: isBoolean },
  autoCheckUpdates: { fallback: true, valid: isBoolean }
};
const FIND_BAR_HEIGHT = 46;
const MAX_HISTORY_ENTRIES = 5000;
const MAX_DOWNLOADS = 200;
const NEW_TAB_FILE = path.join(__dirname, 'newtab.html');
const SHELL_FILE = path.join(__dirname, 'shell.html');
const MENU_FILE = path.join(__dirname, 'menu.html');
const SUGGEST_FILE = path.join(__dirname, 'suggest.html');
const PEEK_FILE = path.join(__dirname, 'peek.html');
const MENU_WIDTH = 300;
const ZOOM_LEVELS = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500];
const DEFAULT_COOKIE_POLICY = 'allow-all';
const COOKIE_POLICIES = new Set(['allow-all', 'block-third-party', 'block-all']);
const SITE_DATA_TYPES = ['cookies', 'localStorage', 'indexedDB', 'serviceWorkers', 'fileSystems', 'webSQL'];
// Common country-code second levels (example.co.uk); not a full public suffix list.
const SHARED_SECOND_LEVEL_LABELS = new Set(['ac', 'co', 'com', 'edu', 'go', 'gov', 'ne', 'net', 'or', 'org']);
const NEW_TAB_URL = pathToFileURL(NEW_TAB_FILE).toString();
const GLASS_OPACITY_MIN = 10;
const GLASS_OPACITY_MAX = 100;
const DEFAULT_GLASS_OPACITY = 26;
const DEFAULT_THEME = 'system';
const DEFAULT_SEARCH_ENGINE = 'google';
const SEARCH_ENGINE_URLS = {
  google: 'https://www.google.com/search?q=',
  bing: 'https://www.bing.com/search?q=',
  ecosia: 'https://www.ecosia.org/search?q=',
  startpage: 'https://www.startpage.com/do/search?q='
};
const DEFAULT_PANE_COLOR = 'graphite';
const PANE_COLORS = new Set(['graphite', 'blue', 'purple', 'pink', 'red', 'orange', 'yellow', 'green']);
const WALLPAPER_SCRIPT = 'tell application "Finder" to get POSIX path of (desktop picture as alias)';
const CHROME_WEB_STORE_URL = 'https://chromewebstore.google.com/category/extensions';
const MAX_EXTENSION_ARCHIVE_BYTES = 80 * 1024 * 1024;
const MAX_SPEED_DIALS = 6;
const MAX_RECENT_SITES = 16;
const execFileAsync = promisify(execFile);
// A null directory keeps a store in memory only, which is how private windows work.
const storeFile = (directory, name) => (directory ? path.join(directory, name) : null);

/**
 * Saves a store off the main thread without blocking the browser. Each write goes to a
 * temporary file that replaces the store only if no newer write started meanwhile, so a
 * slow background write can never overwrite the final synchronous save made at quit.
 */
class StoreWriter {
  constructor(file) {
    this.file = file;
    this.generation = 0;
  }

  // True while a background write has not landed; quitting then saves synchronously.
  get busy() {
    return this.inFlight > 0;
  }

  write(payload) {
    const generation = ++this.generation;
    const temp = `${this.file}.${process.pid}-${generation}.tmp`;
    this.inFlight = (this.inFlight || 0) + 1;
    return fs.writeFile(temp, payload)
      .then(() => (generation === this.generation ? fs.rename(temp, this.file) : fs.rm(temp, { force: true })))
      .catch((error) => {
        fs.rm(temp, { force: true }).catch(() => {});
        throw error;
      })
      .finally(() => { this.inFlight -= 1; });
  }

  writeSync(payload) {
    this.generation += 1;
    fsSync.writeFileSync(this.file, payload);
  }
}

/**
 * Manages the web contents that make up Artemis tabs. The window's own web
 * contents is only the trusted browser chrome; each website receives a
 * separate, sandboxed WebContentsView.
 */
class TabManager {
  constructor(window, context) {
    this.window = window;
    this.context = context;
    this.tabs = new Map();
    this.activeTabId = null;
    this.nextTabId = 1;
    this.attachedTabId = null;
    this.splitId = null;
    this.focusedTabId = null;
    this.spaceTab = new Map();
    this.closedTabs = [];
    // Horizontal offset of the page while an auto-hidden sidebar is out (animated by slideSidebar).
    this.shift = 0;
    this.slide = null;
    this.emitTimer = null;
    this.lastEmit = 0;
  }

  spaceId() {
    return this.context.profile.studio?.activeSpaceId || 'personal';
  }

  idsInSpace(space = this.spaceId()) {
    return [...this.tabs.values()].filter((tab) => (tab.spaceId || 'personal') === space).map((tab) => tab.id);
  }

  /**
   * A lazy tab (from session restore) shows its saved address and title but loads
   * nothing until it is first displayed, so restoring many tabs stays quick.
   */
  createTab(target, { active = true, index, pinned = false, spaceId, lazy = false, title = '' } = {}) {
    const id = `tab-${this.nextTabId++}`;
    const tab = {
      id,
      view: null,
      title: 'New Tab',
      url: '',
      isInternal: !target,
      pinned,
      spaceId: spaceId || this.spaceId(),
      attached: false,
      lazy: false
    };
    const lazyURL = lazy && target ? normaliseAddress(target, appearanceManager?.searchEngine) : null;
    if (lazyURL) {
      Object.assign(tab, { lazy: true, isInternal: false, url: lazyURL, title: cleanTitle(title) || websiteOf(lazyURL) || lazyURL });
    }
    this.tabs.set(id, tab);
    if (Number.isInteger(index)) this.moveTab(id, index);
    this.keepPinnedFirst();

    // A restored tab stays unloaded, with no renderer, until it is first shown.
    if (tab.lazy) {
      if (active) this.activateTab(id);
      else this.emitState();
      return id;
    }

    const view = this.ensureView(tab);
    if (active || !this.activeTabId) this.activateTab(id);
    else this.emitState();

    if (target) this.navigate(id, target);
    else {
      view.webContents.loadFile(NEW_TAB_FILE).catch((error) => {
        console.error('Unable to load the Artemis new-tab page:', error);
      });
    }
    return id;
  }

  ensureView(tab) {
    if (!tab) return null;
    if (tab.view && !tab.view.webContents.isDestroyed()) return tab.view;
    const view = new WebContentsView({
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        webviewTag: false,
        backgroundThrottling: true,
        session: this.context.profile.session,
        preload: path.join(__dirname, 'newtab-preload.cjs')
      }
    });
    tab.view = view;
    registerContents(view.webContents, this.context);
    applyTabBackground(tab);
    this.trackTab(tab);
    return view;
  }

  trackTab(tab) {
    const contents = tab.view.webContents;
    // Tab events can arrive while another window is focused; run them against this tab's window.
    const on = (name, listener) => contents.on(name, (...args) => runInContext(this.context, () => listener(...args)));
    const updateFromContents = () => {
      if (contents.isDestroyed()) return;
      const currentURL = contents.getURL();
      tab.isInternal = currentURL === NEW_TAB_URL;
      tab.url = tab.isInternal ? '' : currentURL;
      if (!tab.title && !tab.isInternal) tab.title = currentURL;
      this.emitState();
    };

    on('page-title-updated', (event, title) => {
      event.preventDefault();
      tab.title = title || (tab.isInternal ? 'New Tab' : tab.url || 'Untitled');
      historyManager?.updateTitle(tab.historyEntryId, title);
      this.emitState();
    });
    on('did-navigate', (_event, url) => {
      tab.historyEntryId = historyManager?.record(url);
      // The new document exists from here, so a chosen font applies before the first paint.
      applyPageFont(contents, { url, fresh: true });
      updateFromContents();
    });
    on('dom-ready', () => applyPageFont(contents));
    on('did-finish-load', () => {
      adBlocker.paint(contents);
      installHoverScrollbar(contents);
      applyForceDark(contents);
      const currentURL = contents.getURL();
      if (currentURL && !tab.isInternal && !this.context.profile.ephemeral) {
        startPageManager?.recordVisit(currentURL, tab.title).catch((error) => {
          console.warn('Unable to record Artemis visit:', error.message);
        });
        fillSavedLogin(contents, this.context.profile);
      }
    });
    // A navigation that turns into a download never commits; show the page that stayed loaded.
    on('did-start-loading', () => this.emitState());
    on('did-stop-loading', () => {
      if (tab.title !== 'Loading…' || contents.isDestroyed()) {
        this.emitState();
        return;
      }
      const currentURL = contents.getURL();
      tab.isInternal = !currentURL || currentURL === NEW_TAB_URL;
      tab.url = tab.isInternal ? '' : currentURL;
      tab.title = tab.isInternal ? 'New Tab' : contents.getTitle() || currentURL;
      this.emitState();
    });
    on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (isMainFrame) {
        tab.historyEntryId = historyManager?.record(url, contents.getTitle());
        adBlocker.paint(contents);
      }
      updateFromContents();
    });
    on('audio-state-changed', () => this.emitState());
    on('context-menu', (_event, params) => showPageContextMenu(tab, params));
    on('found-in-page', (_event, result) => {
      if (findBarOpen && tab.id === this.chromeTab()?.id) {
        mainWindow?.webContents.send('find:result', { matches: result.matches, active: result.activeMatchOrdinal });
      }
    });
    on('focus', () => {
      if (tab.id !== this.activeTabId && tab.id !== this.splitId) return;
      // Clicking into the page puts away a sidebar that was opened with the tabs button.
      if (this.context.verticalTabsRevealed) concealSidebar(this.context);
      if (this.focusedTabId === tab.id) return;
      this.focusedTabId = tab.id;
      this.emitState();
    });
    on('will-navigate', (event, url) => {
      if (!isSafeBrowserURL(url)) event.preventDefault();
    });
    on('did-start-navigation', (_event, url, isInPlace, isMainFrame) => {
      if (!isInPlace && isMainFrame) {
        if (findBarOpen && tab.id === this.chromeTab()?.id) closeFindBar({ focusPage: false });
        tab.isInternal = url === NEW_TAB_URL;
        tab.url = tab.isInternal ? '' : url;
        applyTabBackground(tab);
        applyForceDark(contents, url);
        this.emitState();
      }
    });
    on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return; // -3 is an interrupted navigation.
      tab.title = 'Page unavailable';
      tab.url = validatedURL;
      this.emitState();
      console.warn(`Tab failed to load (${errorCode}): ${errorDescription}`);
    });
    on('render-process-gone', () => {
      tab.title = 'This tab stopped responding';
      this.emitState();
    });
    contents.setWindowOpenHandler(({ url }) => {
      if (!isSafeBrowserURL(url)) return { action: 'deny' };

      // This callback runs within Chromium's popup creation path. Defer the
      // tab-view mutation until after the deny response has completed, which
      // prevents re-entrant WebContentsView ownership changes.
      queueMicrotask(() => {
        if (contents.isDestroyed()) return;
        const partner = this.splitPartner();
        const inSplit = partner && (tab.id === this.activeTabId || tab.id === partner.id);
        if (!inSplit) {
          this.createTab(url, { active: true });
          return;
        }
        const otherId = tab.id === this.activeTabId ? partner.id : this.activeTabId;
        const other = this.tabs.get(otherId);
        if (other?.isInternal) {
          this.navigate(otherId, url);
          this.focusPane(otherId);
          return;
        }
        this.createTab(url, { active: false, spaceId: tab.spaceId || 'personal' });
      });
      return { action: 'deny' };
    });
  }

  attachView(tab) {
    if (!tab || tab.attached || this.window.isDestroyed()) return;
    const view = this.ensureView(tab);
    if (!view) return;
    this.window.contentView.addChildView(view);
    tab.attached = true;
    this.wake(tab);
  }

  /** Starts loading a lazily restored tab. */
  wake(tab) {
    if (!tab?.lazy) return;
    tab.lazy = false;
    this.ensureView(tab);
    this.navigate(tab.id, tab.url);
  }

  detachView(tab) {
    const record = typeof tab === 'string' ? this.tabs.get(tab) : tab;
    if (!record || !record.attached || this.window.isDestroyed()) return;
    if (record.view) this.window.contentView.removeChildView(record.view);
    record.attached = false;
  }

  splitPartner() {
    const active = this.tabs.get(this.activeTabId);
    const partner = this.tabs.get(this.splitId);
    if (!active || !partner || partner.id === active.id) return null;
    if ((partner.spaceId || 'personal') !== (active.spaceId || 'personal')) return null;
    return partner;
  }

  clearSplit() {
    if (!this.splitId) return;
    const partnerWasFocused = this.focusedTabId === this.splitId;
    this.detachView(this.splitId);
    this.splitId = null;
    if (partnerWasFocused) this.focusedTabId = this.activeTabId;
  }

  chromeTab() {
    const focused = this.tabs.get(this.focusedTabId);
    if (focused && (!this.splitId || focused.id === this.activeTabId || focused.id === this.splitId)) return focused;
    return this.tabs.get(this.activeTabId);
  }

  focusPane(id) {
    const tab = this.tabs.get(id);
    if (!tab || (id !== this.activeTabId && id !== this.splitId)) return;
    const changed = this.focusedTabId !== id;
    this.focusedTabId = id;
    if (tab.view && !tab.view.webContents.isDestroyed() && !tab.view.webContents.isFocused()) tab.view.webContents.focus();
    if (changed) this.emitState();
  }

  // Like focusPane(), but keeps keyboard focus where it is (in a pane's address bar).
  selectPane(id) {
    if (!this.tabs.has(id) || (id !== this.activeTabId && id !== this.splitPartner()?.id)) return;
    if (this.focusedTabId === id) return;
    this.focusedTabId = id;
    this.emitState();
  }

  // Each side of a split is independent: a choice made on a new-tab page opens in that same pane.
  paneForPick(sender) {
    return sender?.id || this.chromeTab()?.id;
  }

  activateTab(id) {
    const tab = this.tabs.get(id);
    if (!tab) return;
    const partner = this.splitPartner();
    if (partner && (id === this.activeTabId || id === partner.id)) {
      if (findBarOpen && this.chromeTab()?.id !== id) closeFindBar({ focusPage: false });
      this.focusPane(id);
      return;
    }
    if (this.activeTabId === id) {
      this.focusPane(id);
      return;
    }
    if (findBarOpen) closeFindBar({ focusPage: false });
    if (this.splitId) this.clearSplit();

    if (this.attachedTabId && this.attachedTabId !== id) this.detachView(this.attachedTabId);

    this.activeTabId = id;
    this.focusedTabId = id;
    this.spaceTab.set(tab.spaceId || 'personal', id);
    if (lockManager?.locked) {
      this.attachedTabId = null;
      this.emitState();
      return;
    }
    this.attachView(tab);
    const beside = this.splitPartner();
    if (beside) this.attachView(beside);
    this.attachedTabId = id;
    this.layoutActiveTab();
    tab.view?.webContents.focus();
    this.emitState();
  }

  // With no id this closes the focused pane, so ⌘W in a split closes the side you are using.
  closeTab(id = this.chromeTab()?.id) {
    const tab = this.tabs.get(id);
    if (!tab) return;

    const space = tab.spaceId || 'personal';
    const orderedTabs = this.idsInSpace(space);
    const index = orderedTabs.indexOf(id);
    const wasActive = this.activeTabId === id;
    // Closing one side of a split leaves the other side on screen.
    const partner = wasActive ? this.splitPartner() : null;
    const nextId = partner?.id || orderedTabs[index + 1] || orderedTabs[index - 1] || null;
    if (!tab.isInternal && /^https?:/i.test(tab.url)) {
      this.closedTabs.push({ url: tab.url, index, pinned: tab.pinned, spaceId: space });
      if (this.closedTabs.length > 25) this.closedTabs.shift();
    }

    const closedPartner = this.splitId === id;
    if (closedPartner || wasActive) this.clearSplit();
    this.detachView(tab);
    if (this.attachedTabId === id) this.attachedTabId = null;
    this.tabs.delete(id);
    if (tab.view) {
      unregisterContents(tab.view.webContents);
      if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close();
    }

    if (wasActive) {
      this.activeTabId = null;
      if (nextId) this.activateTab(nextId);
      else this.createTab(undefined, { spaceId: space });
    } else if (closedPartner) {
      this.layoutActiveTab();
      const remaining = this.tabs.get(this.activeTabId)?.view.webContents;
      if (remaining && !remaining.isDestroyed()) remaining.focus();
    }
    this.emitState();
  }

  navigate(id, input) {
    const tab = this.tabs.get(id);
    const target = normaliseAddress(input, appearanceManager?.searchEngine);
    if (!tab || !target) return;

    tab.isInternal = false;
    tab.url = target;
    tab.title = 'Loading…';
    tab.lazy = false;
    this.emitState();
    const view = this.ensureView(tab);
    view.webContents.loadURL(target).catch((error) => {
      // did-fail-load supplies a user-visible state. Avoid an unhandled promise.
      if (!view.webContents.isDestroyed()) console.warn('Navigation rejected:', error.message);
    });
  }

  goBack() {
    const contents = this.activeContents();
    const history = contents?.navigationHistory;
    if (history?.canGoBack()) history.goBack();
  }

  goForward() {
    const contents = this.activeContents();
    const history = contents?.navigationHistory;
    if (history?.canGoForward()) history.goForward();
  }

  reload() {
    this.activeContents()?.reload();
  }

  home() {
    const tab = this.chromeTab();
    if (!tab) return;
    tab.isInternal = true;
    tab.title = 'New Tab';
    tab.url = '';
    this.emitState();
    this.ensureView(tab).webContents.loadFile(NEW_TAB_FILE).catch((error) => {
      console.error('Unable to load the Artemis new-tab page:', error);
    });
  }

  hideActiveTab() {
    this.detachView(this.attachedTabId);
    this.detachView(this.splitId);
    this.attachedTabId = null;
  }

  showActiveTab() {
    const tab = this.tabs.get(this.activeTabId);
    if (!tab || this.attachedTabId || lockManager?.locked) return;
    this.attachView(tab);
    const partner = this.splitPartner();
    if (partner) this.attachView(partner);
    this.attachedTabId = tab.id;
    this.layoutActiveTab();
    tab.view?.webContents.focus();
  }

  layoutActiveTab() {
    const tab = this.tabs.get(this.activeTabId);
    if (!tab || this.window.isDestroyed() || !tab.attached) return;
    const { width, height } = this.window.getContentBounds();
    const { top, bottom, left, shift } = contentInsets(this.window);
    // While the sidebar slides, slideSidebar() owns the offset; otherwise jump to it.
    if (!this.slide) this.shift = shift;
    const x = left + this.shift;
    const fullWidth = Math.max(0, width - left);
    const partner = this.splitPartner();
    if (!partner?.attached) {
      tab.view?.setBounds({ x, y: top, width: fullWidth, height: Math.max(0, height - top - bottom) });
      return;
    }
    // The shell draws each pane's address bar in the strip left above it.
    const paneTop = top + SPLIT_HEADER_HEIGHT;
    const paneHeight = Math.max(0, height - paneTop - bottom);
    const pane = Math.max(0, Math.floor((fullWidth - SPLIT_GAP) / 2));
    tab.view?.setBounds({ x, y: paneTop, width: pane, height: paneHeight });
    partner.view?.setBounds({ x: x + pane + SPLIT_GAP, y: paneTop, width: Math.max(0, fullWidth - pane - SPLIT_GAP), height: paneHeight });
  }

  /**
   * Moves the page beside an auto-hidden sidebar. Only the position changes, never the
   * size, so the website does not re-lay out and the motion stays smooth.
   */
  slideSidebar() {
    const target = contentInsets(this.window).shift;
    clearInterval(this.slide?.timer);
    this.slide = null;
    if (target === this.shift || appearanceManager?.reduceMotion) {
      this.layoutActiveTab();
      return;
    }
    const from = this.shift;
    const started = Date.now();
    const step = () => {
      const progress = Math.min(1, (Date.now() - started) / SIDEBAR_SLIDE_MS);
      this.shift = Math.round(from + (target - from) * (1 - (1 - progress) ** 3));
      if (progress >= 1) {
        clearInterval(this.slide?.timer);
        this.slide = null;
      }
      if (this.window.isDestroyed()) return;
      // Timers can fire while another window is current; lay out against this one.
      runInContext(this.context, () => this.layoutActiveTab());
    };
    this.slide = { timer: setInterval(step, 16) };
    step();
  }

  activeContents() {
    return this.chromeTab()?.view?.webContents;
  }

  snapshot() {
    const space = this.spaceId();
    const visible = [...this.tabs.values()].filter((tab) => (tab.spaceId || 'personal') === space);
    // Updates are sent from timers too, so use this window's profile, not the focused one's.
    const bookmarks = this.context.profile.bookmarks;
    return {
      activeTabId: visible.some((tab) => tab.id === this.activeTabId) ? this.activeTabId : null,
      focusedTabId: this.chromeTab()?.id || null,
      splitTabId: this.splitPartner()?.id || null,
      spaces: this.context.profile.studio?.chrome() || { spaces: [{ id: 'personal', name: 'Personal', color: 'blue' }], activeSpaceId: 'personal' },
      tabs: visible.map((tab) => {
        const contents = tab.view?.webContents;
        const live = contents && !contents.isDestroyed();
        const history = live ? contents.navigationHistory : null;
        return {
          id: tab.id,
          title: tab.title || (tab.isInternal ? 'New Tab' : 'Untitled'),
          url: tab.url,
          isInternal: tab.isInternal,
          canGoBack: history?.canGoBack() || false,
          canGoForward: history?.canGoForward() || false,
          canReopenClosedTab: this.closedTabs.length > 0,
          zoom: live ? Math.round(contents.getZoomFactor() * 100) : 100,
          bookmarked: Boolean(tab.url && !tab.isInternal && bookmarks?.has(tab.url)),
          isLoading: Boolean(live && !tab.lazy && contents.isLoading()),
          pinned: tab.pinned,
          split: tab.id === this.splitId,
          audible: Boolean(live && contents.isCurrentlyAudible()),
          muted: Boolean(live && contents.isAudioMuted())
        };
      })
    };
  }

  /**
   * Pages fire title, loading and audio events in bursts. The first change is sent at once
   * and the rest are folded into one update per frame, so the shell re-renders far less.
   */
  emitState() {
    if (!this.window || this.window.isDestroyed() || this.emitTimer) return;
    const wait = this.lastEmit + 16 - Date.now();
    if (wait <= 0) this.flushState();
    else this.emitTimer = setTimeout(() => this.flushState(), wait);
  }

  flushState() {
    clearTimeout(this.emitTimer);
    this.emitTimer = null;
    if (!this.window || this.window.isDestroyed()) return;
    this.lastEmit = Date.now();
    this.window.webContents.send('tabs:changed', this.snapshot());
    this.context.profile.sessionStore?.schedule(this);
  }

  restoreSession(session) {
    const tabs = Array.isArray(session?.tabs) ? session.tabs : [];
    if (!tabs.length) {
      this.createTab();
      return;
    }
    const active = Math.max(0, Math.min(session.activeIndex || 0, tabs.length - 1));
    const activeSpace = tabs[active]?.spaceId || this.spaceId();
    if (this.context.profile.studio && this.context.profile.studio.spaces.some((space) => space.id === activeSpace)) {
      this.context.profile.studio.activeSpaceId = activeSpace;
    }
    // Restored tabs are lazy: only the one on screen loads, so they can all be created in order now.
    tabs.forEach((tab, index) => {
      const spaceId = tab.spaceId || 'personal';
      const known = this.context.profile.studio?.spaces.some((space) => space.id === spaceId);
      this.createTab(tab.url || undefined, {
        active: index === active,
        pinned: Boolean(tab.pinned),
        spaceId: known ? spaceId : this.spaceId(),
        lazy: true,
        title: tab.title
      });
    });
  }

  indexOf(id) {
    return [...this.tabs.keys()].indexOf(id);
  }

  moveTab(id, index) {
    const tab = this.tabs.get(id);
    if (!tab) return;
    const space = tab.spaceId || 'personal';
    const mine = this.idsInSpace(space).filter((key) => key !== id);
    mine.splice(Math.max(0, Math.min(index, mine.length)), 0, id);
    const others = [...this.tabs.values()].filter((other) => other.id !== id && (other.spaceId || 'personal') !== space);
    const ordered = [...others, ...mine.map((key) => this.tabs.get(key))];
    this.tabs = new Map(ordered.map((entry) => [entry.id, entry]));
  }

  keepPinnedFirst() {
    const groups = new Map();
    for (const tab of this.tabs.values()) {
      const space = tab.spaceId || 'personal';
      if (!groups.has(space)) groups.set(space, []);
      groups.get(space).push(tab);
    }
    const ordered = [];
    for (const group of groups.values()) ordered.push(...group.filter((tab) => tab.pinned), ...group.filter((tab) => !tab.pinned));
    this.tabs = new Map(ordered.map((tab) => [tab.id, tab]));
  }

  reopenClosedTab() {
    const closed = this.closedTabs.pop();
    if (closed) this.createTab(closed.url, { index: closed.index, pinned: closed.pinned, spaceId: closed.spaceId || this.spaceId() });
  }

  duplicateTab(id = this.activeTabId) {
    const tab = this.tabs.get(id);
    if (!tab) return;
    const local = this.idsInSpace(tab.spaceId).indexOf(id);
    this.createTab(tab.isInternal ? undefined : tab.url, { index: local + 1, pinned: tab.pinned, spaceId: tab.spaceId || 'personal' });
  }

  togglePin(id = this.activeTabId) {
    const tab = this.tabs.get(id);
    if (!tab) return;
    tab.pinned = !tab.pinned;
    this.keepPinnedFirst();
    this.emitState();
  }

  splitWith(id = this.activeTabId) {
    const tab = this.tabs.get(id);
    const active = this.tabs.get(this.activeTabId);
    if (!tab || !active) return;
    if (this.splitId && (id === this.activeTabId || id === this.splitId)) {
      this.clearSplit();
      this.layoutActiveTab();
      this.emitState();
      return;
    }
    if ((tab.spaceId || 'personal') !== (active.spaceId || 'personal')) {
      this.activateTab(id);
      this.splitWith(this.activeTabId);
      return;
    }
    this.clearSplit();
    const fresh = tab.id === active.id;
    if (fresh) {
      // Splitting the current tab opens a new page beside it, ready for an address.
      const index = this.idsInSpace(active.spaceId).indexOf(active.id) + 1;
      this.splitId = this.createTab(undefined, { active: false, index, spaceId: active.spaceId || 'personal' });
    } else {
      this.splitId = tab.id;
    }
    const partner = this.splitPartner();
    // While Settings or the lock screen covers the page, showActiveTab() attaches both panes later.
    if (partner && active.attached) this.attachView(partner);
    this.layoutActiveTab();
    if (fresh && partner) {
      // Send the split first so the shell has drawn the pane whose address bar it should focus.
      this.focusedTabId = partner.id;
      this.flushState();
      const focusAddress = () => {
        if (this.window.isDestroyed() || this.splitId !== partner.id || this.focusedTabId !== partner.id) return;
        this.window.webContents.focus();
        this.window.webContents.send('split:focus-address', partner.id);
      };
      focusAddress();
      // A view takes keyboard focus when its first page starts loading; hand it back once loaded.
      partner.view?.webContents.once('did-finish-load', () => runInContext(this.context, focusAddress));
      return;
    }
    this.emitState();
  }

  focusSpace(id, { force = false } = {}) {
    const studio = this.context.profile.studio;
    if (!studio?.spaces.some((space) => space.id === id)) return;
    const changed = studio.activeSpaceId !== id;
    if (!changed && !force && this.idsInSpace(id).includes(this.activeTabId) && this.attachedTabId === this.activeTabId) {
      this.emitState();
      return;
    }
    studio.activeSpaceId = id;
    if (changed) studio.persist();
    this.clearSplit();
    const remembered = this.spaceTab.get(id);
    for (const tab of this.tabs.values()) this.detachView(tab);
    this.attachedTabId = null;
    const mine = this.idsInSpace(id);
    this.activeTabId = null;
    if (mine.includes(remembered)) this.activateTab(remembered);
    else if (mine.length) this.activateTab(mine[0]);
    else this.createTab(undefined, { spaceId: id });
  }

  toggleMute(id = this.activeTabId) {
    const contents = this.tabs.get(id)?.view.webContents;
    if (!contents || contents.isDestroyed()) return;
    contents.setAudioMuted(!contents.isAudioMuted());
    this.emitState();
  }

  closeOtherTabs(id) {
    const space = this.tabs.get(id)?.spaceId || 'personal';
    for (const tab of [...this.tabs.values()]) {
      if (tab.id !== id && !tab.pinned && (tab.spaceId || 'personal') === space) this.closeTab(tab.id);
    }
    if (this.tabs.has(id)) this.activateTab(id);
  }

  closeTabsToRight(id) {
    const ids = this.idsInSpace(this.tabs.get(id)?.spaceId);
    for (const other of ids.slice(ids.indexOf(id) + 1)) this.closeTab(other);
  }

  selectRelative(delta) {
    const ids = this.idsInSpace();
    if (ids.length < 2) return;
    this.activateTab(ids[(ids.indexOf(this.activeTabId) + delta + ids.length) % ids.length]);
  }

  selectNumber(number) {
    const ids = this.idsInSpace();
    const id = number === 9 ? ids.at(-1) : ids[number - 1];
    if (id) this.activateTab(id);
  }
}

function normaliseAddress(input, searchEngine = DEFAULT_SEARCH_ENGINE) {
  const value = String(input || '').trim();
  if (!value) return null;

  try {
    const url = new URL(value);
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.toString();
  } catch {
    // A bare host or search phrase is handled below.
  }

  const looksLikeHost = /^(localhost(?::\d+)?|(?:[\w-]+\.)+[a-z]{2,})(?::\d+)?(?:[/?#].*)?$/i.test(value);
  if (looksLikeHost) {
    const protocol = value.startsWith('localhost') ? 'http://' : 'https://';
    return `${protocol}${value}`;
  }
  return SEARCH_ENGINE_URLS[normaliseSearchEngine(searchEngine)] + encodeURIComponent(value);
}

function isSafeBrowserURL(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function isChromeWebStoreURL(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && (
      url.hostname === 'chromewebstore.google.com'
      || (url.hostname === 'chrome.google.com' && url.pathname.startsWith('/webstore'))
    );
  } catch {
    return false;
  }
}

function openChromeWebStore() {
  if (controlPageOpen) closeControlPage();
  tabManager?.createTab(CHROME_WEB_STORE_URL);
}

/**
 * Returns the listing's extension ID only when the request comes from the main
 * frame of an Artemis tab that is showing a Chrome Web Store listing. The ID is
 * read from the trusted frame URL, never from renderer-supplied input.
 */
function webStoreListingId(event) {
  const url = webStoreFrameURL(event);
  return url ? extensionIdFromChromeWebStore(url) : null;
}

function webStoreFrameURL(event) {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame || !isChromeWebStoreURL(frame.url)) return null;
  return isTabContents(event.sender) ? frame.url : null;
}

function isTabContents(contents) {
  return [...contexts].some((context) => [...context.tabManager.tabs.values()].some((tab) => tab.view?.webContents === contents));
}

function showMessage(options) {
  return mainWindow && !mainWindow.isDestroyed() ? dialog.showMessageBox(mainWindow, options) : dialog.showMessageBox(options);
}

async function confirmExtensionInstall(manifest, extensionPath) {
  const name = await localisedManifestName(manifest, extensionPath);
  const access = describeExtensionAccess(manifest);
  const { response } = await showMessage({
    type: 'question',
    message: `Add “${name}” to ${APP_NAME}?`,
    detail: access.length ? `It can:\n• ${access.join('\n• ')}` : 'It doesn’t request any special permissions.',
    buttons: ['Add Extension', 'Cancel'],
    defaultId: 0,
    cancelId: 1
  });
  return response === 0;
}

async function localisedManifestName(manifest, extensionPath) {
  const key = String(manifest.name).match(/^__MSG_(\w+)__$/)?.[1];
  if (!key) return manifest.name;
  try {
    const locale = manifest.default_locale || 'en';
    const messages = JSON.parse(await fs.readFile(path.join(extensionPath, '_locales', locale, 'messages.json'), 'utf8'));
    const entry = Object.entries(messages).find(([name]) => name.toLowerCase() === key.toLowerCase());
    return entry?.[1]?.message || manifest.name;
  } catch {
    return manifest.name;
  }
}

const SENSITIVE_PERMISSIONS = {
  tabs: 'Read your browsing history',
  history: 'Read and change your browsing history',
  bookmarks: 'Read and change your bookmarks',
  downloads: 'Manage your downloads',
  cookies: 'Read and change cookies',
  clipboardRead: 'Read data you copy and paste',
  clipboardWrite: 'Modify data you copy and paste',
  nativeMessaging: 'Communicate with cooperating native apps',
  management: 'Manage your apps and extensions',
  proxy: 'Change your proxy settings',
  webRequest: 'Observe and analyse your network traffic',
  declarativeNetRequest: 'Block content on any page',
  privacy: 'Change your privacy settings',
  geolocation: 'Detect your physical location',
  notifications: 'Display notifications'
};

function describeExtensionAccess(manifest) {
  const permissions = Array.isArray(manifest.permissions) ? manifest.permissions : [];
  const hostPatterns = [
    ...(Array.isArray(manifest.host_permissions) ? manifest.host_permissions : []),
    ...permissions.filter((permission) => permission === '<all_urls>' || String(permission).includes('://')),
    ...(Array.isArray(manifest.content_scripts) ? manifest.content_scripts.flatMap((script) => script.matches || []) : [])
  ];
  const access = [];
  if (hostPatterns.some((pattern) => pattern === '<all_urls>' || /^(\*|https?):\/\/\*\/\*$/.test(pattern))) {
    access.push('Read and change all your data on all websites');
  } else if (hostPatterns.length) {
    const hosts = [...new Set(hostPatterns.map((pattern) => pattern.replace(/^[^:]+:\/\//, '').replace(/\/.*$/, '')))];
    access.push(`Read and change your data on ${hosts.slice(0, 3).join(', ')}${hosts.length > 3 ? ` and ${hosts.length - 3} more` : ''}`);
  }
  for (const permission of permissions) {
    if (SENSITIVE_PERMISSIONS[permission]) access.push(SENSITIVE_PERMISSIONS[permission]);
  }
  return access;
}

class ExtensionManager {
  constructor(browserSession, directory = app.getPath('userData')) {
    this.browserSession = browserSession;
    this.storePath = path.join(directory, 'extensions.json');
    this.webStoreRoot = path.join(directory, 'web-store-extensions');
  }

  list() {
    return this.browserSession.getAllExtensions().map((extension) => ({
      id: extension.id,
      name: extension.name,
      version: extension.version,
      description: extension.description || '',
      path: extension.path
    }));
  }

  async restore() {
    try {
      const extensionPaths = JSON.parse(await fs.readFile(this.storePath, 'utf8'));
      for (const extensionPath of extensionPaths) {
        if (!fsSync.existsSync(extensionPath)) continue;
        try {
          await this.browserSession.loadExtension(extensionPath, { allowFileAccess: true });
        } catch (error) {
          console.warn(`Unable to restore extension at ${extensionPath}:`, error.message);
        }
      }
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Unable to restore Artemis extensions:', error.message);
    }
  }

  async chooseAndLoad() {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose an unpacked Chromium extension',
      message: 'Select the folder that contains manifest.json.',
      buttonLabel: 'Load extension',
      properties: ['openDirectory']
    });
    if (result.canceled || !result.filePaths[0]) return { canceled: true, extensions: this.list() };

    try {
      await this.browserSession.loadExtension(result.filePaths[0], { allowFileAccess: true });
      await this.persist();
      return { extensions: this.list() };
    } catch (error) {
      return { error: error.message, extensions: this.list() };
    }
  }

  async remove(id) {
    this.browserSession.removeExtension(id);
    await this.persist();
    return this.list();
  }

  async installFromChromeWebStore(input, { confirm = false } = {}) {
    const extensionId = extensionIdFromChromeWebStore(input);
    if (!extensionId) {
      return { error: 'Paste a Chrome Web Store listing URL or a 32-character extension ID.', extensions: this.list() };
    }

    let archivePath;
    let stagingPath;
    try {
      const response = await net.fetch(chromeWebStoreDownloadURL(extensionId));
      if (!response.ok) throw new Error(`Chrome Web Store responded with ${response.status}.`);

      const archive = Buffer.from(await response.arrayBuffer());
      if (!archive.length || archive.length > MAX_EXTENSION_ARCHIVE_BYTES) {
        throw new Error('The extension archive is empty or exceeds Artemis’s 80 MB safety limit.');
      }

      const zipPayload = zipPayloadFromCRX(archive);
      await fs.mkdir(this.webStoreRoot, { recursive: true });
      archivePath = path.join(app.getPath('temp'), `artemis-${extensionId}-${Date.now()}.zip`);
      await fs.writeFile(archivePath, zipPayload);
      await assertSafeArchive(archivePath);

      stagingPath = await fs.mkdtemp(path.join(this.webStoreRoot, `.${extensionId}-`));
      await execFileAsync('/usr/bin/unzip', ['-qq', archivePath, '-d', stagingPath], { timeout: 30000 });
      const manifest = await assertExtensionManifest(stagingPath);
      // Chromium derives an unpacked extension's ID from manifest.key; without it the
      // ID would come from the folder path and never match the Store listing.
      const publicKey = publicKeyFromCRX(archive, extensionId);
      if (!manifest.key && publicKey) {
        manifest.key = publicKey;
        await fs.writeFile(path.join(stagingPath, 'manifest.json'), JSON.stringify(manifest, null, 2));
      }
      if (manifest.theme) {
        if (!this.theme) throw new Error('Themes can’t be added in this window.');
        const name = await localisedManifestName(manifest, stagingPath);
        if (confirm && !(await confirmThemeInstall(name))) return { canceled: true, extensions: this.list() };
        await this.theme.installWebStoreTheme(stagingPath, manifest, { id: extensionId, name });
        return { installed: name, theme: true, extensions: this.list() };
      }
      if (confirm && !(await confirmExtensionInstall(manifest, stagingPath))) {
        return { canceled: true, extensions: this.list() };
      }

      const destination = path.join(this.webStoreRoot, extensionId);
      const existing = this.list().find((extension) => extension.id === extensionId);
      if (existing) this.browserSession.removeExtension(extensionId);
      if (fsSync.existsSync(destination)) await fs.rm(destination, { recursive: true, force: true });
      await fs.rename(stagingPath, destination);
      stagingPath = null;

      const extension = await this.browserSession.loadExtension(destination, { allowFileAccess: true });
      if (extension.id !== extensionId) {
        this.browserSession.removeExtension(extension.id);
        throw new Error('The downloaded package does not match the requested Chrome Web Store extension.');
      }
      await this.persist();
      return { installed: extension.name, extensions: this.list() };
    } catch (error) {
      return { error: error.message, extensions: this.list() };
    } finally {
      if (archivePath) await fs.unlink(archivePath).catch(() => undefined);
      if (stagingPath) await fs.rm(stagingPath, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  async persist() {
    await fs.writeFile(this.storePath, JSON.stringify(this.list().map((extension) => extension.path), null, 2));
  }
}

function extensionIdFromChromeWebStore(input) {
  const value = String(input || '').trim();
  if (/^[a-p]{32}$/.test(value)) return value;
  const match = value.match(/chromewebstore\.google\.com\/detail\/[^/?#]+\/([a-p]{32})(?:[/?#]|$)/i);
  return match?.[1] || null;
}

function chromeWebStoreDownloadURL(extensionId) {
  const request = encodeURIComponent(`id=${extensionId}&installsource=ondemand&uc`);
  return `https://clients2.google.com/service/update2/crx?response=redirect&prodversion=140.0.0.0&acceptformat=crx3&x=${request}`;
}

/** Returns the base64 public key from a CRX header that hashes to `extensionId`. */
function publicKeyFromCRX(archive, extensionId) {
  if (archive.subarray(0, 4).toString('ascii') !== 'Cr24' || archive.length < 16) return null;
  const version = archive.readUInt32LE(4);
  const candidates = [];
  if (version === 2) {
    candidates.push(archive.subarray(16, 16 + archive.readUInt32LE(8)));
  } else if (version === 3) {
    const header = archive.subarray(12, 12 + archive.readUInt32LE(8));
    // CrxFileHeader: sha256_with_rsa = 2, sha256_with_ecdsa = 3; AsymmetricKeyProof.public_key = 1.
    for (const proof of protobufFields(header, [2, 3])) candidates.push(...protobufFields(proof, [1]));
  }
  const key = candidates.find((candidate) => extensionIdFromPublicKey(candidate) === extensionId);
  return key ? key.toString('base64') : null;
}

function protobufFields(buffer, wanted) {
  const fields = [];
  let offset = 0;
  const readVarint = () => {
    let value = 0;
    let shift = 0;
    let byte;
    do {
      if (offset >= buffer.length) throw new Error('The CRX header is truncated.');
      byte = buffer[offset++];
      value += (byte & 0x7f) * 2 ** shift;
      shift += 7;
    } while (byte & 0x80);
    return value;
  };
  try {
    while (offset < buffer.length) {
      const tag = readVarint();
      const wireType = tag & 7;
      if (wireType === 2) {
        const length = readVarint();
        if (wanted.includes(Math.floor(tag / 8))) fields.push(buffer.subarray(offset, offset + length));
        offset += length;
      } else if (wireType === 0) readVarint();
      else if (wireType === 1) offset += 8;
      else if (wireType === 5) offset += 4;
      else break;
    }
  } catch {
    // A malformed header simply yields no key; the ID check after loading still applies.
  }
  return fields;
}

function extensionIdFromPublicKey(key) {
  const digest = crypto.createHash('sha256').update(key).digest().subarray(0, 16);
  return [...digest].map((byte) => String.fromCharCode(97 + (byte >> 4), 97 + (byte & 15))).join('');
}

function zipPayloadFromCRX(archive) {
  if (archive.subarray(0, 4).toString('ascii') === 'PK\x03\x04') return archive;
  if (archive.subarray(0, 4).toString('ascii') !== 'Cr24' || archive.length < 12) {
    throw new Error('Chrome Web Store did not return a valid CRX extension package.');
  }
  const version = archive.readUInt32LE(4);
  const headerSize = version === 2
    ? 16 + archive.readUInt32LE(8) + archive.readUInt32LE(12)
    : version === 3 ? 12 + archive.readUInt32LE(8) : 0;
  const payload = archive.subarray(headerSize);
  if (!headerSize || payload.subarray(0, 4).toString('ascii') !== 'PK\x03\x04') {
    throw new Error('The CRX package has an unsupported header.');
  }
  return payload;
}

async function assertSafeArchive(archivePath) {
  const { stdout } = await execFileAsync('/usr/bin/zipinfo', ['-1', archivePath], { timeout: 10000 });
  const entries = stdout.split('\n').filter(Boolean);
  if (!entries.length || entries.some((entry) => entry.startsWith('/') || entry.split('/').includes('..'))) {
    throw new Error('The extension archive contains an unsafe file path.');
  }
}

async function assertExtensionManifest(extensionPath) {
  const manifestPath = path.join(extensionPath, 'manifest.json');
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  if (!manifest.name || !manifest.version || !manifest.manifest_version) {
    throw new Error('The extension package is missing a valid manifest.json file.');
  }
  return manifest;
}

class AppearanceManager {
  constructor() {
    this.storePath = path.join(app.getPath('userData'), 'appearance.json');
    this.glassOpacity = DEFAULT_GLASS_OPACITY;
    this.theme = DEFAULT_THEME;
    this.searchEngine = DEFAULT_SEARCH_ENGINE;
    this.paneColor = DEFAULT_PANE_COLOR;
    for (const [key, { fallback }] of Object.entries(PREFERENCES)) this[key] = fallback;
  }

  snapshot() {
    return {
      glassOpacity: this.glassOpacity,
      theme: this.theme,
      searchEngine: this.searchEngine,
      paneColor: this.paneColor,
      ...Object.fromEntries(Object.keys(PREFERENCES).map((key) => [key, this[key]]))
    };
  }

  async restore() {
    try {
      const stored = JSON.parse(await fs.readFile(this.storePath, 'utf8'));
      this.glassOpacity = normaliseGlassOpacity(stored.glassOpacity);
      this.theme = normaliseTheme(stored.theme);
      this.searchEngine = normaliseSearchEngine(stored.searchEngine);
      this.paneColor = normalisePaneColor(stored.paneColor);
      for (const [key, { fallback, valid }] of Object.entries(PREFERENCES)) {
        this[key] = valid(stored[key]) ? stored[key] : fallback;
      }
      if (!Object.hasOwn(stored, 'toolbarButtons')) {
        this.toolbarButtons = stored.showHomeButton === false ? [] : ['home'];
        this.showHomeButton = this.toolbarButtons.includes('home');
      }
      this.toolbarButtons = TOOLBAR_BUTTONS.filter((id) => this.toolbarButtons.includes(id));
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Unable to restore Artemis appearance:', error.message);
    }
    this.applyNativeTheme();
    return this.snapshot();
  }

  async setGlassOpacity(value) {
    this.glassOpacity = normaliseGlassOpacity(value);
    await fs.writeFile(this.storePath, JSON.stringify(this.snapshot(), null, 2));
    this.notifyTabs();
    return this.snapshot();
  }

  async setTheme(value) {
    this.theme = normaliseTheme(value);
    this.applyNativeTheme();
    await this.persist();
    return this.snapshot();
  }

  async setSearchEngine(value) {
    this.searchEngine = normaliseSearchEngine(value);
    await this.persist();
    this.notifyTabs();
    return this.snapshot();
  }

  async setPreference(key, value) {
    if (!Object.hasOwn(PREFERENCES, key) || !PREFERENCES[key].valid(value)) return this.snapshot();
    if (key === 'toolbarButtons') {
      this.toolbarButtons = TOOLBAR_BUTTONS.filter((id) => value.includes(id));
      this.showHomeButton = this.toolbarButtons.includes('home');
    } else if (key === 'showHomeButton') {
      this.showHomeButton = value;
      const picked = new Set(this.toolbarButtons);
      if (value) picked.add('home');
      else picked.delete('home');
      this.toolbarButtons = TOOLBAR_BUTTONS.filter((id) => picked.has(id));
    } else {
      this[key] = value;
    }
    await this.persist();
    if (key === 'forceDarkPages') applyForceDarkToOpenPages();
    if (key === 'fontFamily') applyFontToOpenPages();
    for (const context of contexts) context.tabManager.layoutActiveTab();
    sendToAllWindows('appearance:changed', this.snapshot());
    this.notifyTabs();
    return this.snapshot();
  }

  applyNativeTheme() {
    nativeTheme.themeSource = this.theme;
    this.notifyTabs();
  }

  notifyTabs() {
    for (const tab of [...contexts].flatMap((context) => [...context.tabManager.tabs.values()])) {
      if (tab.isInternal && tab.view && !tab.view.webContents.isDestroyed()) {
        tab.view.webContents.send('appearance:changed', this.snapshot());
      }
    }
  }

  async persist() {
    await fs.writeFile(this.storePath, JSON.stringify(this.snapshot(), null, 2));
  }
}

const DESKTOP_PICTURES = '/System/Library/Desktop Pictures';
const THEME_IMAGE_TYPES = ['jpg', 'jpeg', 'png', 'heic', 'webp', 'gif', 'tiff', 'bmp'];
const WEB_STORE_THEMES_URL = 'https://chromewebstore.google.com/category/themes';
let desktopPictures = null;

const toHex = (channels) => `#${channels.map((channel) => Math.round(Math.min(255, Math.max(0, channel))).toString(16).padStart(2, '0')).join('')}`;

function manifestColor(value) {
  return Array.isArray(value) && value.length >= 3 && value.slice(0, 3).every(Number.isFinite) ? toHex(value.slice(0, 3)) : null;
}

/**
 * A frame color and light/dark verdict sampled from an image, the way Chrome tints from a
 * background. Photos lean towards "dark" so text over them is white, which reads on busier images.
 */
function imageTone(image) {
  const bitmap = image.resize({ width: 24, height: 24, quality: 'good' }).toBitmap();
  let red = 0, green = 0, blue = 0;
  const pixels = bitmap.length / 4;
  for (let index = 0; index < bitmap.length; index += 4) {
    blue += bitmap[index];
    green += bitmap[index + 1];
    red += bitmap[index + 2];
  }
  const average = [red / pixels, green / pixels, blue / pixels];
  const middle = (Math.max(...average) + Math.min(...average)) / 2;
  return {
    color: toHex(average.map((channel) => middle + (channel - middle) * 1.6)),
    dark: THEMES.luminance(toHex(average)) < 0.45
  };
}

/**
 * Decodes any image macOS understands (HEIC, WebP, TIFF…) into a downscaled JPEG with sips.
 * Quick Look thumbnails can't be used: for some formats they return a generic file icon.
 */
async function loadImage(filePath, { size = 2560 } = {}) {
  const output = path.join(app.getPath('temp'), `artemis-image-${crypto.randomUUID()}.jpg`);
  try {
    await execFileAsync('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '85', '-Z', String(size), filePath, '--out', output], { timeout: 20000 });
    const image = nativeImage.createFromPath(output);
    if (!image.isEmpty()) return image;
  } catch {
    // Fall back to Chromium's decoders below.
  } finally {
    await fs.rm(output, { force: true }).catch(() => {});
  }
  const image = nativeImage.createFromPath(filePath);
  if (image.isEmpty()) throw new Error('That file isn’t an image Artemis can read.');
  return image;
}

async function listDesktopPictures() {
  if (desktopPictures) return desktopPictures;
  let files = [];
  try {
    files = (await fs.readdir(DESKTOP_PICTURES)).filter((file) => !file.startsWith('.') && /\.(heic|jpe?g|png)$/i.test(file)).sort();
  } catch {
    // Not every Mac ships local desktop pictures.
  }
  const pictures = await Promise.all(files.map(async (file) => {
    try {
      const image = await loadImage(path.join(DESKTOP_PICTURES, file), { size: 360 });
      return { file, name: file.replace(/\.\w+$/, ''), thumbnail: image.toDataURL() };
    } catch {
      return null;
    }
  }));
  desktopPictures = pictures.filter(Boolean);
  return desktopPictures;
}

/**
 * A profile's theme: a frame color, an optional New Tab background, or a theme installed
 * from the Chrome Web Store. Images are re-encoded into the profile's `theme` folder, so
 * nothing from the original file or package is shown directly.
 */
class ThemeManager {
  constructor(profile) {
    this.profile = profile;
    this.directory = path.join(profile.directory, 'theme');
    this.storePath = path.join(profile.directory, 'theme.json');
    this.color = 'graphite';
    this.background = null;
    this.webStore = null;
    this.images = new Map();
  }

  static validColor(value) {
    return Object.hasOwn(THEMES.COLOR_PRESETS, value) || /^#[0-9a-f]{6}$/.test(String(value));
  }

  async restore({ fallbackColor } = {}) {
    try {
      const stored = JSON.parse(await fs.readFile(this.storePath, 'utf8'));
      this.color = ThemeManager.validColor(stored.color) ? stored.color : 'graphite';
      const background = stored.background;
      if (background?.kind === 'gallery' && THEMES.GALLERY.some((item) => item.id === background.id)) this.background = { kind: 'gallery', id: background.id };
      else if (background?.kind === 'image' && fsSync.existsSync(this.file('background.jpg'))) {
        this.background = { kind: 'image', source: background.source === 'macos' ? 'macos' : 'upload', name: String(background.name || '').slice(0, 80), dark: background.dark !== false };
      }
      if (stored.webStore && /^[a-p]{32}$/.test(stored.webStore.id)) this.webStore = stored.webStore;
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Unable to restore the Artemis theme:', error.message);
      else if (ThemeManager.validColor(fallbackColor)) this.color = fallbackColor;
    }
  }

  file(name) {
    return path.join(this.directory, name);
  }

  image(name, type) {
    if (!this.images.has(name)) {
      try {
        this.images.set(name, `data:${type};base64,${fsSync.readFileSync(this.file(name)).toString('base64')}`);
      } catch {
        this.images.set(name, null);
      }
    }
    return this.images.get(name);
  }

  snapshot() {
    const background = this.background?.kind === 'image'
      ? { ...this.background, image: this.image('background.jpg', 'image/jpeg') }
      : this.background;
    const webStore = this.webStore && {
      ...this.webStore,
      frameImage: this.webStore.frameImage ? this.image('frame.png', 'image/png') : null,
      ntpImage: this.webStore.ntpImage ? this.image('ntp.png', 'image/png') : null
    };
    return { color: this.color, colorHex: THEMES.colorHex(this.color), background, webStore };
  }

  async setColor(value) {
    if (!ThemeManager.validColor(value)) return this.snapshot();
    this.color = value;
    if (this.webStore) await this.clearWebStore();
    return this.save();
  }

  async setGallery(id) {
    const item = THEMES.GALLERY.find((entry) => entry.id === id);
    if (!item) return this.snapshot();
    this.background = { kind: 'gallery', id };
    this.color = item.color;
    if (this.webStore) await this.clearWebStore();
    return this.save();
  }

  async setImage(filePath, { source, name }) {
    const image = await loadImage(filePath);
    await fs.mkdir(this.directory, { recursive: true });
    await fs.writeFile(this.file('background.jpg'), image.toJPEG(84));
    this.images.delete('background.jpg');
    const tone = imageTone(image);
    this.background = { kind: 'image', source, name: String(name).slice(0, 80), dark: tone.dark };
    this.color = tone.color;
    if (this.webStore) await this.clearWebStore();
    return this.save();
  }

  async clearBackground() {
    this.background = null;
    return this.save();
  }

  async reset() {
    this.color = 'graphite';
    this.background = null;
    this.webStore = null;
    await fs.rm(this.directory, { recursive: true, force: true }).catch(() => {});
    this.images.clear();
    return this.save();
  }

  async clearWebStore() {
    this.webStore = null;
    await Promise.all(['frame.png', 'ntp.png'].map((name) => fs.rm(this.file(name), { force: true }).catch(() => {})));
    this.images.delete('frame.png');
    this.images.delete('ntp.png');
  }

  /** Reads a Chrome theme package (`manifest.theme`) and keeps only the parts Artemis can show. */
  async installWebStoreTheme(packagePath, manifest, { id, name }) {
    const { colors = {}, images = {}, properties = {} } = manifest.theme || {};
    await this.clearWebStore();
    await fs.mkdir(this.directory, { recursive: true });
    const copyImage = async (reference, output) => {
      const relative = typeof reference === 'string' ? reference : reference?.['100_percent'];
      if (typeof relative !== 'string') return null;
      const source = path.resolve(packagePath, relative);
      if (!source.startsWith(packagePath + path.sep)) return null;
      const image = nativeImage.createFromPath(source);
      if (image.isEmpty()) return null;
      await fs.writeFile(this.file(output), image.toPNG());
      return image;
    };
    const frameImage = await copyImage(images.theme_frame, 'frame.png');
    const ntpImage = await copyImage(images.theme_ntp_background, 'ntp.png');
    const frame = manifestColor(colors.frame) || (frameImage && imageTone(frameImage).color) || manifestColor(colors.toolbar) || THEMES.COLOR_PRESETS.graphite;
    const toolbar = manifestColor(colors.toolbar) || frame;
    const ntpColor = manifestColor(colors.ntp_background);
    const ntpText = manifestColor(colors.ntp_text);
    const ntpDark = ntpText ? !THEMES.isDarkColor(ntpText) : ntpImage ? imageTone(ntpImage).dark : ntpColor ? THEMES.isDarkColor(ntpColor) : true;
    const frameTone = frameImage ? imageTone(frameImage).dark : THEMES.isDarkColor(frame);
    this.webStore = {
      id,
      name: String(name).slice(0, 80),
      frame,
      toolbar,
      ntpColor,
      ntpDark,
      frameDark: frameTone,
      toolbarDark: THEMES.isDarkColor(toolbar),
      frameImage: Boolean(frameImage),
      ntpImage: Boolean(ntpImage),
      ntpAlignment: typeof properties.ntp_background_alignment === 'string' ? properties.ntp_background_alignment.toLowerCase() : 'center',
      ntpRepeat: typeof properties.ntp_background_repeat === 'string' ? properties.ntp_background_repeat.toLowerCase() : 'no-repeat'
    };
    this.color = toolbar;
    this.background = null;
    return this.save();
  }

  async save() {
    const { color, background, webStore } = this;
    await fs.writeFile(this.storePath, JSON.stringify({ color, background, webStore }, null, 2));
    return this.broadcast();
  }

  broadcast() {
    const snapshot = this.snapshot();
    for (const context of contextsForProfile(this.profile)) {
      context.window.webContents.send('theme:changed', snapshot);
      for (const tab of context.tabManager.tabs.values()) {
        if (tab.isInternal && tab.view && !tab.view.webContents.isDestroyed()) tab.view.webContents.send('theme:changed', snapshot);
      }
    }
    return snapshot;
  }
}

async function confirmThemeInstall(name) {
  const { response } = await showMessage({
    type: 'question',
    message: `Use the “${name}” theme?`,
    detail: `It replaces your current theme in this profile. You can change it back in Settings › Themes.`,
    buttons: ['Add Theme', 'Cancel'],
    defaultId: 0,
    cancelId: 1
  });
  return response === 0;
}

const SEARCH_ENGINE_NAMES = { google: 'Google', bing: 'Bing', ecosia: 'Ecosia', startpage: 'Startpage' };

function showPageContextMenu(tab, params) {
  const contents = tab.view?.webContents;
  if (!mainWindow || !contents || contents.isDestroyed()) return;
  const sections = [];
  const openInNewTab = (url) => tabManager?.createTab(url, { active: false, index: tabManager.indexOf(tab.id) + 1 });
  const httpURL = (url) => /^https?:/i.test(url || '');

  if (params.linkURL && isSafeBrowserURL(params.linkURL)) {
    sections.push([
      { label: 'Open Link in New Tab', click: () => openInNewTab(params.linkURL) },
      { label: 'Download Linked File', click: () => contents.downloadURL(params.linkURL) },
      { label: 'Copy Link Address', click: () => clipboard.writeText(params.linkURL) }
    ]);
  }
  if (params.mediaType === 'image' && params.srcURL) {
    sections.push([
      { label: 'Open Image in New Tab', enabled: httpURL(params.srcURL), click: () => openInNewTab(params.srcURL) },
      { label: 'Save Image As…', click: () => contents.downloadURL(params.srcURL) },
      { label: 'Copy Image', click: () => contents.copyImageAt(params.x, params.y) },
      { label: 'Copy Image Address', click: () => clipboard.writeText(params.srcURL) }
    ]);
  }
  if (params.mediaType === 'video') {
    const pictureInPicture = `(() => { const video = document.elementFromPoint(${params.x}, ${params.y})?.closest('video') || document.querySelector('video'); if (!video) return; document.pictureInPictureElement === video ? document.exitPictureInPicture() : video.requestPictureInPicture(); })()`;
    sections.push([
      { label: 'Picture in Picture', click: () => contents.executeJavaScript(pictureInPicture, true).catch(() => {}) },
      { label: 'Loop', type: 'checkbox', checked: Boolean(params.mediaFlags?.isLooping), click: () => contents.executeJavaScript(`(() => { const v = document.elementFromPoint(${params.x}, ${params.y})?.closest('video'); if (v) v.loop = !v.loop; })()`).catch(() => {}) },
      { label: 'Save Video As…', enabled: httpURL(params.srcURL), click: () => contents.downloadURL(params.srcURL) }
    ]);
  }
  if (params.isEditable) {
    const suggestions = (params.dictionarySuggestions || []).slice(0, 4).map((word) => ({ label: word, click: () => contents.replaceMisspelling(word) }));
    if (params.misspelledWord) {
      sections.push([
        ...(suggestions.length ? suggestions : [{ label: 'No Guesses Found', enabled: false }]),
        { label: 'Learn Spelling', click: () => contents.session.addWordToSpellCheckerDictionary(params.misspelledWord) }
      ]);
    }
    const flags = params.editFlags;
    sections.push([
      { label: 'Undo', enabled: flags.canUndo, click: () => contents.undo() },
      { label: 'Redo', enabled: flags.canRedo, click: () => contents.redo() }
    ], [
      { label: 'Cut', enabled: flags.canCut, click: () => contents.cut() },
      { label: 'Copy', enabled: flags.canCopy, click: () => contents.copy() },
      { label: 'Paste', enabled: flags.canPaste, click: () => contents.paste() },
      { label: 'Paste and Match Style', enabled: flags.canPaste, click: () => contents.pasteAndMatchStyle() },
      { label: 'Select All', enabled: flags.canSelectAll, click: () => contents.selectAll() }
    ]);
  } else if (params.selectionText.trim()) {
    const text = params.selectionText.trim().replace(/\s+/g, ' ');
    const engine = normaliseSearchEngine(appearanceManager?.searchEngine);
    sections.push([
      { label: 'Copy', click: () => contents.copy() },
      { label: `Search ${SEARCH_ENGINE_NAMES[engine]} for “${text.length > 28 ? `${text.slice(0, 27)}…` : text}”`, click: () => openInNewTab(SEARCH_ENGINE_URLS[engine] + encodeURIComponent(text)) }
    ]);
  }
  if (!sections.length) {
    const history = contents.navigationHistory;
    const bookmarked = Boolean(tab.url && bookmarkManager?.has(tab.url));
    sections.push([
      { label: 'Back', enabled: history.canGoBack(), click: () => history.goBack() },
      { label: 'Forward', enabled: history.canGoForward(), click: () => history.goForward() },
      { label: 'Reload', click: () => contents.reload() }
    ], [
      { label: bookmarked ? 'Remove Bookmark' : 'Bookmark This Page…', enabled: !tab.isInternal, click: () => toggleBookmarkForActiveTab() },
      { label: 'Copy Page Address', enabled: !tab.isInternal, click: () => clipboard.writeText(tab.url) },
      { label: 'Find…', enabled: !tab.isInternal, click: openFindBar },
      { label: 'Print…', enabled: !tab.isInternal, click: printActiveTab }
    ]);
  }
  const note = noteFromContextMenu(tab, params);
  if (note) sections.push([{ label: 'Add to Note', click: () => noteManager?.add(note) }]);
  sections.push([{ label: 'Inspect Element', click: () => contents.inspectElement(params.x, params.y) }]);
  const template = sections.flatMap((section, index) => (index ? [{ type: 'separator' }, ...section] : section));
  Menu.buildFromTemplate(template).popup({ window: mainWindow, frame: params.frame || undefined });
}

function showTabContextMenu(id) {
  const tab = tabManager?.tabs.get(id);
  if (!tab || !mainWindow) return;
  const contents = tab.view?.webContents;
  const ids = tabManager.idsInSpace(tab.spaceId);
  const index = ids.indexOf(id);
  const others = [...tabManager.tabs.values()].filter((other) => other.id !== id && !other.pinned && (other.spaceId || 'personal') === (tab.spaceId || 'personal'));
  const menu = Menu.buildFromTemplate([
    { label: 'New Tab to the Right', click: () => { if (controlPageOpen) closeControlPage(); tabManager.createTab(undefined, { index: tabManager.idsInSpace(tab.spaceId).indexOf(id) + 1, spaceId: tab.spaceId }); } },
    { type: 'separator' },
    { label: 'Reload', click: () => (tab.lazy ? tabManager.wake(tab) : contents.reload()) },
    { label: 'Duplicate', click: () => tabManager.duplicateTab(id) },
    { label: tab.pinned ? 'Unpin Tab' : 'Pin Tab', click: () => tabManager.togglePin(id) },
    { label: tabManager.splitId === id || (tabManager.activeTabId === id && tabManager.splitId) ? 'Close Split View' : 'Split View', click: () => tabManager.splitWith(id) },
    { label: contents?.isAudioMuted() ? 'Unmute Site' : 'Mute Site', click: () => tabManager.toggleMute(id) },
    { type: 'separator' },
    { label: 'Close Tab', click: () => closeActiveTab(id) },
    { label: 'Close Other Tabs', enabled: others.length > 0, click: () => tabManager.closeOtherTabs(id) },
    { label: 'Close Tabs to the Right', enabled: index < ids.length - 1, click: () => tabManager.closeTabsToRight(id) },
    { type: 'separator' },
    { label: 'Reopen Closed Tab', accelerator: 'CommandOrControl+Shift+T', enabled: tabManager.closedTabs.length > 0, click: () => tabManager.reopenClosedTab() }
  ]);
  const context = currentContext;
  if (context) context.sidebarHeld = true;
  menu.popup({ window: mainWindow, callback: () => { if (context) context.sidebarHeld = false; } });
}

function updateRepository() {
  try {
    const { repository } = require('../package.json');
    const value = typeof repository === 'string' ? repository : repository?.url || '';
    const match = value.match(/^(?:github:|git\+)?(?:https?:\/\/github\.com\/|git@github\.com:)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
    return match ? `${match[1]}/${match[2]}` : null;
  } catch {
    return null;
  }
}

function compareVersions(a, b) {
  const parse = (value) => {
    const [core, prerelease = ''] = String(value).replace(/^v/i, '').split('-', 2);
    return { parts: core.split('.').map((part) => Number.parseInt(part, 10) || 0), prerelease };
  };
  const left = parse(a);
  const right = parse(b);
  for (let index = 0; index < 3; index += 1) {
    const difference = (left.parts[index] || 0) - (right.parts[index] || 0);
    if (difference) return Math.sign(difference);
  }
  if (left.prerelease === right.prerelease) return 0;
  if (!left.prerelease) return 1;
  if (!right.prerelease) return -1;
  return left.prerelease.localeCompare(right.prerelease, undefined, { numeric: true });
}

/** Checks GitHub Releases for a newer build and installs the DMG into the running app. */
const PAUSE_UPDATE_DAYS = [0, 7, 14, 30, 60];

class UpdateManager {
  constructor() {
    this.repo = updateRepository();
    this.storePath = path.join(app.getPath('userData'), 'updates.json');
    this.state = { status: this.repo ? 'idle' : 'unconfigured', currentVersion: app.getVersion(), checkedAt: null, pausedUntil: null, pauseDays: 0 };
    this.checking = null;
    this.timer = null;
  }

  async restore() {
    try {
      const stored = JSON.parse(await fs.readFile(this.storePath, 'utf8'));
      if (typeof stored.checkedAt === 'string') this.state.checkedAt = stored.checkedAt;
      const until = Date.parse(stored.pausedUntil || '');
      if (PAUSE_UPDATE_DAYS.includes(stored.pauseDays) && until > Date.now()) {
        this.state.pauseDays = stored.pauseDays;
        this.state.pausedUntil = new Date(until).toISOString();
      }
    } catch {
      // Never checked before.
    }
  }

  paused() {
    return Date.parse(this.state.pausedUntil || '') > Date.now();
  }

  async persist() {
    const { checkedAt, pausedUntil, pauseDays } = this.state;
    await fs.writeFile(this.storePath, JSON.stringify({ checkedAt, pausedUntil, pauseDays })).catch(() => {});
  }

  snapshot() {
    return {
      ...this.state,
      repo: this.repo,
      releasesURL: this.repo ? `https://github.com/${this.repo}/releases` : null,
      issuesURL: this.repo ? `https://github.com/${this.repo}/issues/new` : null
    };
  }

  broadcast() {
    sendToAllWindows('updates:changed', this.snapshot());
  }

  set(changes) {
    this.state = { ...this.state, ...changes };
    this.broadcast();
  }

  check({ install = false } = {}) {
    if (!this.repo) return Promise.resolve(this.snapshot());
    this.checking ||= this.fetchLatest().finally(() => { this.checking = null; });
    return this.checking.then((snapshot) => {
      if (install && snapshot.status === 'available' && snapshot.downloadURL) return this.install();
      return snapshot;
    });
  }

  async fetchLatest() {
    this.set({ status: 'checking', error: null });
    try {
      const response = await net.fetch(`https://api.github.com/repos/${this.repo}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': `${APP_NAME}/${app.getVersion()}` }
      });
      const checkedAt = new Date().toISOString();
      if (response.status === 404) {
        this.set({ status: 'current', latestVersion: null, checkedAt, note: 'No releases have been published yet.' });
        await this.persist();
        return this.snapshot();
      }
      if (!response.ok) throw new Error(`GitHub responded with ${response.status}.`);
      const release = await response.json();
      const latestVersion = String(release.tag_name || '').replace(/^v/i, '');
      const dmg = (release.assets || []).find((asset) => asset.name?.endsWith(`-${process.arch}.dmg`))
        || (release.assets || []).find((asset) => asset.name?.endsWith('.dmg'));
      const newer = latestVersion && compareVersions(latestVersion, app.getVersion()) > 0;
      this.set({
        status: newer ? 'available' : 'current',
        latestVersion,
        releaseURL: release.html_url,
        downloadURL: dmg?.browser_download_url || null,
        publishedAt: release.published_at || null,
        checkedAt,
        note: null
      });
      await this.persist();
    } catch (error) {
      this.set({ status: 'error', error: error.message || 'Artemis couldn’t reach GitHub.' });
    }
    return this.snapshot();
  }

  /** Pauses automatic checks for a fixed stretch. 60 days is the longest, and 0 resumes them. */
  async pause(days) {
    const choice = Number(days);
    if (!PAUSE_UPDATE_DAYS.includes(choice)) return this.snapshot();
    this.state.pauseDays = choice;
    this.state.pausedUntil = choice ? new Date(Date.now() + choice * 24 * 60 * 60 * 1000).toISOString() : null;
    await this.persist();
    this.broadcast();
    return this.snapshot();
  }

  trustedReleaseURL(url) {
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'https:' && (parsed.hostname === 'github.com' || parsed.hostname.endsWith('.githubusercontent.com'));
    } catch {
      return false;
    }
  }

  installedAppPath() {
    if (!app.isPackaged || process.platform !== 'darwin') return null;
    const bundle = path.resolve(path.dirname(process.execPath), '../../..');
    return bundle.endsWith('.app') ? bundle : null;
  }

  async downloadDmg(url) {
    if (!this.trustedReleaseURL(url)) throw new Error('The update link is not from GitHub.');
    const response = await net.fetch(url, {
      headers: { 'User-Agent': `${APP_NAME}/${app.getVersion()}`, Accept: 'application/octet-stream' }
    });
    if (!response.ok) throw new Error(`The download failed (${response.status}).`);
    if (!this.trustedReleaseURL(response.url)) throw new Error('The update link is not from GitHub.');
    const total = Number(response.headers.get('content-length')) || 0;
    const dest = path.join(app.getPath('temp'), `Artemis-Browser-${this.state.latestVersion || 'update'}.dmg`);
    const file = fsSync.createWriteStream(dest);
    const reader = response.body.getReader();
    let received = 0;
    let lastBroadcast = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (!file.write(Buffer.from(value))) await new Promise((resolve) => file.once('drain', resolve));
      const now = Date.now();
      if (total && now - lastBroadcast > 200) {
        lastBroadcast = now;
        this.set({ status: 'downloading', progress: received / total });
      }
    }
    await new Promise((resolve, reject) => file.end((error) => (error ? reject(error) : resolve())));
    if (received < 1024 * 1024) {
      await fs.unlink(dest).catch(() => {});
      throw new Error('The downloaded update was incomplete.');
    }
    return dest;
  }

  stageInstall(dmgPath, appPath) {
    const scriptPath = path.join(app.getPath('temp'), 'artemis-install.sh');
    const logPath = path.join(app.getPath('userData'), 'update-install.log');
    const script = `#!/bin/bash
set -u
pid="$1"
dmg="$2"
dest="$3"
log="$4"
exec >>"$log" 2>&1
echo "update start $(date)"
while kill -0 "$pid" 2>/dev/null; do sleep 0.2; done
sleep 0.6
xattr -dr com.apple.quarantine "$dmg" || true
mount=$(mktemp -d /tmp/artemis-mount.XXXXXX)
if ! hdiutil attach "$dmg" -nobrowse -readonly -mountpoint "$mount"; then
  echo "attach failed"
  exit 1
fi
src="$mount/Artemis Browser.app"
if [ ! -d "$src" ]; then
  src=$(find "$mount" -maxdepth 3 -name 'Artemis Browser.app' -type d -print -quit)
fi
if [ ! -d "$src" ]; then
  echo "app missing"
  hdiutil detach "$mount" || true
  exit 1
fi
stage="\${dest}.next"
rm -rf "$stage"
if ! ditto "$src" "$stage"; then
  hdiutil detach "$mount" || true
  exit 1
fi
hdiutil detach "$mount" || true
rmdir "$mount" || true
backup="\${dest}.previous"
rm -rf "$backup"
if mv "$dest" "$backup" && mv "$stage" "$dest"; then
  rm -rf "$backup"
else
  echo "swap failed"
  if [ ! -d "$dest" ] && [ -d "$backup" ]; then mv "$backup" "$dest"; fi
  exit 1
fi
xattr -dr com.apple.quarantine "$dest" || true
rm -f "$dmg"
open "$dest"
`;
    fsSync.writeFileSync(scriptPath, script, { mode: 0o700 });
    const child = spawn('/bin/bash', [scriptPath, String(process.pid), dmgPath, appPath, logPath], {
      detached: true,
      stdio: 'ignore'
    });
    child.unref();
  }

  async install() {
    if (this.installing) return this.snapshot();
    if (this.state.status !== 'available' || !this.state.downloadURL) return this.snapshot();
    const appPath = this.installedAppPath();
    if (!appPath) {
      this.set({ status: 'available', error: 'Open the installed Artemis app to update it in place.' });
      return this.snapshot();
    }
    this.installing = true;
    try {
      this.set({ status: 'downloading', progress: 0, error: null });
      const dmgPath = await this.downloadDmg(this.state.downloadURL);
      this.set({ status: 'installing', progress: 1 });
      this.stageInstall(dmgPath, appPath);
      quitConfirmed = true;
      app.quit();
    } catch (error) {
      this.installing = false;
      this.set({ status: 'available', error: error.message || 'Artemis couldn’t install the update.' });
    }
    return this.snapshot();
  }

  scheduleAutomaticChecks() {
    clearInterval(this.timer);
    const checkIfDue = () => {
      if (this.state.pausedUntil && !this.paused()) {
        this.state.pausedUntil = null;
        this.state.pauseDays = 0;
        this.persist();
        this.broadcast();
      }
      if (!this.repo || !appearanceManager?.autoCheckUpdates || this.checking || this.paused()) return;
      const last = Date.parse(this.state.checkedAt || '') || 0;
      if (Date.now() - last > 24 * 60 * 60 * 1000) this.check();
    };
    setTimeout(checkIfDue, 8000);
    this.timer = setInterval(checkIfDue, 60 * 60 * 1000);
  }
}

function openTrustedURL(url) {
  if (onboardingOpen || !(/^https:\/\/github\.com\//.test(url) || /^https:\/\/achilleslinux\.github\.io\/Artemis-Browser\/?/.test(url))) return;
  if (controlPageOpen) closeControlPage();
  tabManager?.createTab(url);
}

/** Remembers the open tabs so "Continue where you left off" can reopen them. */
class SessionManager {
  constructor(directory = app.getPath('userData')) {
    this.storePath = path.join(directory, 'session.json');
    this.writer = new StoreWriter(this.storePath);
    this.pending = null;
    this.timer = null;
  }

  async read() {
    try {
      const stored = JSON.parse(await fs.readFile(this.storePath, 'utf8'));
      const tabs = (Array.isArray(stored.tabs) ? stored.tabs : [])
        .map((entry) => (typeof entry === 'string'
          ? { url: entry, pinned: false, spaceId: 'personal', title: '' }
          : {
            url: String(entry?.url || ''),
            pinned: entry?.pinned === true,
            spaceId: /^[a-z0-9-]{1,40}$/.test(entry?.spaceId) ? entry.spaceId : 'personal',
            title: cleanTitle(entry?.title)
          }))
        .filter(({ url }) => url === '' || /^https?:/i.test(url));
      if (!tabs.length) return null;
      const activeIndex = Number.isInteger(stored.activeIndex) && stored.activeIndex < tabs.length ? stored.activeIndex : 0;
      return { tabs, activeIndex };
    } catch {
      return null;
    }
  }

  /** Erases the saved tabs immediately (used when the browser lock is reset). */
  clear() {
    this.manager = null;
    this.pending = { tabs: [], activeIndex: 0 };
    this.flush();
  }

  // Called on every tab update; the payload is only built when it is about to be written.
  schedule(manager) {
    this.manager = manager;
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush({ sync: false }), 1000);
  }

  capture() {
    const manager = this.manager;
    if (!manager) return;
    this.manager = null;
    const tabs = [...manager.tabs.values()];
    this.pending = {
      tabs: tabs.map((tab) => {
        const saved = !tab.isInternal && /^https?:/i.test(tab.url);
        return {
          url: saved ? tab.url : '',
          title: saved && tab.title !== 'Loading…' ? cleanTitle(tab.title) : '',
          pinned: tab.pinned,
          spaceId: tab.spaceId || 'personal'
        };
      }),
      activeIndex: Math.max(0, tabs.findIndex((tab) => tab.id === manager.activeTabId))
    };
  }

  /** Writes in the background while running; quitting writes synchronously so nothing is lost. */
  flush({ sync = true } = {}) {
    clearTimeout(this.timer);
    this.timer = null;
    this.capture();
    const landing = sync && this.writer.busy;
    let payload = this.pending ? JSON.stringify(this.pending) : null;
    this.pending = null;
    if (payload === null) {
      // Nothing new, but a background write may not have landed yet: save it again now.
      if (!landing || !this.written) return;
      payload = this.written;
    } else if (payload === this.written && !landing) {
      // Most tab updates (titles, loading) leave the saved session unchanged.
      return;
    }
    this.written = payload;
    if (!sync) {
      this.writer.write(payload).catch((error) => {
        this.written = null;
        console.warn('Unable to save the Artemis session:', error.message);
      });
      return;
    }
    try {
      this.writer.writeSync(payload);
    } catch (error) {
      this.written = null;
      console.warn('Unable to save the Artemis session:', error.message);
    }
  }
}

/**
 * Enforces the cookie policy for website tabs and manages stored site data.
 * Electron has no built-in third-party cookie switch, so cookies are removed
 * from the network requests and responses that the policy blocks.
 */
class PrivacyManager {
  constructor(targetSession, directory = app.getPath('userData')) {
    this.session = targetSession;
    this.storePath = storeFile(directory, 'privacy.json');
    this.cookiePolicy = DEFAULT_COOKIE_POLICY;
    this.clearOnQuit = false;
    this.removeNewCookie = this.removeNewCookie.bind(this);
  }

  snapshot() {
    return { cookiePolicy: this.cookiePolicy, clearOnQuit: this.clearOnQuit };
  }

  async restore(inherited) {
    try {
      const stored = inherited || JSON.parse(await fs.readFile(this.storePath, 'utf8'));
      this.cookiePolicy = normaliseCookiePolicy(stored.cookiePolicy);
      this.clearOnQuit = stored.clearOnQuit === true;
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Unable to restore Artemis privacy settings:', error.message);
    }
    this.applyCookiePolicy();
    return this.snapshot();
  }

  async setCookiePolicy(value) {
    this.cookiePolicy = normaliseCookiePolicy(value);
    this.applyCookiePolicy();
    await this.persist();
    return this.snapshot();
  }

  async setClearOnQuit(value) {
    this.clearOnQuit = value === true;
    await this.persist();
    return this.snapshot();
  }

  applyCookiePolicy() {
    const { webRequest, cookies } = this.session;
    cookies.removeListener('changed', this.removeNewCookie);
    if (this.cookiePolicy === 'allow-all') {
      // Only hook requests when needed: these listeners are shared with extensions' webRequest use.
      webRequest.onBeforeSendHeaders(null);
      webRequest.onHeadersReceived(null);
      return;
    }
    const filter = { urls: ['http://*/*', 'https://*/*'] };
    webRequest.onBeforeSendHeaders(filter, (details, callback) => {
      callback(this.blocksCookies(details) ? { requestHeaders: withoutHeader(details.requestHeaders, 'cookie') } : {});
    });
    webRequest.onHeadersReceived(filter, (details, callback) => {
      callback(this.blocksCookies(details) ? { responseHeaders: withoutHeader(details.responseHeaders, 'set-cookie') } : {});
    });
    // Also catches cookies written by page scripts, which never pass through the network hooks.
    if (this.cookiePolicy === 'block-all') cookies.on('changed', this.removeNewCookie);
  }

  blocksCookies(details) {
    if (!details.webContents || !isTabContents(details.webContents)) return false;
    if (this.cookiePolicy === 'block-all') return true;
    if (details.resourceType === 'mainFrame') return false;
    return registrableSite(details.url) !== registrableSite(details.webContents.getURL());
  }

  removeNewCookie(_event, cookie, _cause, removed) {
    if (!removed) this.session.cookies.remove(cookieURL(cookie), cookie.name).catch(() => {});
  }

  async listSites() {
    const counts = new Map();
    for (const cookie of await this.session.cookies.get({})) {
      const site = registrableHost(cookieHost(cookie));
      counts.set(site, (counts.get(site) || 0) + 1);
    }
    return [...counts]
      .map(([site, cookies]) => ({ site, cookies }))
      .sort((a, b) => a.site.localeCompare(b.site));
  }

  async deleteSite(site) {
    const target = String(site || '');
    const cookies = (await this.session.cookies.get({})).filter((cookie) => registrableHost(cookieHost(cookie)) === target);
    await Promise.all(cookies.map((cookie) => this.session.cookies.remove(cookieURL(cookie), cookie.name)));
    const hosts = new Set([target, `www.${target}`, ...cookies.map(cookieHost)]);
    const origins = [...hosts].filter(Boolean).flatMap((host) => [`https://${host}`, `http://${host}`]);
    if (origins.length) await this.session.clearData({ dataTypes: SITE_DATA_TYPES, origins });
    return this.listSites();
  }

  async deleteAll() {
    const excludeOrigins = (extensionManager?.list() || []).map((extension) => `chrome-extension://${extension.id}`);
    await this.session.clearData({ dataTypes: SITE_DATA_TYPES, ...(excludeOrigins.length ? { excludeOrigins } : {}) });
    return this.listSites();
  }

  async persist() {
    if (this.storePath) await fs.writeFile(this.storePath, JSON.stringify(this.snapshot(), null, 2));
  }
}

function normaliseCookiePolicy(value) {
  return COOKIE_POLICIES.has(value) ? value : DEFAULT_COOKIE_POLICY;
}

function withoutHeader(headers, name) {
  return Object.fromEntries(Object.entries(headers || {}).filter(([key]) => key.toLowerCase() !== name));
}

function cookieHost(cookie) {
  return String(cookie.domain || '').replace(/^\./, '');
}

function cookieURL(cookie) {
  return `http${cookie.secure ? 's' : ''}://${cookieHost(cookie)}${cookie.path || '/'}`;
}

function registrableSite(url) {
  try {
    return registrableHost(new URL(url).hostname);
  } catch {
    return '';
  }
}

function registrableHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':')) return host;
  const labels = host.split('.');
  const sharedSecondLevel = labels.length > 2 && labels.at(-1).length === 2 && SHARED_SECOND_LEVEL_LABELS.has(labels.at(-2));
  return labels.slice(sharedSecondLevel ? -3 : -2).join('.');
}

/**
 * Browsing history, newest first. Writes are batched because pages navigate often.
 */
const ACTIVITY_RANGES = new Set(['day', 'month', 'half', 'year', 'life']);

function activityRangeStart(range) {
  const now = new Date();
  if (range === 'life') return 0;
  if (range === 'month') return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  if (range === 'half') return new Date(now.getFullYear(), now.getMonth() - 6, now.getDate()).getTime();
  if (range === 'year') return new Date(now.getFullYear(), 0, 1).getTime();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}

function websiteOf(url) {
  let host = '';
  try { host = new URL(url).hostname.replace(/\.$/, '').replace(/^www\./, '').toLowerCase(); } catch { return ''; }
  const parts = host.split('.').filter(Boolean);
  if (parts.length >= 3 && parts.at(-1).length === 2 && SHARED_SECOND_LEVEL_LABELS.has(parts.at(-2))) return parts.slice(-3).join('.');
  if (parts.length >= 2) return parts.slice(-2).join('.');
  return host;
}

function googleSuggestions(query) {
  const text = String(query || '').trim().slice(0, 200);
  if (text.length < 2) return Promise.resolve([]);
  const target = `https://suggestqueries.google.com/complete/search?client=firefox&q=${encodeURIComponent(text)}`;
  return new Promise((resolve) => {
    const request = https.get(target, {
      headers: { 'User-Agent': 'ArtemisBrowser/0.9.0', Accept: 'application/json' },
      timeout: 2500
    }, (response) => {
      if (response.statusCode !== 200) {
        response.resume();
        resolve([]);
        return;
      }
      const chunks = [];
      let size = 0;
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > 100000) {
          request.destroy();
          resolve([]);
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => {
        try {
          const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          const list = Array.isArray(payload?.[1]) ? payload[1] : [];
          resolve(list
            .filter((item) => typeof item === 'string' && item.trim())
            .slice(0, 6)
            .map((title) => ({ kind: 'search', title: title.trim().slice(0, 200), url: '', detail: 'Google' })));
        } catch {
          resolve([]);
        }
      });
    });
    request.on('error', () => resolve([]));
    request.on('timeout', () => {
      request.destroy();
      resolve([]);
    });
  });
}

class HistoryManager {
  constructor(directory = app.getPath('userData')) {
    this.storePath = storeFile(directory, 'history.json');
    this.writer = this.storePath ? new StoreWriter(this.storePath) : null;
    this.entries = [];
    this.saveTimer = null;
    // Suggestions run on every keystroke; parse each address's host once, not per search.
    this.hosts = new Map();
  }

  hostOf(url) {
    let host = this.hosts.get(url);
    if (host === undefined) {
      try { host = new URL(url).hostname.replace(/^www\./, '').toLowerCase(); } catch { host = null; }
      if (this.hosts.size > MAX_HISTORY_ENTRIES * 2) this.hosts.clear();
      this.hosts.set(url, host);
    }
    return host;
  }

  async restore() {
    if (!this.storePath) return;
    try {
      const stored = JSON.parse(await fs.readFile(this.storePath, 'utf8'));
      if (Array.isArray(stored)) {
        this.entries = stored
          .filter((entry) => entry && typeof entry.id === 'string' && isSafeBrowserURL(entry.url) && Number.isFinite(entry.visitedAt))
          .slice(0, MAX_HISTORY_ENTRIES);
      }
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Unable to restore Artemis history:', error.message);
    }
  }

  record(url, title = '') {
    if (!isSafeBrowserURL(url)) return null;
    const latest = this.entries[0];
    if (latest?.url === url && Date.now() - latest.visitedAt < 5000) return latest.id;
    const entry = { id: crypto.randomUUID(), url, title: cleanTitle(title) || url, visitedAt: Date.now() };
    this.entries.unshift(entry);
    if (this.entries.length > MAX_HISTORY_ENTRIES) this.entries.length = MAX_HISTORY_ENTRIES;
    this.changed();
    return entry.id;
  }

  updateTitle(id, title) {
    const entry = id && this.entries.find((candidate) => candidate.id === id);
    const cleaned = cleanTitle(title);
    if (!entry || !cleaned || entry.title === cleaned) return;
    entry.title = cleaned;
    this.changed();
  }

  suggest(query) {
    const needle = String(query || '').trim().toLowerCase().slice(0, 200);
    if (!needle) return [];
    const hits = new Map();
    for (let index = 0; index < this.entries.length; index += 1) {
      const entry = this.entries[index];
      const title = entry.title || '';
      const url = entry.url || '';
      const host = this.hostOf(url);
      if (host === null) continue;
      const titleText = title.toLowerCase();
      const urlText = url.toLowerCase();
      if (!titleText.includes(needle) && !host.includes(needle) && !urlText.includes(needle)) continue;
      const rank = host.startsWith(needle) ? 80 : titleText.startsWith(needle) ? 60 : host.includes(needle) ? 40 : titleText.includes(needle) ? 30 : 12;
      const recency = Math.max(0, 24 - index / 25);
      const existing = hits.get(url);
      if (existing) {
        existing.score += 4;
        if (entry.visitedAt > existing.visitedAt) {
          existing.visitedAt = entry.visitedAt;
          existing.title = title;
        }
      } else if (hits.size < 40) {
        hits.set(url, { title, url, detail: host, score: rank + recency, visitedAt: entry.visitedAt });
      }
    }
    return [...hits.values()]
      .sort((a, b) => b.score - a.score || b.visitedAt - a.visitedAt)
      .slice(0, 6)
      .map(({ title, url, detail }) => ({ kind: 'history', title, url, detail }));
  }

  activity(range) {
    const start = activityRangeStart(range);
    const counts = new Map();
    let total = 0;
    for (const entry of this.entries) {
      if (start && entry.visitedAt < start) continue;
      const site = websiteOf(entry.url);
      if (!site) continue;
      counts.set(site, (counts.get(site) || 0) + 1);
      total += 1;
    }
    const sites = [...counts.entries()]
      .map(([site, visits]) => ({ site, visits }))
      .sort((a, b) => b.visits - a.visits || a.site.localeCompare(b.site))
      .slice(0, 12);
    const max = sites[0]?.visits || 1;
    return {
      range: ACTIVITY_RANGES.has(range) ? range : 'day',
      total,
      siteCount: counts.size,
      sites: sites.map((site) => ({ ...site, share: site.visits / max }))
    };
  }

  list(query = '') {
    const needle = String(query || '').trim().toLowerCase();
    const matches = needle
      ? this.entries.filter((entry) => entry.title.toLowerCase().includes(needle) || entry.url.toLowerCase().includes(needle))
      : this.entries;
    return matches.slice(0, 500);
  }

  remove(id) {
    this.entries = this.entries.filter((entry) => entry.id !== id);
    this.changed();
  }

  clear() {
    this.entries = [];
    this.changed();
  }

  changed() {
    notifyLibrary('history');
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush({ sync: false }), 800);
  }

  /** Saves in the background while browsing; quitting saves synchronously. */
  flush({ sync = true } = {}) {
    const pending = Boolean(this.saveTimer);
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.writer || (!pending && !(sync && this.writer.busy))) return;
    const payload = JSON.stringify(this.entries);
    if (!sync) {
      this.writer.write(payload).catch((error) => console.warn('Unable to save Artemis history:', error.message));
      return;
    }
    try {
      this.writer.writeSync(payload);
    } catch (error) {
      console.warn('Unable to save Artemis history:', error.message);
    }
  }
}

/**
 * Saves downloads straight to ~/Downloads (like Chrome), tracks their progress and
 * keeps a short list of past downloads.
 */
class DownloadManager {
  constructor(targetSession, directory = app.getPath('userData')) {
    this.session = targetSession;
    this.storePath = storeFile(directory, 'downloads.json');
    this.profile = null;
    this.records = [];
    this.live = new Map();
    this.notifyTimer = null;
    this.saveTimer = null;
  }

  async restore() {
    try {
      if (!this.storePath) throw Object.assign(new Error('In memory'), { code: 'ENOENT' });
      const stored = JSON.parse(await fs.readFile(this.storePath, 'utf8'));
      if (Array.isArray(stored)) {
        this.records = stored
          .filter((record) => record && typeof record.id === 'string' && typeof record.path === 'string')
          .map((record) => (record.state === 'progressing' ? { ...record, state: 'interrupted', paused: false } : record))
          .slice(0, MAX_DOWNLOADS);
      }
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Unable to restore Artemis downloads:', error.message);
    }
    this.session.on('will-download', (_event, item) => this.track(item));
  }

  track(item) {
    const savePath = this.availablePath(item.getFilename());
    item.setSavePath(savePath);
    const record = {
      id: crypto.randomUUID(),
      filename: path.basename(savePath),
      url: item.getURL(),
      path: savePath,
      totalBytes: item.getTotalBytes(),
      receivedBytes: 0,
      bytesPerSecond: 0,
      state: 'progressing',
      paused: false,
      startedAt: Date.now()
    };
    let sample = { at: Date.now(), bytes: 0 };
    this.records.unshift(record);
    if (this.records.length > MAX_DOWNLOADS) this.records.length = MAX_DOWNLOADS;
    this.live.set(record.id, item);

    item.on('updated', (_event, state) => {
      const now = Date.now();
      record.receivedBytes = item.getReceivedBytes();
      record.totalBytes = item.getTotalBytes();
      record.paused = item.isPaused();
      record.state = state === 'interrupted' ? 'interrupted' : 'progressing';
      if (now - sample.at >= 500) {
        const instant = ((record.receivedBytes - sample.bytes) * 1000) / (now - sample.at);
        record.bytesPerSecond = record.bytesPerSecond ? record.bytesPerSecond * .6 + instant * .4 : instant;
        sample = { at: now, bytes: record.receivedBytes };
      }
      this.changed();
    });
    item.once('done', (_event, state) => {
      record.state = state;
      record.paused = false;
      record.bytesPerSecond = 0;
      record.receivedBytes = item.getReceivedBytes();
      this.live.delete(record.id);
      if (state === 'completed' && process.platform === 'darwin') app.dock?.downloadFinished(savePath);
      this.changed();
    });
    this.changed();
    sendToProfileWindows(this.profile, 'downloads:started');
  }

  availablePath(filename) {
    const directory = app.getPath('downloads');
    const safeName = path.basename(String(filename || '')).replace(/[\u0000-\u001f/:]/g, '_').replace(/^\.+/, '') || 'download';
    const extension = path.extname(safeName);
    const stem = safeName.slice(0, safeName.length - extension.length) || 'download';
    const inUse = new Set([...this.live.keys()].map((id) => this.records.find((record) => record.id === id)?.path));
    for (let index = 0; ; index += 1) {
      const candidate = path.join(directory, index ? `${stem} (${index})${extension}` : safeName);
      if (!inUse.has(candidate) && !fsSync.existsSync(candidate)) return candidate;
    }
  }

  list() {
    return this.records.map((record) => ({
      ...record,
      exists: record.state === 'completed' && fsSync.existsSync(record.path)
    }));
  }

  summary() {
    const active = this.records.filter((record) => record.state === 'progressing');
    const total = active.reduce((sum, record) => sum + (record.totalBytes || 0), 0);
    const received = active.reduce((sum, record) => sum + (record.receivedBytes || 0), 0);
    return { count: this.records.length, active: active.length, progress: total ? received / total : -1 };
  }

  async act(id, action) {
    const record = this.records.find((candidate) => candidate.id === id);
    if (!record) return;
    const item = this.live.get(id);
    if (action === 'pause' && item && !item.isPaused()) item.pause();
    else if (action === 'resume' && item?.canResume()) item.resume();
    else if (action === 'cancel') item?.cancel();
    else if (action === 'open' && record.state === 'completed' && fsSync.existsSync(record.path)) {
      const error = await shell.openPath(record.path);
      if (error) await showMessage({ type: 'warning', message: `Couldn’t open “${record.filename}”.`, detail: error });
    } else if (action === 'show' && fsSync.existsSync(record.path)) shell.showItemInFolder(record.path);
    else if (action === 'retry' && isSafeBrowserURL(record.url) && !item) {
      this.records = this.records.filter((candidate) => candidate !== record);
      this.session.downloadURL(record.url);
    } else if (action === 'remove') {
      item?.cancel();
      this.records = this.records.filter((candidate) => candidate !== record);
    }
    this.changed();
  }

  clear() {
    this.records = this.records.filter((record) => this.live.has(record.id));
    this.changed();
  }

  noteSaved(filePath, url) {
    let size = 0;
    try { size = fsSync.statSync(filePath).size; } catch { size = 0; }
    this.records.unshift({
      id: crypto.randomUUID(),
      filename: path.basename(filePath),
      url: url || pathToFileURL(filePath).toString(),
      path: filePath,
      totalBytes: size,
      receivedBytes: size,
      bytesPerSecond: 0,
      state: 'completed',
      paused: false,
      startedAt: Date.now()
    });
    if (this.records.length > MAX_DOWNLOADS) this.records.length = MAX_DOWNLOADS;
    if (process.platform === 'darwin') app.dock?.downloadFinished(filePath);
    this.changed();
  }

  changed() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 1000);
    if (this.notifyTimer) return;
    this.notifyTimer = setTimeout(() => {
      this.notifyTimer = null;
      const summary = this.summary();
      for (const context of contextsForProfile(this.profile)) {
        context.window.setProgressBar(summary.active ? Math.max(summary.progress, 0) : -1);
      }
      sendToProfileWindows(this.profile, 'downloads:changed', summary);
      notifyLibrary('downloads');
    }, 200);
  }

  flush() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.storePath) return;
    try {
      fsSync.writeFileSync(this.storePath, JSON.stringify(this.records.map(({ bytesPerSecond, ...record }) => record)));
    } catch (error) {
      console.warn('Unable to save Artemis downloads:', error.message);
    }
  }
}

class BookmarkManager {
  constructor(directory = app.getPath('userData')) {
    this.storePath = path.join(directory, 'bookmarks.json');
    this.bookmarks = [];
    this.writeQueue = Promise.resolve();
  }

  async restore() {
    try {
      const stored = JSON.parse(await fs.readFile(this.storePath, 'utf8'));
      if (Array.isArray(stored)) {
        this.bookmarks = stored.filter((bookmark) => bookmark && typeof bookmark.id === 'string' && isSafeBrowserURL(bookmark.url));
      }
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Unable to restore Artemis bookmarks:', error.message);
    }
  }

  // Asked for every tab on every tab update. Every change either replaces the array or
  // changes its length, so that is enough to know when the set of addresses is stale.
  has(url) {
    if (this.urlIndex?.source !== this.bookmarks || this.urlIndex.length !== this.bookmarks.length) {
      this.urlIndex = { source: this.bookmarks, length: this.bookmarks.length, urls: new Set(this.bookmarks.map((bookmark) => bookmark.url)) };
    }
    return this.urlIndex.urls.has(url);
  }

  list(query = '') {
    const needle = String(query || '').trim().toLowerCase();
    if (!needle) return this.bookmarks;
    return this.bookmarks.filter((bookmark) => bookmark.title.toLowerCase().includes(needle) || bookmark.url.toLowerCase().includes(needle));
  }

  async toggle(url, title) {
    if (!isSafeBrowserURL(url)) return false;
    if (this.has(url)) {
      this.bookmarks = this.bookmarks.filter((bookmark) => bookmark.url !== url);
      await this.changed();
      return false;
    }
    this.bookmarks.unshift({ id: crypto.randomUUID(), url, title: cleanTitle(title) || url, createdAt: Date.now() });
    await this.changed();
    return true;
  }

  async rename(id, title) {
    const bookmark = this.bookmarks.find((candidate) => candidate.id === id);
    const cleaned = cleanTitle(title);
    if (!bookmark || !cleaned) return;
    bookmark.title = cleaned;
    await this.changed();
  }

  async remove(id) {
    this.bookmarks = this.bookmarks.filter((bookmark) => bookmark.id !== id);
    await this.changed();
  }

  async clear() {
    this.bookmarks = [];
    await this.changed();
  }

  async importFile(filePath) {
    const html = await fs.readFile(filePath, 'utf8');
    const known = new Set(this.bookmarks.map((bookmark) => bookmark.url));
    let added = 0;
    for (const match of html.matchAll(/<a\s[^>]*href\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
      const url = decodeHTML(match[1]);
      if (!isSafeBrowserURL(url) || known.has(url)) continue;
      const addDate = Number(/add_date\s*=\s*"(\d+)"/i.exec(match[0])?.[1]);
      known.add(url);
      this.bookmarks.push({
        id: crypto.randomUUID(),
        url,
        title: cleanTitle(decodeHTML(match[2].replace(/<[^>]*>/g, ''))) || url,
        createdAt: Number.isFinite(addDate) && addDate > 0 ? addDate * 1000 : Date.now()
      });
      added += 1;
    }
    if (added) await this.changed();
    return added;
  }

  async exportFile(filePath) {
    const rows = this.bookmarks.map((bookmark) => (
      `    <DT><A HREF="${encodeHTML(bookmark.url)}" ADD_DATE="${Math.floor(bookmark.createdAt / 1000)}">${encodeHTML(bookmark.title)}</A>`
    ));
    // The Netscape bookmark format that Chrome, Safari and Firefox all import.
    const html = [
      '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
      '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
      '<TITLE>Bookmarks</TITLE>',
      '<H1>Bookmarks</H1>',
      '<DL><p>',
      `  <DT><H3>${APP_NAME}</H3>`,
      '  <DL><p>',
      ...rows,
      '  </DL><p>',
      '</DL><p>',
      ''
    ].join('\n');
    await fs.writeFile(filePath, html);
    return this.bookmarks.length;
  }

  async changed() {
    notifyLibrary('bookmarks');
    for (const context of contexts) context.tabManager?.emitState();
    const payload = JSON.stringify(this.bookmarks, null, 2);
    this.writeQueue = this.writeQueue.then(() => fs.writeFile(this.storePath, payload));
    return this.writeQueue;
  }
}

const NOTE_KINDS = new Set(['selection', 'link', 'image', 'video', 'page']);

function noteText(value, limit = 4000) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, limit);
}

/** Turns a page right-click into the most specific thing that can be kept. */
function noteFromContextMenu(tab, params) {
  const pageURL = !tab.isInternal && isSafeBrowserURL(tab.url) ? tab.url : '';
  const pageTitle = cleanTitle(tab.title);
  const selection = noteText(params.selectionText);
  if (selection) return { kind: 'selection', text: selection, url: pageURL, pageURL, pageTitle };
  if (params.linkURL && isSafeBrowserURL(params.linkURL)) {
    return { kind: 'link', text: noteText(params.linkText) || params.linkURL, url: params.linkURL, pageURL, pageTitle };
  }
  if (params.mediaType === 'image' && isSafeBrowserURL(params.srcURL)) {
    return { kind: 'image', text: pageTitle || 'Image', url: params.srcURL, pageURL, pageTitle };
  }
  if (params.mediaType === 'video' && isSafeBrowserURL(params.srcURL)) {
    return { kind: 'video', text: pageTitle || 'Video', url: params.srcURL, pageURL, pageTitle };
  }
  if (pageURL) return { kind: 'page', text: pageTitle || pageURL, url: pageURL, pageURL, pageTitle };
  return null;
}

class NoteManager {
  constructor(directory) {
    this.storePath = directory ? path.join(directory, 'notes.json') : null;
    this.notes = [];
    this.writeQueue = Promise.resolve();
  }

  async restore() {
    if (!this.storePath) return;
    try {
      const stored = JSON.parse(await fs.readFile(this.storePath, 'utf8'));
      if (Array.isArray(stored)) this.notes = stored.map(normaliseStoredNote).filter(Boolean);
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Unable to restore Artemis notes:', error.message);
    }
  }

  list(query = '') {
    const needle = String(query || '').trim().toLowerCase();
    if (!needle) return this.notes;
    return this.notes.filter((note) => [note.text, note.url, note.pageURL, note.pageTitle].some((value) => value.toLowerCase().includes(needle)));
  }

  async add(note) {
    const cleaned = normaliseStoredNote({ ...note, id: crypto.randomUUID(), createdAt: Date.now() });
    if (!cleaned) return false;
    this.notes.unshift(cleaned);
    if (this.notes.length > 500) this.notes.length = 500;
    await this.changed();
    return true;
  }

  async remove(id) {
    const next = this.notes.filter((note) => note.id !== id);
    if (next.length === this.notes.length) return;
    this.notes = next;
    await this.changed();
  }

  async changed() {
    notifyLibrary('notes');
    sendMenuState();
    if (!this.storePath) return;
    const payload = JSON.stringify(this.notes, null, 2);
    this.writeQueue = this.writeQueue.then(() => fs.writeFile(this.storePath, payload));
    return this.writeQueue;
  }
}

function normaliseStoredNote(value) {
  const kind = NOTE_KINDS.has(value?.kind) ? value.kind : null;
  const text = noteText(value?.text);
  const url = isSafeBrowserURL(value?.url) ? value.url : '';
  const pageURL = isSafeBrowserURL(value?.pageURL) ? value.pageURL : '';
  if (!kind || !text) return null;
  return {
    id: typeof value.id === 'string' && value.id ? value.id : crypto.randomUUID(),
    kind,
    text,
    url: url || pageURL,
    pageURL: pageURL || url,
    pageTitle: cleanTitle(value?.pageTitle),
    createdAt: Number.isFinite(value?.createdAt) ? value.createdAt : Date.now()
  };
}

function encodeHTML(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function decodeHTML(value) {
  return String(value)
    .replace(/&#(\d+);/g, (_match, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_match, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function cleanTitle(title) {
  return String(title || '').replace(/\s+/g, ' ').trim().slice(0, 300);
}

function notifyLibrary(kind) {
  sendToAllWindows('library:changed', kind);
}

/**
 * Keeps speed dials and a compact, local-only list of frequently visited sites.
 * No visit data leaves the browser; it is only used to render Artemis's new tab.
 */
class StartPageManager {
  constructor(directory = app.getPath('userData')) {
    this.storePath = path.join(directory, 'start-page.json');
    this.speedDials = [
      { name: 'Google', url: 'https://www.google.com/' },
      { name: 'YouTube', url: 'https://www.youtube.com/' },
      { name: 'GitHub', url: 'https://github.com/' },
      { name: 'Wikipedia', url: 'https://www.wikipedia.org/' }
    ];
    this.visits = [];
    this.writeQueue = Promise.resolve();
  }

  async restore() {
    try {
      const stored = JSON.parse(await fs.readFile(this.storePath, 'utf8'));
      let shouldPersist = false;
      if (Array.isArray(stored?.speedDials) && stored.speedDials.length) {
        const normalisedDials = stored.speedDials.map(normaliseSpeedDial).filter(Boolean);
        this.speedDials = normalisedDials.slice(0, MAX_SPEED_DIALS);
        shouldPersist = normalisedDials.length !== stored.speedDials.length
          || normalisedDials.length !== this.speedDials.length;
      }
      if (Array.isArray(stored?.visits)) {
        this.visits = stored.visits.map(normaliseVisit).filter(Boolean).slice(0, 80);
      }
      if (shouldPersist) await this.persist();
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Unable to restore Artemis start page:', error.message);
    }
  }

  snapshot() {
    return {
      speedDials: this.speedDials,
      maxSpeedDials: MAX_SPEED_DIALS,
      canAddSpeedDial: this.speedDials.length < MAX_SPEED_DIALS,
      frequentlyVisited: [...this.visits]
        .sort((left, right) => right.lastVisited - left.lastVisited || right.count - left.count)
        .slice(0, MAX_RECENT_SITES)
    };
  }

  async addSpeedDial(dial) {
    const normalised = normaliseSpeedDial(dial);
    if (!normalised) throw new Error('Enter a valid website address for the speed dial.');
    if (this.speedDials.some((entry) => entry.url === normalised.url)) {
      throw new Error('That site is already in your speed dials.');
    }
    if (this.speedDials.length >= MAX_SPEED_DIALS) {
      throw new Error(`Speed dials are limited to ${MAX_SPEED_DIALS}.`);
    }
    this.speedDials = [...this.speedDials, normalised];
    await this.persist();
    return this.snapshot();
  }

  async recordVisit(url, title) {
    const normalised = normaliseVisit({ url, title, count: 1, lastVisited: Date.now() });
    if (!normalised) return;
    const existing = this.visits.find((entry) => entry.url === normalised.url);
    if (existing) {
      existing.count += 1;
      existing.lastVisited = Date.now();
      if (normalised.title && normalised.title !== 'Loading…') existing.title = normalised.title;
    } else {
      this.visits = [normalised, ...this.visits].slice(0, 80);
    }
    await this.persist();
  }

  async clearVisits() {
    this.visits = [];
    await this.persist();
  }

  async persist() {
    const payload = JSON.stringify({ speedDials: this.speedDials, visits: this.visits }, null, 2);
    this.writeQueue = this.writeQueue.then(() => fs.writeFile(this.storePath, payload));
    return this.writeQueue;
  }
}

function normaliseTheme(value) {
  return ['light', 'dark', 'system'].includes(value) ? value : DEFAULT_THEME;
}

function normaliseSearchEngine(value) {
  return Object.hasOwn(SEARCH_ENGINE_URLS, value) ? value : DEFAULT_SEARCH_ENGINE;
}

function contentInsets(win) {
  const bounds = win && !win.isDestroyed() ? win.getContentBounds() : { width: 1280, height: 800 };
  const stored = appearanceManager?.tabLayout || 'horizontal';
  const vertical = stored === 'vertical' || (stored === 'automatic' && bounds.height > bounds.width * 0.92);
  const addressBottom = appearanceManager?.addressBar === 'bottom';
  const bookmarks = appearanceManager?.showBookmarksBar ? BOOKMARKS_BAR_HEIGHT : 0;
  const find = findBarOpen ? FIND_BAR_HEIGHT : 0;
  const autoHide = appearanceManager?.autoHideVerticalTabs === true;
  const revealed = contextForWindow(win)?.verticalTabsRevealed === true;
  // An auto-hidden sidebar keeps the page's size fixed and slides it over by `shift` instead.
  const left = !vertical ? 0 : autoHide ? VERTICAL_TAB_EDGE : VERTICAL_SIDEBAR_WIDTH;
  const shift = vertical && autoHide && revealed ? SIDEBAR_SHIFT : 0;
  if (addressBottom) {
    const toolbar = vertical ? VERTICAL_TOOLBAR_HEIGHT : HORIZONTAL_TOOLBAR_HEIGHT;
    return { top: (vertical ? 0 : TAB_STRIP_HEIGHT) + bookmarks + find, bottom: toolbar, left, shift };
  }
  const top = (vertical ? VERTICAL_TOOLBAR_HEIGHT : APP_CHROME_HEIGHT) + bookmarks + find;
  return { top, bottom: 0, left, shift };
}

function normalisePaneColor(value) {
  return PANE_COLORS.has(value) ? value : DEFAULT_PANE_COLOR;
}

function normaliseSpeedDial(value) {
  if (!value || typeof value !== 'object') return null;
  const rawURL = String(value.url || '').trim();
  if (!rawURL) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(rawURL) ? rawURL : `https://${rawURL}`);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    const name = String(value.name || url.hostname.replace(/^www\./, '')).trim().slice(0, 42);
    return { name: name || url.hostname, url: url.toString() };
  } catch {
    return null;
  }
}

function normaliseVisit(value) {
  if (!value || typeof value !== 'object') return null;
  try {
    const parsed = new URL(String(value.url || ''));
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    return {
      url: `${parsed.protocol}//${parsed.host}/`,
      title: String(value.title || parsed.hostname.replace(/^www\./, '')).trim().slice(0, 80),
      host: parsed.hostname.replace(/^www\./, ''),
      count: Math.max(1, Number(value.count) || 1),
      lastVisited: Math.max(0, Number(value.lastVisited) || Date.now())
    };
  } catch {
    return null;
  }
}

/**
 * Supplies a blurred wallpaper source only to Artemis's trusted local pages.
 * The thumbnail limits memory use while preserving enough detail for a soft,
 * refracted background. A gradient remains available if macOS does not expose
 * the current desktop image (for example, a managed desktop configuration).
 */
class WallpaperManager {
  constructor() {
    this.dataURL = null;
    this.loading = null;
  }

  async getDataURL() {
    if (this.dataURL) return this.dataURL;
    if (!this.loading) this.loading = this.loadDataURL();
    return this.loading;
  }

  async loadDataURL() {
    try {
      const { stdout } = await execFileAsync('/usr/bin/osascript', ['-e', WALLPAPER_SCRIPT], { timeout: 2500 });
      const wallpaperPath = stdout.trim();
      if (!wallpaperPath || !fsSync.existsSync(wallpaperPath)) return null;

      const thumbnail = await nativeImage.createThumbnailFromPath(wallpaperPath, { width: 1920, height: 1200 });
      if (thumbnail.isEmpty()) return null;
      this.dataURL = thumbnail.toDataURL();
      return this.dataURL;
    } catch (error) {
      console.warn('Unable to load the macOS wallpaper for Artemis:', error.message);
      return null;
    }
  }
}

/** One freely licensed Commons photo per local day, cached so Home does not download it again. */
class DailyWallpaper {
  constructor() {
    this.directory = path.join(app.getPath('userData'), 'Daily');
    this.metaPath = path.join(this.directory, 'wallpaper.json');
    this.imagePath = path.join(this.directory, 'wallpaper.jpg');
    this.memory = null;
    this.loading = null;
    this.failedUntil = 0;
  }

  day() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  present(record, image) {
    return {
      enabled: true,
      day: record.day,
      title: record.title || '',
      credit: record.credit || '',
      license: record.license || '',
      page: record.page || '',
      image: `data:image/jpeg;base64,${image.toString('base64')}`
    };
  }

  async readCache(day) {
    const meta = JSON.parse(await fs.readFile(this.metaPath, 'utf8'));
    if (meta?.day !== day || typeof meta.page !== 'string' || !meta.page.startsWith('https://commons.wikimedia.org/')) return null;
    const image = await fs.readFile(this.imagePath);
    if (!image.length) return null;
    return this.present(meta, image);
  }

  async snapshot() {
    if (appearanceManager?.dailyWallpaper === false) return { enabled: false };
    const day = this.day();
    if (this.memory?.day === day && (this.memory.image || this.failedUntil > Date.now())) return this.memory;
    if (!this.loading) {
      this.loading = this.load(day).finally(() => {
        this.loading = null;
      });
    }
    return this.loading;
  }

  async load(day) {
    try {
      const cached = await this.readCache(day);
      if (cached) {
        this.memory = cached;
        return cached;
      }
    } catch {
      // The day's picture has not been saved yet.
    }
    try {
      const picture = await pictureOfTheDay(day);
      const source = nativeImage.createFromBuffer(picture.buffer);
      if (source.isEmpty()) throw new Error('Picture of the day could not be decoded.');
      const fitted = source.getSize().width > 1600 ? source.resize({ width: 1600 }) : source;
      const jpeg = fitted.toJPEG(78);
      const record = {
        day,
        title: picture.title,
        credit: picture.credit,
        license: picture.license,
        page: picture.page
      };
      await fs.mkdir(this.directory, { recursive: true });
      await fs.writeFile(this.imagePath, jpeg);
      await fs.writeFile(this.metaPath, JSON.stringify(record));
      this.memory = this.present(record, jpeg);
      return this.memory;
    } catch (error) {
      console.warn('Unable to load the daily Home photo:', error.message);
      this.failedUntil = Date.now() + 10 * 60 * 1000;
      try {
        const meta = JSON.parse(await fs.readFile(this.metaPath, 'utf8'));
        const image = await fs.readFile(this.imagePath);
        if (image.length && meta?.page?.startsWith('https://commons.wikimedia.org/')) {
          const shown = this.present(meta, image);
          shown.day = day;
          this.memory = shown;
          return shown;
        }
      } catch {
        // No earlier photo to show.
      }
      this.memory = { enabled: true, image: null, day };
      return this.memory;
    }
  }
}

// Websites assume Chromium's default white canvas; only the Home page is see-through.
function applyTabBackground(tab) {
  tab.view?.setBackgroundColor(tab.isInternal ? '#00000000' : '#ffffff');
}

function normaliseGlassOpacity(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return DEFAULT_GLASS_OPACITY;
  return Math.round(Math.min(GLASS_OPACITY_MAX, Math.max(GLASS_OPACITY_MIN, number)));
}

let mainWindow;
let tabManager;
let extensionManager;
let appearanceManager;
let sessionManager;
let updateManager;
let wallpaperManager;
let dailyWallpaper;
let startPageManager;
let privacyManager;
let historyManager;
let downloadManager;
let bookmarkManager;
let noteManager;
let findBarOpen = false;
let findQuery = '';
let menuWindow;
let menuHiddenAt = 0;
let menuAnchor = null;
let controlPageOpen = false;
let onboardingOpen = false;
let profileStore;
let lockManager;
const adBlocker = new AdBlocker(() => app.getPath('userData'));

/*
 * Windows and profiles. Most of Artemis was written for one window, so the module-level
 * variables above always describe the "current" window and its profile. useContext()
 * swaps them when a window is focused, sends IPC, or runs a menu command.
 */
const contexts = new Set();
const loadedProfiles = new Map();
let currentContext = null;
let lastFocusedContext = null;

function contextForWindow(window) {
  for (const context of contexts) {
    if (context.window === window || context.menuWindow === window || context.suggestWindow === window) return context;
  }
  return null;
}

// Every IPC message is routed through contextForContents(), so tab contents are looked up
// directly instead of scanning every tab of every window.
const contentsContexts = new WeakMap();

function registerContents(contents, context) {
  contentsContexts.set(contents, context);
}

function unregisterContents(contents) {
  contentsContexts.delete(contents);
}

function contextForContents(contents) {
  const known = contents && contentsContexts.get(contents);
  if (known && contexts.has(known)) return known;
  for (const context of contexts) {
    if (context.window.webContents === contents || context.menuWindow?.webContents === contents || context.suggestWindow?.webContents === contents) return context;
    if ([...context.tabManager.tabs.values()].some((tab) => tab.view?.webContents === contents)) return context;
    if (context.guests) {
      for (const guest of context.guests.values()) {
        if (!guest.window.isDestroyed() && (guest.window.webContents === contents || guest.view.webContents === contents)) return context;
      }
    }
  }
  return null;
}

function focusedContext() {
  return contextForWindow(BrowserWindow.getFocusedWindow())
    || (contexts.has(lastFocusedContext) ? lastFocusedContext : [...contexts].at(-1))
    || null;
}

function contextsForProfile(profile) {
  return [...contexts].filter((context) => context.profile === profile && !context.window.isDestroyed());
}

function sendToAllWindows(channel, ...args) {
  for (const context of contexts) {
    if (!context.window.isDestroyed()) context.window.webContents.send(channel, ...args);
  }
}

function themeFor(event) {
  return contextForContents(event.sender)?.profile.theme || null;
}

function sendToProfileWindows(profile, channel, ...args) {
  for (const context of contextsForProfile(profile)) context.window.webContents.send(channel, ...args);
}

function useContext(context) {
  if (context === currentContext) return;
  if (currentContext) Object.assign(currentContext, { findBarOpen, findQuery, controlPageOpen, menuHiddenAt, menuAnchor, menuWindow });
  currentContext = context || null;
  if (!context) {
    mainWindow = undefined;
    tabManager = undefined;
    menuWindow = undefined;
    findBarOpen = false;
    controlPageOpen = false;
    return;
  }
  ({ window: mainWindow, tabManager, menuWindow, findBarOpen, findQuery, controlPageOpen, menuHiddenAt, menuAnchor } = context);
  ({
    history: historyManager,
    downloads: downloadManager,
    bookmarks: bookmarkManager,
    notes: noteManager,
    startPage: startPageManager,
    privacy: privacyManager,
    extensions: extensionManager,
    sessionStore: sessionManager
  } = context.profile);
}

function runInContext(context, callback) {
  const previous = currentContext;
  useContext(context);
  try {
    return callback();
  } finally {
    useContext(contexts.has(previous) ? previous : focusedContext());
  }
}

// Route every IPC message to the window that sent it, then hand control back to the focused one.
for (const method of ['on', 'handle']) {
  const register = ipcMain[method].bind(ipcMain);
  ipcMain[method] = (channel, listener) => register(channel, (event, ...args) => {
    const quitting = channel === 'app-menu:run' && args[0] === 'quit';
    const menuChrome = channel === 'app-menu:toggle' || channel === 'app-menu:state' || channel === 'app-menu:close' || channel === 'app-menu:resize';
    if (lockManager?.locked && !LOCKED_CHANNELS.has(channel) && !quitting && !menuChrome) {
      if (method === 'handle') throw new Error(`${APP_NAME} is locked.`);
      return undefined;
    }
    const context = contextForContents(event.sender);
    if (context) useContext(context);
    const restore = () => useContext(focusedContext());
    try {
      const result = listener(event, ...args);
      if (result && typeof result.then === 'function') return result.finally(restore);
      restore();
      return result;
    } catch (error) {
      restore();
      throw error;
    }
  });
}

// What the shell may still ask for while the lock screen is up. The start page is
// allowed because tab views stay detached until unlock, so it can't be seen.
const LOCKED_CHANNELS = new Set([
  'lock:get', 'lock:unlock', 'lock:reset', 'window:info', 'window:title-bar-double-click', 'appearance:get',
  'tabs:list', 'onboarding:state', 'updates:get', 'downloads:summary', 'app:about', 'privacy:get',
  'start-page:get', 'wallpaper:get', 'home:wallpaper', 'home:shield', 'theme:get'
]);

const PROFILE_COLORS = ['blue', 'purple', 'pink', 'red', 'orange', 'yellow', 'green', 'graphite'];

/** The list of named profiles. "default" keeps using the original data folder and session. */
class ProfileStore {
  constructor() {
    this.storePath = path.join(app.getPath('userData'), 'profiles.json');
    this.profiles = [{ id: 'default', name: 'Personal', color: 'blue' }];
  }

  async restore() {
    try {
      const stored = JSON.parse(await fs.readFile(this.storePath, 'utf8'));
      const profiles = (Array.isArray(stored) ? stored : []).map(normaliseProfile).filter(Boolean);
      if (profiles.length) {
        const fallback = this.profiles[0];
        this.profiles = profiles.some((profile) => profile.id === 'default') ? profiles : [fallback, ...profiles];
      }
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Unable to restore Artemis profiles:', error.message);
    }
  }

  list() {
    return this.profiles.map((profile) => ({ ...profile, open: [...contexts].some((context) => context.profile.id === profile.id) }));
  }

  get(id) {
    return this.profiles.find((profile) => profile.id === id) || null;
  }

  async create({ name, color }) {
    const profile = normaliseProfile({ id: crypto.randomUUID().slice(0, 8), name, color });
    if (!profile) throw new Error('Give the profile a name.');
    this.profiles.push(profile);
    await this.persist();
    return profile;
  }

  async update(id, changes) {
    const profile = this.get(id);
    const next = profile && normaliseProfile({ ...profile, ...changes, id });
    if (!next) throw new Error('Give the profile a name.');
    Object.assign(profile, next);
    const loaded = loadedProfiles.get(id);
    if (loaded) Object.assign(loaded, { name: next.name, color: next.color });
    await this.persist();
    for (const context of contexts) if (context.profile.id === id) sendWindowInfo(context);
    installMenu();
    return profile;
  }

  async remove(id) {
    if (id === 'default' || !this.get(id)) return;
    for (const context of [...contexts]) if (context.profile.id === id) context.window.destroy();
    const loaded = loadedProfiles.get(id);
    loadedProfiles.delete(id);
    this.profiles = this.profiles.filter((profile) => profile.id !== id);
    await this.persist();
    const profileSession = loaded?.session || session.fromPartition(`persist:profile-${id}`);
    await profileSession.clearStorageData().catch(() => {});
    await profileSession.clearCache().catch(() => {});
    await fs.rm(path.join(app.getPath('userData'), 'Profiles', id), { recursive: true, force: true });
    installMenu();
  }

  async persist() {
    await fs.writeFile(this.storePath, JSON.stringify(this.profiles, null, 2));
  }
}

function normaliseProfile(value) {
  const name = String(value?.name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const id = String(value?.id || '');
  if (!name || !/^[\w-]{1,40}$/.test(id)) return null;
  return { id, name, color: PROFILE_COLORS.includes(value.color) ? value.color : 'blue' };
}

function configureSession(browserSession) {
  // Website permissions are denied by default until Artemis has a clear,
  // user-mediated permission UI. This keeps the browser safe by default.
  browserSession.setPermissionCheckHandler(() => false);
  browserSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  adBlocker.attach(browserSession);
}

/** Loads a named profile's session and stores the first time one of its windows opens. */
async function loadProfile(id = 'default') {
  if (loadedProfiles.has(id)) return loadedProfiles.get(id);
  const record = profileStore.get(id) || profileStore.get('default');
  const isDefault = record.id === 'default';
  const directory = isDefault ? app.getPath('userData') : path.join(app.getPath('userData'), 'Profiles', record.id);
  await fs.mkdir(directory, { recursive: true });
  const browserSession = isDefault ? session.defaultSession : session.fromPartition(`persist:profile-${record.id}`);
  configureSession(browserSession);
  const profile = {
    ...record,
    kind: 'normal',
    ephemeral: false,
    session: browserSession,
    directory,
    history: new HistoryManager(directory),
    downloads: new DownloadManager(browserSession, directory),
    bookmarks: new BookmarkManager(directory),
    notes: new NoteManager(directory),
    passwords: new PasswordVault(directory),
    studio: new Studio(directory),
    startPage: new StartPageManager(directory),
    privacy: new PrivacyManager(browserSession, directory),
    extensions: new ExtensionManager(browserSession, directory),
    sessionStore: new SessionManager(directory)
  };
  profile.downloads.profile = profile;
  profile.theme = new ThemeManager(profile);
  profile.extensions.theme = profile.theme;
  // The first profile inherits the pane color chosen before themes became per profile.
  await Promise.all([
    profile.theme.restore({ fallbackColor: isDefault ? appearanceManager?.paneColor : undefined }),
    profile.privacy.restore(),
    profile.downloads.restore(),
    Promise.resolve(profile.studio.restore())
  ]);
  loadedProfiles.set(record.id, profile);
  // History, bookmarks, notes, and the vault are not needed to draw the first window.
  profile.libraryReady = Promise.all([
    profile.history.restore(),
    profile.bookmarks.restore(),
    profile.notes.restore(),
    profile.startPage.restore(),
    profile.passwords.restore()
  ]).then(() => {
    for (const context of contexts) {
      if (context.profile === profile && !context.window.isDestroyed()) sendWindowInfo(context);
    }
  }).catch((error) => {
    console.warn('Unable to restore the Artemis library:', error.message);
  });
  // Extensions load after the window is up. Each one starts its own renderer.
  profile.extensions.restore().catch((error) => {
    console.warn('Unable to restore Artemis extensions:', error.message);
  });
  return profile;
}

/**
 * Private and timed windows get an in-memory session and in-memory history. Bookmarks and
 * speed dials come from the profile that opened them; everything else disappears on close.
 */
async function createEphemeralProfile(parent, { minutes = 0 } = {}) {
  const id = `private-${crypto.randomUUID().slice(0, 8)}`;
  const browserSession = session.fromPartition(id);
  configureSession(browserSession);
  const profile = {
    id,
    name: minutes ? 'Timed private session' : 'Private',
    color: 'graphite',
    kind: minutes ? 'timed' : 'private',
    ephemeral: true,
    parentId: parent.id,
    session: browserSession,
    directory: null,
    history: new HistoryManager(null),
    downloads: new DownloadManager(browserSession, null),
    bookmarks: parent.bookmarks,
    notes: parent.notes,
    passwords: null,
    studio: Studio.memoryFrom(parent.studio),
    startPage: parent.startPage,
    privacy: new PrivacyManager(browserSession, null),
    extensions: null,
    sessionStore: null,
    timer: null
  };
  profile.downloads.profile = profile;
  await profile.privacy.restore(parent.privacy.snapshot());
  await profile.downloads.restore();
  loadedProfiles.set(id, profile);
  if (minutes) setSessionTimer(profile, minutes * 60 * 1000);
  return profile;
}

function setSessionTimer(profile, remaining) {
  clearTimeout(profile.timer?.timeout);
  const endsAt = Date.now() + Math.max(0, remaining);
  // setTimeout can't wait longer than about 24 days; sessions are capped well below that.
  profile.timer = { endsAt, timeout: setTimeout(() => endEphemeralProfile(profile), Math.max(0, remaining)) };
  for (const context of contextsForProfile(profile)) sendWindowInfo(context);
}

function extendSessionTimer(profile, minutes) {
  if (profile?.kind !== 'timed' || !profile.timer) return;
  const remaining = profile.timer.endsAt - Date.now() + minutes * 60 * 1000;
  setSessionTimer(profile, Math.min(remaining, 12 * 60 * 60 * 1000));
}

/** Closes every window of a private or timed session and wipes what it stored. */
function endEphemeralProfile(profile) {
  if (!profile?.ephemeral) return;
  const windows = contextsForProfile(profile);
  if (windows.length) {
    for (const context of windows) context.window.destroy();
  } else {
    destroyEphemeralProfile(profile);
  }
}

async function destroyEphemeralProfile(profile) {
  if (!loadedProfiles.has(profile.id)) return;
  loadedProfiles.delete(profile.id);
  clearTimeout(profile.timer?.timeout);
  profile.timer = null;
  profile.history.clear();
  for (const id of profile.downloads.live.keys()) profile.downloads.live.get(id)?.cancel();
  await profile.session.clearStorageData().catch(() => {});
  await profile.session.clearCache().catch(() => {});
  await profile.session.clearAuthCache().catch(() => {});
}

function windowInfo(context) {
  const { profile } = context;
  return {
    kind: profile.kind,
    profile: { id: profile.kind === 'normal' ? profile.id : profile.parentId, name: profile.name, color: profile.color },
    multipleProfiles: profileStore.profiles.length > 1,
    timer: profile.timer ? { endsAt: profile.timer.endsAt } : null
  };
}

function sendWindowInfo(context) {
  if (!context.window.isDestroyed()) context.window.webContents.send('window:info', windowInfo(context));
  updateWindowTitle(context);
}

function updateWindowTitle(context) {
  if (context.window.isDestroyed()) return;
  const { profile } = context;
  const suffix = profile.kind === 'normal'
    ? (profileStore.profiles.length > 1 ? ` — ${profile.name}` : '')
    : ` — ${profile.kind === 'timed' ? 'Timed private' : 'Private'}`;
  context.window.setTitle(`${APP_NAME}${suffix}`);
}

async function openProfileWindow(id) {
  const existing = [...contexts].find((context) => context.profile.id === id);
  if (existing) {
    existing.window.show();
    existing.window.focus();
    return existing;
  }
  return createWindow(await loadProfile(id));
}

function currentPersistentProfile() {
  const profile = focusedContext()?.profile;
  if (!profile) return loadedProfiles.get('default');
  return profile.ephemeral ? loadedProfiles.get(profile.parentId) || loadedProfiles.get('default') : profile;
}

async function openPrivateWindow({ minutes = 0 } = {}) {
  if (lockManager?.locked) return null;
  const parent = currentPersistentProfile() || await loadProfile('default');
  return createWindow(await createEphemeralProfile(parent, { minutes }));
}

const TIMED_SESSION_CHOICES = [10, 30, 60, 120];

async function chooseTimedSession() {
  const parentWindow = focusedContext()?.window;
  const { response } = await dialog.showMessageBox(parentWindow, {
    type: 'question',
    message: 'Start a timed private session',
    detail: 'Artemis opens a private window with a countdown. When the time is up, or you stop the timer, its windows close and their history, cookies and site data are erased.',
    buttons: [...TIMED_SESSION_CHOICES.map((minutes) => (minutes < 60 ? `${minutes} minutes` : `${minutes / 60} hour${minutes > 60 ? 's' : ''}`)), 'Cancel'],
    cancelId: TIMED_SESSION_CHOICES.length,
    defaultId: 1
  });
  if (response < TIMED_SESSION_CHOICES.length) await openPrivateWindow({ minutes: TIMED_SESSION_CHOICES[response] });
}

async function newWindowForCurrentProfile() {
  if (lockManager?.locked) return;
  const profile = focusedContext()?.profile;
  if (profile?.ephemeral) await createWindow(profile);
  else await createWindow(profile || await loadProfile('default'));
}

function showProfileMenu() {
  const context = focusedContext();
  if (!context) return;
  const currentId = context.profile.kind === 'normal' ? context.profile.id : null;
  Menu.buildFromTemplate([
    ...profileStore.profiles.map((profile) => ({
      label: profile.name,
      type: 'checkbox',
      checked: profile.id === currentId,
      click: () => openProfileWindow(profile.id)
    })),
    { type: 'separator' },
    { label: 'New Private Window', accelerator: 'CommandOrControl+Shift+N', click: () => openPrivateWindow() },
    { label: 'New Timed Private Window…', click: chooseTimedSession },
    { type: 'separator' },
    { label: 'Add Profile…', click: () => openControlPage('profiles') },
    { label: 'Manage Profiles…', click: () => openControlPage('profiles') }
  ]).popup({ window: context.window });
}

/** Optional passcode lock that covers every window and detaches all web pages. */
class LockManager {
  constructor() {
    this.storePath = path.join(app.getPath('userData'), 'lock.json');
    this.salt = null;
    this.hash = null;
    this.autoLockMinutes = 0;
    this.lockOnStartup = false;
    this.lockOnSleep = true;
    this.locked = false;
    this.failures = 0;
    this.blockedUntil = 0;
    this.watcher = null;
  }

  get enabled() {
    return Boolean(this.hash && this.salt);
  }

  snapshot() {
    return {
      enabled: this.enabled,
      locked: this.locked,
      autoLockMinutes: this.autoLockMinutes,
      lockOnStartup: this.lockOnStartup,
      lockOnSleep: this.lockOnSleep,
      blockedUntil: this.blockedUntil > Date.now() ? this.blockedUntil : 0
    };
  }

  async restore() {
    try {
      const stored = JSON.parse(await fs.readFile(this.storePath, 'utf8'));
      if (typeof stored.salt === 'string' && typeof stored.hash === 'string') ({ salt: this.salt, hash: this.hash } = stored);
      this.autoLockMinutes = AUTO_LOCK_CHOICES.includes(stored.autoLockMinutes) ? stored.autoLockMinutes : 0;
      this.lockOnStartup = stored.lockOnStartup === true;
      this.lockOnSleep = stored.lockOnSleep !== false;
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Unable to restore the Artemis lock:', error.message);
    }
    if (this.enabled && this.lockOnStartup) this.locked = true;
  }

  async persist() {
    const { salt, hash, autoLockMinutes, lockOnStartup, lockOnSleep } = this;
    await fs.writeFile(this.storePath, JSON.stringify({ salt, hash, autoLockMinutes, lockOnStartup, lockOnSleep }, null, 2), { mode: 0o600 });
  }

  static validPasscode(value) {
    return typeof value === 'string' && value.length >= 4 && value.length <= 32;
  }

  async derive(passcode, salt) {
    const key = await promisify(crypto.scrypt)(passcode.normalize('NFKC'), Buffer.from(salt, 'base64'), 32, { N: 16384, r: 8, p: 1 });
    return key.toString('base64');
  }

  async matches(passcode) {
    if (!this.enabled || typeof passcode !== 'string') return false;
    const actual = Buffer.from(await this.derive(passcode, this.salt), 'base64');
    const expected = Buffer.from(this.hash, 'base64');
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  }

  async setPasscode(current, next) {
    if (this.enabled && !(await this.matches(current))) return { error: 'Your current passcode isn’t right.' };
    if (!LockManager.validPasscode(next)) return { error: 'Use a passcode of 4 to 32 characters.' };
    this.salt = crypto.randomBytes(16).toString('base64');
    this.hash = await this.derive(next, this.salt);
    await this.persist();
    return { ok: true, lock: this.broadcast() };
  }

  async removePasscode(current) {
    if (!(await this.matches(current))) return { error: 'That passcode isn’t right.' };
    this.salt = null;
    this.hash = null;
    this.lockOnStartup = false;
    await this.persist();
    return { ok: true, lock: this.broadcast() };
  }

  async setOption(key, value) {
    if (key === 'autoLockMinutes' && AUTO_LOCK_CHOICES.includes(value)) this.autoLockMinutes = value;
    else if (key === 'lockOnStartup' && isBoolean(value)) this.lockOnStartup = value;
    else if (key === 'lockOnSleep' && isBoolean(value)) this.lockOnSleep = value;
    else return this.snapshot();
    await this.persist();
    return this.broadcast();
  }

  lock() {
    if (!this.enabled || this.locked) return this.snapshot();
    this.locked = true;
    for (const profile of loadedProfiles.values()) {
      if (!profile.passwords?.enabled || profile.passwords.locked) continue;
      profile.passwords.lock();
      publishPasswords(profile);
    }
    for (const context of [...contexts]) {
      runInContext(context, () => {
        hideAppMenu();
        closeFindBar({ focusPage: false });
        tabManager.hideActiveTab();
      });
    }
    return this.broadcast();
  }

  async unlock(passcode) {
    if (!this.locked) return { ok: true, lock: this.snapshot() };
    if (Date.now() < this.blockedUntil) return { error: 'Too many attempts. Try again shortly.', lock: this.snapshot() };
    if (!(await this.matches(passcode))) {
      this.failures += 1;
      if (this.failures >= 5) this.blockedUntil = Date.now() + Math.min(5 * 60, 30 * 2 ** (this.failures - 5)) * 1000;
      return { error: 'Wrong passcode.', lock: this.snapshot() };
    }
    this.failures = 0;
    this.blockedUntil = 0;
    this.locked = false;
    for (const context of [...contexts]) {
      if (!context.controlPageOpen && !onboardingOpen) runInContext(context, () => tabManager.showActiveTab());
    }
    return { ok: true, lock: this.broadcast() };
  }

  /** "Forgot passcode": erase browsing data in every profile, then remove the lock. */
  async reset() {
    const { response } = await dialog.showMessageBox(focusedContext()?.window, {
      type: 'warning',
      message: 'Reset the browser lock?',
      detail: 'To protect your privacy, Artemis erases history, cookies, site data and open tabs in every profile, closes private windows, then removes the passcode. Bookmarks and settings are kept.',
      buttons: ['Erase and Reset', 'Cancel'],
      defaultId: 1,
      cancelId: 1
    });
    if (response !== 0) return this.snapshot();
    for (const profile of [...loadedProfiles.values()]) {
      if (profile.ephemeral) {
        endEphemeralProfile(profile);
        continue;
      }
      profile.history.clear();
      await profile.startPage.clearVisits();
      await profile.session.clearStorageData().catch(() => {});
      profile.sessionStore.clear();
    }
    for (const context of [...contexts]) {
      runInContext(context, () => {
        for (const id of [...tabManager.tabs.keys()]) tabManager.closeTab(id);
        tabManager.closedTabs = [];
      });
    }
    this.salt = null;
    this.hash = null;
    this.lockOnStartup = false;
    this.locked = false;
    this.failures = 0;
    this.blockedUntil = 0;
    await this.persist();
    for (const context of [...contexts]) runInContext(context, () => tabManager.showActiveTab());
    return this.broadcast();
  }

  broadcast() {
    const snapshot = this.snapshot();
    sendToAllWindows('lock:changed', snapshot);
    return snapshot;
  }

  watch() {
    clearInterval(this.watcher);
    this.watcher = setInterval(() => {
      if (this.enabled && !this.locked && this.autoLockMinutes && powerMonitor.getSystemIdleTime() >= this.autoLockMinutes * 60) this.lock();
    }, 15000);
    const lockForSleep = () => {
      if (this.lockOnSleep) this.lock();
    };
    powerMonitor.on('lock-screen', lockForSleep);
    powerMonitor.on('suspend', lockForSleep);
  }
}

const AUTO_LOCK_CHOICES = [0, 1, 5, 15, 30, 60];

function createWindow(profile, { restore = null } = {}) {
  const context = { profile, window: null, tabManager: null, menuWindow: null, suggestWindow: null, guests: new Map(), findBarOpen: false, findQuery: '', controlPageOpen: false, menuHiddenAt: 0, menuAnchor: null, verticalTabsRevealed: false };
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 760,
    minHeight: 520,
    show: false,
    title: APP_NAME,
    backgroundColor: '#00000000',
    transparent: true,
    titleBarStyle: 'hiddenInset',
    vibrancy: 'under-window',
    // Toolbar controls such as the zoom badge should work on the click that focuses the window.
    acceptFirstMouse: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  context.window = window;
  context.tabManager = new TabManager(window, context);
  contexts.add(context);
  registerContents(window.webContents, context);
  lastFocusedContext = context;
  useContext(context);
  const showWindow = () => {
    if (!window.isDestroyed() && !window.isVisible()) window.show();
  };
  window.once('ready-to-show', showWindow);
  window.loadFile(SHELL_FILE);
  window.webContents.once('did-finish-load', () => {
    showWindow();
    sendWindowInfo(context);
    setImmediate(() => {
      if (window.isDestroyed()) return;
      useContext(context);
      if (!menuWindow || menuWindow.isDestroyed()) createMenuWindow();
      context.menuWindow = menuWindow;
      if (!context.suggestWindow || context.suggestWindow.isDestroyed()) createSuggestWindow(context);
    });
  });
  updateWindowTitle(context);
  if (restore?.tabs.length) tabManager.restoreSession(restore);
  else tabManager.createTab();
  if (onboardingOpen) tabManager.hideActiveTab();
  // Menu and suggestion windows start on first use, so launch opens one renderer.
  window.on('focus', () => {
    lastFocusedContext = context;
    useContext(context);
  });
  window.on('resize', () => runInContext(context, () => {
    tabManager.layoutActiveTab();
    hideAppMenu();
  }));
  window.on('move', () => runInContext(context, hideAppMenu));
  window.on('closed', () => {
    clearInterval(context.sidebarWatch);
    for (const guest of [...context.guests.values()]) {
      if (!guest.window.isDestroyed()) guest.window.destroy();
    }
    context.guests.clear();
    for (const tab of context.tabManager.tabs.values()) {
      if (tab.view && !tab.view.webContents.isDestroyed()) tab.view.webContents.close();
    }
    if (context.suggestWindow && !context.suggestWindow.isDestroyed()) context.suggestWindow.destroy();
    contexts.delete(context);
    if (currentContext === context) {
      currentContext = null;
      useContext(focusedContext());
    }
    if (profile.ephemeral && !contextsForProfile(profile).length) destroyEphemeralProfile(profile);
  });
  return context;
}

function layoutGuest(guest) {
  if (!guest || guest.window.isDestroyed()) return;
  const [width, height] = guest.window.getContentSize();
  guest.view.setBounds({ x: 0, y: 44, width, height: Math.max(0, height - 44) });
}

function openGuest(context, kind, url) {
  if (!context || context.window.isDestroyed() || !isSafeBrowserURL(url)) return;
  const safe = url;
  let guest = context.guests.get(kind);
  if (guest && !guest.window.isDestroyed()) {
    guest.view.webContents.loadURL(safe).catch(() => {});
    layoutGuest(guest);
    guest.window.show();
    guest.window.focus();
    return;
  }
  const little = kind === 'little';
  const window = new BrowserWindow({
    width: little ? 560 : 460,
    height: little ? 740 : 640,
    minWidth: 320,
    minHeight: 420,
    show: false,
    title: little ? 'Little Window' : 'Peek',
    parent: little ? undefined : context.window,
    backgroundColor: '#16161a',
    titleBarStyle: 'hiddenInset',
    acceptFirstMouse: true,
    webPreferences: {
      preload: path.join(__dirname, 'peek-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  const view = new WebContentsView({
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
      session: context.profile.session,
      preload: path.join(__dirname, 'newtab-preload.cjs')
    }
  });
  guest = { window, view };
  context.guests.set(kind, guest);
  window.contentView.addChildView(view);
  window.loadFile(PEEK_FILE, { query: { kind: little ? 'little' : 'peek' } });
  const show = () => {
    if (!window.isDestroyed()) window.show();
  };
  window.once('ready-to-show', () => {
    layoutGuest(guest);
    show();
    window.focus();
  });
  window.on('resize', () => layoutGuest(guest));
  window.webContents.once('did-finish-load', () => layoutGuest(guest));
  const reportURL = (_event, next) => {
    if (!window.isDestroyed()) window.webContents.send('guest:url', next);
  };
  view.webContents.on('will-navigate', (event, next) => {
    if (!isSafeBrowserURL(next)) event.preventDefault();
  });
  view.webContents.on('will-redirect', (event, next) => {
    if (!isSafeBrowserURL(next)) event.preventDefault();
  });
  view.webContents.on('did-start-navigation', (_event, next, _isInPlace, isMainFrame) => {
    if (isMainFrame) applyForceDark(view.webContents, next);
  });
  view.webContents.on('did-finish-load', () => {
    adBlocker.paint(view.webContents);
    installHoverScrollbar(view.webContents);
    applyForceDark(view.webContents);
  });
  view.webContents.on('did-navigate', (event, next) => {
    applyPageFont(view.webContents, { url: next, fresh: true });
    reportURL(event, next);
  });
  view.webContents.on('dom-ready', () => applyPageFont(view.webContents));
  view.webContents.on('did-navigate-in-page', (event, next, isMainFrame) => {
    if (isMainFrame) reportURL(event, next);
  });
  view.webContents.setWindowOpenHandler(({ url: popup }) => {
    if (isSafeBrowserURL(popup)) view.webContents.loadURL(popup).catch(() => {});
    return { action: 'deny' };
  });
  layoutGuest(guest);
  window.on('closed', () => {
    if (!view.webContents.isDestroyed()) view.webContents.close();
    if (context.guests.get(kind) === guest) context.guests.delete(kind);
  });
  view.webContents.loadURL(safe).catch(() => {});
}

function guestByKind(context, kind) {
  const guest = context?.guests?.get(kind);
  if (!guest || guest.window.isDestroyed()) return null;
  return guest;
}

function handleTitleBarDoubleClick() {
  if (!mainWindow || mainWindow.isFullScreen()) return;
  // Mirrors System Settings › Desktop & Dock › "Double-click a window's title bar to".
  const action = process.platform === 'darwin' ? systemPreferences.getUserDefault('AppleActionOnDoubleClick', 'string') : '';
  if (action === 'Minimize') mainWindow.minimize();
  else if (action === 'None') return;
  else if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
}

function createSuggestWindow(context) {
  const suggestWindow = new BrowserWindow({
    parent: context.window,
    show: false,
    width: 480,
    height: 120,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: true,
    vibrancy: 'under-window',
    visualEffectState: 'active',
    roundedCorners: true,
    focusable: false,
    acceptFirstMouse: true,
    webPreferences: {
      preload: path.join(__dirname, 'suggest-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  context.suggestWindow = suggestWindow;
  context.suggestPayload = null;
  suggestWindow.loadFile(SUGGEST_FILE);
  suggestWindow.webContents.on('did-finish-load', () => {
    if (context.suggestPayload && !suggestWindow.isDestroyed()) suggestWindow.webContents.send('omnibox:items', context.suggestPayload);
  });
}

function hideSuggestPanel(context = currentContext) {
  const suggestWindow = context?.suggestWindow;
  if (!suggestWindow || suggestWindow.isDestroyed() || !suggestWindow.isVisible()) return;
  context.suggestPayload = null;
  suggestWindow.hide();
}

function showSuggestPanel(context, items, anchor, index) {
  if (context && (!context.suggestWindow || context.suggestWindow.isDestroyed())) createSuggestWindow(context);
  const suggestWindow = context?.suggestWindow;
  const owner = context?.window;
  if (!suggestWindow || suggestWindow.isDestroyed() || !owner || owner.isDestroyed()) return;
  const count = Math.min(6, items.length);
  const height = 12 + count * 46;
  const content = owner.getContentBounds();
  const width = Math.max(220, Math.round(Number(anchor.width) || 480));
  const openAbove = typeof anchor.above === 'boolean' ? anchor.above : appearanceManager?.addressBar === 'bottom';
  const x = Math.round(content.x + (Number(anchor.x) || 0));
  const y = openAbove
    ? Math.round(content.y + (Number(anchor.y) || 0) - height - 4)
    : Math.round(content.y + (Number(anchor.y) || 0) + (Number(anchor.height) || 0) + 4);
  const tint = String(anchor.look?.tint || '198, 200, 206').replace(/[^0-9.,\s]/g, '').slice(0, 32) || '198, 200, 206';
  const cssColor = (value) => (/^(rgba?\([0-9.,\s%]+\)|#[0-9a-f]{3,8})$/i.test(String(value || '').trim()) ? String(value).trim() : '');
  const color = cssColor(anchor.look?.color);
  const muted = cssColor(anchor.look?.muted);
  const payload = {
    items: items.slice(0, 6).map((item) => ({
      kind: item?.kind === 'history' ? 'history' : 'search',
      title: String(item?.title || '').slice(0, 300),
      url: String(item?.url || '').slice(0, 2000),
      detail: String(item?.detail || '').slice(0, 200)
    })),
    index: Number.isInteger(index) ? index : -1,
    look: { tint, radius: Math.min(24, Math.max(12, Number(anchor.look?.radius) || 18)), color, muted, font: menuFontStack() }
  };
  context.suggestPayload = payload;
  suggestWindow.setBounds({ x, y, width, height });
  if (!suggestWindow.webContents.isLoading()) suggestWindow.webContents.send('omnibox:items', payload);
  if (!suggestWindow.isVisible()) suggestWindow.showInactive();
}

function createMenuWindow() {
  menuWindow = new BrowserWindow({
    parent: mainWindow,
    show: false,
    width: MENU_WIDTH,
    height: 360,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    vibrancy: 'menu',
    visualEffectState: 'active',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: true,
    webPreferences: {
      preload: path.join(__dirname, 'menu-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  menuWindow.loadFile(MENU_FILE);
  menuWindow.on('blur', hideAppMenu);
}

function menuFitHeight(contentHeight) {
  const owner = mainWindow && !mainWindow.isDestroyed() ? mainWindow : menuWindow;
  const area = screen.getDisplayMatching(owner.getBounds()).workArea;
  return Math.max(160, Math.min(Math.ceil(contentHeight), area.height - 16));
}

function placeAppMenu(anchor = menuAnchor) {
  if (!mainWindow || !menuWindow || menuWindow.isDestroyed() || !anchor) return;
  const content = mainWindow.getContentBounds();
  const area = screen.getDisplayMatching(mainWindow.getBounds()).workArea;
  let [width, height] = menuWindow.getSize();
  const maxHeight = Math.max(160, area.height - 16);
  if (height > maxHeight) {
    height = maxHeight;
    menuWindow.setSize(width, height);
  }
  const anchorX = Number(anchor.x) || 0;
  const anchorY = Number(anchor.y) || 0;
  const anchorWidth = Number(anchor.width) || 0;
  const anchorHeight = Number(anchor.height) || 0;
  const right = content.x + anchorX + anchorWidth;
  const anchorTop = content.y + anchorY;
  const anchorBottom = anchorTop + anchorHeight;
  const roomBelow = area.y + area.height - anchorBottom;
  const roomAbove = anchorTop - area.y;
  const openAbove = appearanceManager?.addressBar === 'bottom' || (roomBelow < height + 12 && roomAbove > roomBelow);
  let top = openAbove ? anchorTop - height - 8 : anchorBottom + 8;
  const minTop = area.y + 8;
  const maxTop = area.y + area.height - height - 8;
  top = Math.min(Math.max(top, minTop), Math.max(minTop, maxTop));
  const left = Math.min(Math.max(area.x + 8, right - width), area.x + area.width - width - 8);
  menuWindow.setPosition(Math.round(left), Math.round(top));
}

function toggleAppMenu(anchor) {
  if (!mainWindow) return;
  if (!menuWindow || menuWindow.isDestroyed()) {
    createMenuWindow();
    if (currentContext) currentContext.menuWindow = menuWindow;
  }
  if (!menuWindow || menuWindow.isDestroyed()) return;
  if (menuWindow.isVisible()) return hideAppMenu();
  // The click on the ⋮ button that blurred an open menu should only close it.
  if (Date.now() - menuHiddenAt < 300) return;
  menuAnchor = anchor;
  placeAppMenu(anchor);
  sendMenuState();
  menuWindow.show();
}

function hideAppMenu() {
  if (!menuWindow || menuWindow.isDestroyed() || !menuWindow.isVisible()) return;
  menuHiddenAt = Date.now();
  menuWindow.hide();
}

function menuState() {
  const tab = tabManager?.chromeTab();
  const canZoom = Boolean(tab) && !controlPageOpen;
  const zoom = activeZoomPercent();
  return {
    appName: APP_NAME,
    zoom,
    canZoom,
    canZoomIn: canZoom && zoom < ZOOM_LEVELS.at(-1),
    canZoomOut: canZoom && zoom > ZOOM_LEVELS[0],
    canPrint: canZoom && !tab.isInternal,
    canFind: canZoom,
    canBookmark: canZoom && !tab.isInternal,
    isBookmarked: Boolean(tab && !tab.isInternal && bookmarkManager?.has(tab.url)),
    hasNotes: Boolean(noteManager?.notes.length),
    font: menuFontStack(),
    isFullScreen: Boolean(mainWindow?.isFullScreen()),
    locked: Boolean(lockManager?.locked)
  };
}

function sendMenuState() {
  if (menuWindow && !menuWindow.isDestroyed()) menuWindow.webContents.send('app-menu:state', menuState());
}

function activeZoomPercent() {
  const contents = tabManager?.activeContents();
  return contents && !contents.isDestroyed() ? Math.round(contents.getZoomFactor() * 100) : 100;
}

function stepZoom(direction) {
  const current = activeZoomPercent();
  const next = direction > 0
    ? ZOOM_LEVELS.find((level) => level > current)
    : ZOOM_LEVELS.findLast((level) => level < current);
  setZoom(next ?? current);
}

function setZoom(percent) {
  const contents = tabManager?.activeContents();
  if (!contents || onboardingOpen || (controlPageOpen && percent !== 100)) return;
  contents.setZoomFactor(percent / 100);
  tabManager.emitState();
  sendMenuState();
}

function printActiveTab() {
  const tab = tabManager?.tabs.get(tabManager.activeTabId);
  if (tab && !tab.isInternal && !controlPageOpen) tab.view?.webContents.print();
}

function openFindBar() {
  const tab = tabManager?.tabs.get(tabManager.activeTabId);
  if (!mainWindow || !tab || controlPageOpen || onboardingOpen) return;
  if (!findBarOpen) {
    findBarOpen = true;
    tabManager.layoutActiveTab();
  }
  mainWindow.webContents.focus();
  mainWindow.webContents.send('find:open', { query: findQuery });
}

function closeFindBar({ focusPage = true } = {}) {
  if (!findBarOpen) return;
  findBarOpen = false;
  const contents = tabManager?.activeContents();
  if (contents && !contents.isDestroyed()) contents.stopFindInPage('keepSelection');
  tabManager?.layoutActiveTab();
  mainWindow?.webContents.send('find:close');
  if (focusPage && contents && !contents.isDestroyed()) contents.focus();
}

function findInActiveTab(query, { followUp = false, forward = true } = {}) {
  const contents = tabManager?.activeContents();
  if (!findBarOpen || !contents || contents.isDestroyed()) return;
  findQuery = String(query ?? '').slice(0, 500);
  if (!findQuery) {
    contents.stopFindInPage('clearSelection');
    mainWindow?.webContents.send('find:result', { matches: 0, active: 0 });
    return;
  }
  // Electron starts a new search session when findNext is true and steps through matches when false.
  contents.findInPage(findQuery, { forward, findNext: !followUp });
}

function findAgain(forward) {
  if (!findBarOpen) {
    openFindBar();
    if (!findBarOpen || !findQuery) return;
    findInActiveTab(findQuery);
    return;
  }
  findInActiveTab(findQuery, { followUp: true, forward });
}

function activeTabRecord() {
  return tabManager?.chromeTab();
}

async function copyActivePage() {
  const tab = activeTabRecord();
  if (!tab?.view || tab.view.webContents.isDestroyed()) return { ok: false };
  const contents = tab.view.webContents;
  let selected = '';
  try {
    selected = await contents.executeJavaScript('String(getSelection())', true);
  } catch {
    selected = '';
  }
  if (selected) {
    contents.copy();
    return { ok: true, kind: 'selection' };
  }
  if (tab.isInternal || !tab.url) return { ok: false, error: 'Nothing to copy on this page.' };
  clipboard.writeText(tab.url);
  return { ok: true, kind: 'url' };
}

function pasteActivePage() {
  const tab = activeTabRecord();
  if (!tab?.view || tab.view.webContents.isDestroyed()) return { ok: false };
  const contents = tab.view.webContents;
  contents.focus();
  contents.paste();
  return { ok: true };
}

async function captureActivePage() {
  const tab = activeTabRecord();
  if (!tab?.view || tab.view.webContents.isDestroyed()) return { ok: false, error: 'Nothing to capture.' };
  const image = await tab.view.webContents.capturePage();
  if (image.isEmpty()) return { ok: false, error: 'Couldn’t capture this page.' };
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const filePath = downloadManager?.availablePath(`Artemis ${stamp}.png`) || path.join(app.getPath('downloads'), `Artemis ${stamp}.png`);
  await fs.writeFile(filePath, image.toPNG());
  downloadManager?.noteSaved(filePath, tab.url || pathToFileURL(filePath).toString());
  return { ok: true };
}

async function saveActivePage() {
  const tab = activeTabRecord();
  if (!tab?.view || tab.isInternal || tab.view.webContents.isDestroyed()) return { ok: false, error: 'This page can’t be saved.' };
  const title = String(tab.title || 'page').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'page';
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Save Page',
    defaultPath: path.join(app.getPath('downloads'), `${title}.html`),
    filters: [{ name: 'Web Page, Complete', extensions: ['html'] }]
  });
  if (result.canceled || !result.filePath) return { canceled: true };
  try {
    await tab.view.webContents.savePage(result.filePath, 'HTMLComplete');
  } catch (error) {
    return { ok: false, error: error.message || 'Couldn’t save this page.' };
  }
  downloadManager?.noteSaved(result.filePath, tab.url);
  return { ok: true };
}

async function toggleBookmarkForActiveTab() {
  const tab = activeTabRecord();
  if (!tab || tab.isInternal || !bookmarkManager) return false;
  return bookmarkManager.toggle(tab.url, tab.title);
}

function openURLFromLibrary(url, { newTab = false } = {}) {
  if (!isSafeBrowserURL(url) || !tabManager || onboardingOpen) return;
  if (controlPageOpen) closeControlPage();
  if (newTab) tabManager.createTab(url);
  else {
    const target = tabManager.paneForPick(tabManager.chromeTab());
    if (target) {
      tabManager.navigate(target, url);
      tabManager.focusPane(target);
    }
  }
}

const MENU_COMMANDS = {
  'new-tab': () => createNewTab(),
  'zoom-in': () => stepZoom(1),
  'zoom-out': () => stepZoom(-1),
  'zoom-reset': () => setZoom(100),
  'full-screen': () => mainWindow?.setFullScreen(!mainWindow.isFullScreen()),
  print: printActiveTab,
  'delete-browsing-data': () => openControlPage('privacy'),
  find: openFindBar,
  history: () => openControlPage('history'),
  activity: () => openControlPage('activity'),
  downloads: () => openControlPage('downloads'),
  bookmarks: () => openControlPage('bookmarks'),
  passwords: () => openControlPage('passwords'),
  notes: () => openControlPage('notes'),
  'pin-tab': () => tabManager?.togglePin(),
  'split-view': () => tabManager?.splitWith(),
  'bookmark-tab': () => {
    toggleBookmarkForActiveTab().then(sendMenuState);
  },
  extensions: () => openControlPage('extensions'),
  settings: () => openControlPage('appearance'),
  about: () => openControlPage('about'),
  'new-window': () => newWindowForCurrentProfile(),
  'new-private-window': () => openPrivateWindow(),
  'new-timed-window': chooseTimedSession,
  lock: () => (lockManager?.enabled ? lockManager.lock() : openControlPage('lock')),
  quit: () => app.quit()
};
const MENU_COMMANDS_KEEPING_MENU_OPEN = new Set(['zoom-in', 'zoom-out', 'zoom-reset']);

function isMenuSender(event) {
  return Boolean(menuWindow && !menuWindow.isDestroyed() && event.sender === menuWindow.webContents);
}

function withTabs(callback) {
  return (...args) => {
    if (tabManager) callback(...args);
  };
}

function createNewTab(target) {
  if (onboardingOpen) return;
  if (controlPageOpen) closeControlPage();
  return tabManager?.createTab(target);
}

function activateTab(id) {
  if (onboardingOpen) return;
  if (controlPageOpen) closeControlPage();
  tabManager?.activateTab(id);
}

function closeActiveTab(id) {
  if (onboardingOpen) return;
  if (controlPageOpen) closeControlPage();
  tabManager?.closeTab(id);
}

function navigateActiveTab(input) {
  if (onboardingOpen) return;
  if (controlPageOpen) closeControlPage();
  const id = tabManager?.chromeTab()?.id;
  if (id) tabManager.navigate(id, input);
}

function returnHome() {
  if (onboardingOpen) return;
  if (controlPageOpen) closeControlPage();
  tabManager?.home();
}

function sendAddressFocus() {
  mainWindow?.webContents.send('address:focus');
}

function openControlPage(section) {
  if (!mainWindow || !tabManager || onboardingOpen) return;
  closeFindBar({ focusPage: false });
  controlPageOpen = true;
  tabManager.hideActiveTab();
  mainWindow.webContents.send('control-page:open', section);
}

function closeControlPage() {
  controlPageOpen = false;
  tabManager?.showActiveTab();
  mainWindow?.webContents.send('control-page:close');
}

function onboardingFile() {
  return path.join(app.getPath('userData'), 'onboarding.json');
}

async function hasCompletedOnboarding() {
  try {
    await fs.access(onboardingFile());
    return true;
  } catch {
    return false;
  }
}

function openOnboarding() {
  if (!mainWindow || !tabManager) return false;
  if (controlPageOpen) closeControlPage();
  closeFindBar({ focusPage: false });
  hideAppMenu();
  onboardingOpen = true;
  tabManager.hideActiveTab();
  return true;
}

async function completeOnboarding() {
  if (!onboardingOpen) return;
  onboardingOpen = false;
  tabManager?.showActiveTab();
  await fs.writeFile(onboardingFile(), JSON.stringify({ completedAt: new Date().toISOString() }, null, 2));
}

// Menu commands act on the focused window; while locked only role items (Quit, Hide…) work.
function contextualMenu(items) {
  return items.map((item) => {
    const next = { ...item };
    if (Array.isArray(item.submenu)) next.submenu = contextualMenu(item.submenu);
    if (typeof item.click === 'function') {
      next.click = (menuItem, window, event) => {
        if (lockManager?.locked && !item.worksWhileLocked) return;
        const context = contextForWindow(window) || focusedContext();
        if (context) useContext(context);
        item.click(menuItem, window, event);
      };
    }
    delete next.worksWhileLocked;
    return next;
  });
}

function installMenu() {
  const menu = Menu.buildFromTemplate(contextualMenu([
    {
      label: APP_NAME,
      submenu: [
        { label: `About ${APP_NAME}`, click: () => openControlPage('about') },
        { label: 'Check for Updates…', click: () => { openControlPage('about'); updateManager?.check({ install: true }); } },
        { type: 'separator' },
        { label: 'Settings…', accelerator: 'CommandOrControl+,', click: () => openControlPage('appearance') },
        { type: 'separator' },
        { label: `Lock ${APP_NAME}`, accelerator: 'Control+CommandOrControl+L', click: () => (lockManager?.enabled ? lockManager.lock() : openControlPage('lock')) },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    {
      label: 'File',
      submenu: [
        { label: 'New Tab', accelerator: 'CommandOrControl+T', click: () => createNewTab() },
        { label: 'New Window', accelerator: 'CommandOrControl+N', click: () => newWindowForCurrentProfile() },
        { label: 'New Private Window', accelerator: 'CommandOrControl+Shift+N', click: () => openPrivateWindow() },
        { label: 'New Timed Private Window…', accelerator: 'Alt+CommandOrControl+N', click: chooseTimedSession },
        { label: 'Close Tab', accelerator: 'CommandOrControl+W', click: () => closeActiveTab() },
        { label: 'Reopen Closed Tab', accelerator: 'CommandOrControl+Shift+T', click: withTabs(() => tabManager.reopenClosedTab()) },
        { label: 'Duplicate Tab', click: withTabs(() => tabManager.duplicateTab()) },
        { type: 'separator' },
        { label: 'Print…', accelerator: 'CommandOrControl+P', click: printActiveTab }
      ]
    },
    {
      label: 'View',
      submenu: [
        { label: 'Zoom In', accelerator: 'CommandOrControl+Plus', click: () => stepZoom(1) },
        { label: 'Zoom In', accelerator: 'CommandOrControl+=', click: () => stepZoom(1), visible: false },
        { label: 'Zoom Out', accelerator: 'CommandOrControl+-', click: () => stepZoom(-1) },
        { label: 'Actual Size', accelerator: 'CommandOrControl+0', click: () => setZoom(100) },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Navigate',
      submenu: [
        { label: 'Back', accelerator: 'CommandOrControl+[', click: withTabs(() => tabManager.goBack()) },
        { label: 'Forward', accelerator: 'CommandOrControl+]', click: withTabs(() => tabManager.goForward()) },
        { label: 'Home', accelerator: 'CommandOrControl+Shift+H', click: returnHome },
        { type: 'separator' },
        { label: 'Reload', accelerator: 'CommandOrControl+R', click: withTabs(() => tabManager.reload()) },
        { label: 'Focus Address Bar', accelerator: 'CommandOrControl+L', click: sendAddressFocus }
      ]
    },
    {
      label: 'Tools',
      submenu: [
        { label: 'Extensions', click: () => openControlPage('extensions') },
        { label: 'Settings', click: () => openControlPage('appearance') },
        { label: 'Delete Browsing Data…', accelerator: 'CommandOrControl+Shift+Backspace', click: () => openControlPage('privacy') }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'pasteAndMatchStyle' },
        { role: 'delete' },
        { role: 'selectAll' },
        { type: 'separator' },
        { label: 'Find…', accelerator: 'CommandOrControl+F', click: openFindBar },
        { label: 'Find Next', accelerator: 'CommandOrControl+G', click: () => findAgain(true) },
        { label: 'Find Previous', accelerator: 'CommandOrControl+Shift+G', click: () => findAgain(false) }
      ]
    },
    {
      label: 'History',
      submenu: [
        { label: 'Show All History', accelerator: 'CommandOrControl+Y', click: () => openControlPage('history') },
        { label: 'Downloads', accelerator: 'CommandOrControl+Alt+L', click: () => openControlPage('downloads') },
        { label: 'Passwords', click: () => openControlPage('passwords') }
      ]
    },
    {
      label: 'Bookmarks',
      submenu: [
        { label: 'Bookmark This Tab…', accelerator: 'CommandOrControl+D', click: () => toggleBookmarkForActiveTab() },
        { label: 'Bookmark Manager', accelerator: 'CommandOrControl+Alt+B', click: () => openControlPage('bookmarks') },
        { label: 'Show or Hide Bookmarks Bar', accelerator: 'CommandOrControl+Shift+B', click: () => appearanceManager?.setPreference('showBookmarksBar', !appearanceManager.showBookmarksBar) },
        { type: 'separator' },
        { label: 'Bookmark Settings…', click: () => openControlPage('bookmark-settings') }
      ]
    },
    {
      label: 'Profiles',
      submenu: [
        ...(profileStore?.profiles || []).map((profile) => ({ label: profile.name, click: () => openProfileWindow(profile.id) })),
        { type: 'separator' },
        { label: 'Manage Profiles…', click: () => openControlPage('profiles') }
      ]
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        { label: 'Show Next Tab', accelerator: 'Control+Tab', click: withTabs(() => tabManager.selectRelative(1)) },
        { label: 'Show Previous Tab', accelerator: 'Control+Shift+Tab', click: withTabs(() => tabManager.selectRelative(-1)) },
        { label: 'Show Next Tab', accelerator: 'Alt+CommandOrControl+Right', visible: false, click: withTabs(() => tabManager.selectRelative(1)) },
        { label: 'Show Previous Tab', accelerator: 'Alt+CommandOrControl+Left', visible: false, click: withTabs(() => tabManager.selectRelative(-1)) },
        ...Array.from({ length: 9 }, (_, index) => ({
          label: index === 8 ? 'Show Last Tab' : `Show Tab ${index + 1}`,
          accelerator: `CommandOrControl+${index + 1}`,
          visible: false,
          click: withTabs(() => tabManager.selectNumber(index + 1))
        })),
        { type: 'separator' },
        { label: 'Pin or Unpin Tab', accelerator: 'CommandOrControl+Shift+D', click: withTabs(() => tabManager.togglePin()) },
        { label: 'Split View', accelerator: 'CommandOrControl+Shift+\\', click: withTabs(() => tabManager.splitWith()) },
        { label: 'Mute or Unmute Tab', accelerator: 'Control+M', click: withTabs(() => tabManager.toggleMute()) },
        { type: 'separator' },
        { role: 'front' }
      ]
    }
  ]));
  Menu.setApplicationMenu(menu);
}

ipcMain.handle('tabs:list', () => tabManager?.snapshot() || { activeTabId: null, tabs: [] });
ipcMain.handle('window:info', (event) => {
  const context = contextForContents(event.sender);
  return context ? windowInfo(context) : null;
});
ipcMain.on('windows:new-private', (_event, minutes) => {
  if (minutes === undefined) openPrivateWindow();
  else if (TIMED_SESSION_CHOICES.includes(minutes)) openPrivateWindow({ minutes });
});
ipcMain.on('windows:choose-timed', () => chooseTimedSession());
ipcMain.on('timer:extend', (event, minutes) => {
  if ([5, 10, 15, 30].includes(minutes)) extendSessionTimer(contextForContents(event.sender)?.profile, minutes);
});
ipcMain.on('timer:stop', (event) => endEphemeralProfile(contextForContents(event.sender)?.profile));
ipcMain.on('profiles:menu', () => showProfileMenu());
ipcMain.handle('profiles:list', (event) => {
  const profile = contextForContents(event.sender)?.profile;
  return { profiles: profileStore.list(), currentId: profile?.kind === 'normal' ? profile.id : profile?.parentId, colors: PROFILE_COLORS };
});
ipcMain.handle('profiles:create', async (_event, value) => {
  try {
    const profile = await profileStore.create(value || {});
    installMenu();
    await openProfileWindow(profile.id);
    return { profile };
  } catch (error) {
    return { error: error.message };
  }
});
ipcMain.handle('profiles:update', async (_event, id, changes) => {
  try {
    return { profile: await profileStore.update(id, changes || {}) };
  } catch (error) {
    return { error: error.message };
  }
});
ipcMain.handle('profiles:delete', async (_event, id) => {
  const profile = profileStore.get(id);
  if (!profile || id === 'default') return false;
  const { response } = await showMessage({
    type: 'warning',
    message: `Delete the “${profile.name}” profile?`,
    detail: 'Its windows close, and its history, bookmarks, cookies, extensions and saved tabs are permanently erased from this Mac.',
    buttons: ['Delete Profile', 'Cancel'],
    defaultId: 1,
    cancelId: 1
  });
  if (response !== 0) return false;
  await profileStore.remove(id);
  return true;
});
ipcMain.on('profiles:open', (_event, id) => {
  if (profileStore.get(id)) openProfileWindow(id);
});
ipcMain.handle('lock:get', () => lockManager.snapshot());
ipcMain.handle('lock:set-passcode', (_event, current, next) => lockManager.setPasscode(current, next));
ipcMain.handle('lock:remove-passcode', (_event, current) => lockManager.removePasscode(current));
ipcMain.handle('lock:set-option', (_event, key, value) => lockManager.setOption(key, value));
ipcMain.handle('lock:lock', () => lockManager.lock());
ipcMain.handle('lock:unlock', (_event, passcode) => lockManager.unlock(passcode));
ipcMain.handle('lock:reset', () => lockManager.reset());
ipcMain.on('tabs:new', () => createNewTab());
ipcMain.on('tabs:activate', (_event, id) => activateTab(id));
ipcMain.on('tabs:close', (_event, id) => closeActiveTab(id));
ipcMain.on('tabs:navigate', (event, input) => {
  if (onboardingOpen) return;
  if (controlPageOpen) closeControlPage();
  const context = contextForContents(event.sender);
  const manager = context?.tabManager;
  const sender = manager && [...manager.tabs.values()].find((tab) => tab.view?.webContents === event.sender);
  const target = sender ? manager.paneForPick(sender) : manager?.chromeTab()?.id;
  if (!manager || !target) return;
  manager.navigate(target, input);
  manager.focusPane(target);
});
// The address bar above one side of a split view navigates that side only.
ipcMain.on('tabs:navigate-tab', (event, id, input) => {
  if (onboardingOpen || !shellSender(event) || !tabManager) return;
  if (controlPageOpen) closeControlPage();
  const tab = tabManager.tabs.get(String(id || ''));
  if (!tab) return;
  tabManager.navigate(tab.id, input);
  tabManager.focusPane(tab.id);
});
// Picks which side of a split the toolbar acts on; `typing` leaves keyboard focus in the shell.
ipcMain.on('tabs:focus-pane', (event, id, typing) => {
  if (!shellSender(event) || !tabManager) return;
  const target = String(id || '');
  if (typing === true) tabManager.selectPane(target);
  else tabManager.focusPane(target);
});
ipcMain.on('tabs:back', () => tabManager?.goBack());
ipcMain.on('tabs:forward', () => tabManager?.goForward());
ipcMain.on('tabs:reload', () => tabManager?.reload());
ipcMain.on('tabs:home', returnHome);
ipcMain.on('tabs:context-menu', (_event, id) => showTabContextMenu(id));
ipcMain.on('tabs:toggle-mute', (_event, id) => tabManager?.toggleMute(id));
ipcMain.handle('updates:get', () => updateManager?.snapshot() || { status: 'unconfigured' });
ipcMain.handle('updates:check', () => updateManager?.check({ install: true }));
ipcMain.handle('updates:pause', (_event, days) => updateManager?.pause(days) || { status: 'unconfigured' });
ipcMain.handle('updates:download', () => updateManager?.install());
ipcMain.on('updates:open', (_event, kind) => {
  const target = kind === 'issues'
    ? updateManager?.snapshot().issuesURL
    : kind === 'help'
      ? 'https://achilleslinux.github.io/Artemis-Browser/'
      : updateManager?.state.releaseURL || updateManager?.snapshot().releasesURL;
  if (target) openTrustedURL(target);
});
ipcMain.on('control-page:open', (_event, section) => openControlPage(section));
ipcMain.on('control-page:close', closeControlPage);
ipcMain.handle('extensions:list', () => extensionManager?.list() || []);
ipcMain.handle('extensions:load', () => extensionManager?.chooseAndLoad() || { error: 'Extension service is unavailable.', extensions: [] });
ipcMain.handle('extensions:remove', (_event, id) => extensionManager?.remove(id) || []);
ipcMain.handle('extensions:install-from-chrome-web-store', (_event, input) => extensionManager?.installFromChromeWebStore(input) || { error: 'Extension service is unavailable.', extensions: [] });
ipcMain.on('extensions:open-chrome-web-store', openChromeWebStore);
ipcMain.handle('web-store:list', (event) => {
  if (!webStoreFrameURL(event)) return [];
  const installed = (extensionManager?.list() || []).map(({ id, name, version, description }) => ({ id, name, version, description }));
  const theme = themeFor(event)?.webStore;
  return theme ? [...installed, { id: theme.id, name: theme.name, version: '', description: '' }] : installed;
});
ipcMain.handle('web-store:install', async (event, requestedId) => {
  const id = webStoreListingId(event);
  if (!id || id !== requestedId || !extensionManager) return { error: 'This page is not the Chrome Web Store listing for that extension.' };
  const result = await extensionManager.installFromChromeWebStore(id, { confirm: true });
  if (result.error) {
    await showMessage({ type: 'warning', message: `${APP_NAME} couldn’t add this extension.`, detail: result.error });
  }
  return { installed: result.installed || null, canceled: Boolean(result.canceled), error: result.error || null };
});
ipcMain.handle('web-store:uninstall', async (event, requestedId) => {
  const id = webStoreListingId(event);
  const theme = themeFor(event);
  if (id && id === requestedId && theme?.webStore?.id === id) {
    const { response } = await showMessage({ type: 'question', message: `Remove the “${theme.webStore.name}” theme?`, buttons: ['Remove', 'Cancel'], defaultId: 0, cancelId: 1 });
    if (response !== 0) return { removed: false };
    await theme.reset();
    return { removed: true };
  }
  const extension = extensionManager?.list().find((candidate) => candidate.id === id);
  if (!id || id !== requestedId || !extension) return { removed: false };
  const { response } = await showMessage({
    type: 'question',
    message: `Remove “${extension.name}” from ${APP_NAME}?`,
    buttons: ['Remove', 'Cancel'],
    defaultId: 0,
    cancelId: 1
  });
  if (response !== 0) return { removed: false };
  await extensionManager.remove(id);
  return { removed: true };
});
ipcMain.handle('appearance:get', () => appearanceManager?.snapshot() || { glassOpacity: DEFAULT_GLASS_OPACITY });
ipcMain.handle('appearance:set-glass-opacity', (_event, value) => appearanceManager?.setGlassOpacity(value) || { glassOpacity: DEFAULT_GLASS_OPACITY });
ipcMain.handle('appearance:set-theme', (_event, value) => appearanceManager?.setTheme(value) || { theme: DEFAULT_THEME });
ipcMain.handle('appearance:set-search-engine', (_event, value) => appearanceManager?.setSearchEngine(value) || { searchEngine: DEFAULT_SEARCH_ENGINE });
ipcMain.handle('appearance:set-pane-color', (event, value) => themeFor(event)?.setColor(value) || null);
ipcMain.handle('theme:get', (event) => themeFor(event)?.snapshot() || { color: 'graphite', colorHex: THEMES.COLOR_PRESETS.graphite, background: null, webStore: null, unavailable: true });
ipcMain.handle('theme:set-color', (event, value) => themeFor(event)?.setColor(value));
ipcMain.handle('theme:set-gallery', (event, id) => themeFor(event)?.setGallery(id));
ipcMain.handle('theme:clear-background', (event) => themeFor(event)?.clearBackground());
ipcMain.handle('theme:reset', (event) => themeFor(event)?.reset());
ipcMain.handle('theme:wallpapers', () => listDesktopPictures());
ipcMain.handle('theme:set-wallpaper', async (event, file) => {
  const theme = themeFor(event);
  const picture = (await listDesktopPictures()).find((entry) => entry.file === file);
  if (!theme || !picture) return theme?.snapshot();
  return theme.setImage(path.join(DESKTOP_PICTURES, picture.file), { source: 'macos', name: picture.name });
});
ipcMain.handle('theme:upload', async (event) => {
  const theme = themeFor(event);
  if (!theme) return null;
  const owner = BrowserWindow.fromWebContents(event.sender) || mainWindow;
  const result = await dialog.showOpenDialog(owner, {
    title: 'Choose a background image',
    buttonLabel: 'Use Image',
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: THEME_IMAGE_TYPES }]
  });
  if (result.canceled || !result.filePaths[0]) return { canceled: true, theme: theme.snapshot() };
  try {
    return { theme: await theme.setImage(result.filePaths[0], { source: 'upload', name: path.basename(result.filePaths[0]) }) };
  } catch (error) {
    return { error: error.message, theme: theme.snapshot() };
  }
});
ipcMain.on('theme:open-web-store', () => {
  if (controlPageOpen) closeControlPage();
  tabManager?.createTab(WEB_STORE_THEMES_URL);
});
ipcMain.on('theme:customize', () => openControlPage('themes'));
ipcMain.handle('wallpaper:get', () => wallpaperManager?.getDataURL() || null);
function isNewTabSender(event) {
  try {
    const url = event.sender.getURL();
    return url.startsWith('file:') && url.includes('newtab.html');
  } catch {
    return false;
  }
}
ipcMain.handle('home:wallpaper', (event) => (isNewTabSender(event) ? dailyWallpaper?.snapshot() : { enabled: false }));
function shieldSnapshot() {
  const state = adBlocker.snapshot();
  const known = state.levels.find((level) => level.id === state.level);
  const custom = state.custom.find((level) => level.id === state.level);
  return { blocked: state.blocked, title: known?.title || custom?.name || 'Custom' };
}

function publishBlockCount() {
  const shield = shieldSnapshot();
  const full = adBlocker.snapshot();
  for (const context of contexts) {
    if (!context.window.isDestroyed()) context.window.webContents.send('blocker:changed', full);
    for (const tab of context.tabManager.tabs.values()) {
      const contents = tab.view?.webContents;
      if (!contents || contents.isDestroyed()) continue;
      const url = contents.getURL();
      if (url.startsWith('file:') && url.includes('newtab.html')) contents.send('home:shield', shield);
    }
  }
}

const HOVER_SCROLLBAR_CSS = '*{scrollbar-width:none}*:hover{scrollbar-width:thin;scrollbar-color:rgba(120,120,128,.62) transparent}*::-webkit-scrollbar{width:0;height:0;background:transparent}*:hover::-webkit-scrollbar{width:10px;height:10px}*::-webkit-scrollbar-thumb{border-radius:999px;background:rgba(120,120,128,.62)}*::-webkit-scrollbar-track{background:transparent}';

function installHoverScrollbar(contents) {
  if (!contents || contents.isDestroyed()) return;
  contents.insertCSS(HOVER_SCROLLBAR_CSS).catch(() => {});
}

function applyForceDark(contents, knownURL = '') {
  if (!contents || contents.isDestroyed()) return;
  let url = knownURL;
  if (!url) {
    try { url = contents.getURL(); } catch { return; }
  }
  if (url && !/^https?:/i.test(url)) return;
  const enabled = Boolean(appearanceManager?.forceDarkPages);
  const debug = contents.debugger;
  if (!enabled) {
    if (!debug.isAttached()) return;
    debug.sendCommand('Emulation.setEmulatedMedia', { features: [] }).catch(() => {});
    debug.sendCommand('Emulation.setAutoDarkModeOverride', {}).catch(() => {});
    try { debug.detach(); } catch { /* DevTools may own the session. */ }
    return;
  }
  try {
    if (!debug.isAttached()) debug.attach('1.3');
  } catch {
    return;
  }
  debug.sendCommand('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: 'dark' }]
  }).catch(() => {});
  debug.sendCommand('Emulation.setAutoDarkModeOverride', { enabled: true }).catch(() => {});
}

/*
 * The font chosen in Settings › Fonts also applies to websites, through a user-origin style
 * sheet that outranks a site's own rules. Icon fonts, code, maths and SVG keep their faces:
 * replacing those turns icons into stray letters and breaks code alignment.
 */
const PAGE_FONT_KEEP = [
  'i', 'svg', 'svg *', 'math', 'math *', 'pre', 'pre *', 'code', 'code *', 'kbd', 'samp', 'tt', 'var',
  '.fa', '.fas', '.far', '.fab', '.fal', '.fad', '[class^="fa-"]', '[class*=" fa-"]',
  '[class*="icon" i]', '[class*="symbol" i]', '[class*="glyph" i]', '.material-icons', '[data-icon]',
  '[aria-hidden="true"]'
].join(', ');
const pageFonts = new WeakMap();

function currentFontId() {
  return THEMES.fontById(appearanceManager?.fontFamily).id;
}

// Electron cannot remove user-origin sheets, so this is an author sheet that can be taken
// back; :not(#…) gives it ID-level weight over a site's own !important font rules.
function pageFontCSS(id) {
  const font = THEMES.fontById(id);
  if (font.id === THEMES.DEFAULT_FONT) return '';
  return `:is(html, body, body :not(${PAGE_FONT_KEEP})):not(#artemis-font-off) { font-family: ${font.stack} !important; }`;
}

/**
 * Keeps one inserted font style sheet per website document. `fresh` marks a newly committed
 * document (it has no inserted CSS yet); `force` re-applies after the setting changes.
 */
function applyPageFont(contents, { url = '', fresh = false, force = false } = {}) {
  if (!contents || contents.isDestroyed()) return;
  let state = pageFonts.get(contents);
  if (!state) {
    state = { generation: 0, keys: [], font: null };
    pageFonts.set(contents, state);
  }
  let address = url;
  if (!address) {
    try { address = contents.getURL(); } catch { return; }
  }
  const wanted = /^https?:/i.test(address) ? currentFontId() : THEMES.DEFAULT_FONT;
  if (fresh) {
    state.keys = [];
    state.font = null;
  }
  if (!force && state.font === wanted) return;
  const generation = ++state.generation;
  for (const key of state.keys.splice(0)) contents.removeInsertedCSS(key).catch(() => {});
  state.font = wanted;
  const css = pageFontCSS(wanted);
  if (!css) return;
  contents.insertCSS(css).then((key) => {
    if (contents.isDestroyed()) return;
    if (generation === state.generation) state.keys.push(key);
    else contents.removeInsertedCSS(key).catch(() => {});
  }).catch(() => {
    if (generation === state.generation) state.font = null;
  });
}

function menuFontStack() {
  const font = THEMES.fontById(appearanceManager?.fontFamily);
  return font.id === THEMES.DEFAULT_FONT ? '' : font.stack;
}

function applyFontToOpenPages() {
  for (const context of contexts) {
    for (const tab of context.tabManager.tabs.values()) if (tab.view) applyPageFont(tab.view.webContents, { force: true });
    for (const guest of context.guests?.values?.() || []) applyPageFont(guest.view.webContents, { force: true });
    if (context.menuWindow && !context.menuWindow.isDestroyed()) context.menuWindow.webContents.send('app-menu:font', menuFontStack());
  }
}

function applyForceDarkToOpenPages() {
  for (const context of contexts) {
    for (const tab of context.tabManager.tabs.values()) if (tab.view) applyForceDark(tab.view.webContents);
    for (const guest of context.guests?.values?.() || []) {
      if (!guest.view.webContents.isDestroyed()) applyForceDark(guest.view.webContents);
    }
  }
}

ipcMain.handle('home:shield', (event) => (isNewTabSender(event) ? shieldSnapshot() : null));
ipcMain.handle('start-page:get', (event) => {
  const profile = contextForContents(event.sender)?.profile;
  const snapshot = startPageManager?.snapshot() || { speedDials: [], frequentlyVisited: [] };
  // Private windows never show the profile's browsing, only its speed dials.
  return profile?.ephemeral ? { ...snapshot, frequentlyVisited: [], privateMode: profile.kind } : snapshot;
});
ipcMain.handle('start-page:add-speed-dial', (_event, dial) => startPageManager?.addSpeedDial(dial) || { speedDials: [], frequentlyVisited: [] });
ipcMain.on('window:title-bar-double-click', handleTitleBarDoubleClick);
ipcMain.handle('onboarding:state', () => ({ open: onboardingOpen }));
ipcMain.handle('onboarding:open', () => openOnboarding());
ipcMain.handle('onboarding:complete', () => completeOnboarding());
ipcMain.on('app-menu:toggle', (_event, anchor) => toggleAppMenu(anchor));
ipcMain.handle('app-menu:state', (event) => (isMenuSender(event) ? menuState() : null));
ipcMain.on('app-menu:run', (event, command) => {
  if (!isMenuSender(event) || !Object.hasOwn(MENU_COMMANDS, command)) return;
  if (!MENU_COMMANDS_KEEPING_MENU_OPEN.has(command)) hideAppMenu();
  MENU_COMMANDS[command]();
});
ipcMain.on('app-menu:close', (event) => {
  if (isMenuSender(event)) hideAppMenu();
});
ipcMain.on('app-menu:resize', (event, height) => {
  if (!isMenuSender(event)) return;
  const fitted = menuFitHeight(Math.max(120, Number(height) || 0));
  menuWindow.setSize(MENU_WIDTH, fitted);
  if (menuWindow.isVisible()) placeAppMenu();
});
ipcMain.on('chrome:sidebar-revealed', (event, revealed, mode) => {
  const context = contextForContents(event.sender);
  if (!context || context.window.isDestroyed() || event.sender !== context.window.webContents) return;
  const next = revealed === true;
  const changed = context.verticalTabsRevealed !== next;
  context.verticalTabsRevealed = next;
  context.sidebarMode = next ? (mode === 'pinned' ? 'pinned' : 'hover') : null;
  watchSidebarPointer(context);
  runInContext(context, () => (changed ? context.tabManager.slideSidebar() : context.tabManager.layoutActiveTab()));
});

function concealSidebar(context) {
  if (!context?.verticalTabsRevealed || context.window.isDestroyed()) return;
  context.window.webContents.send('chrome:sidebar-conceal');
}

/**
 * Puts away a sidebar that was revealed by hovering the window edge once the pointer has
 * left it. The shell can't do this itself: it gets no mouse events while the pointer is
 * over a website, so its mouseleave events are unreliable.
 */
function watchSidebarPointer(context) {
  clearInterval(context.sidebarWatch);
  context.sidebarWatch = null;
  if (!context.verticalTabsRevealed || context.sidebarMode !== 'hover') return;
  let outsideSince = 0;
  context.sidebarWatch = setInterval(() => {
    if (context.window.isDestroyed() || !context.verticalTabsRevealed) {
      clearInterval(context.sidebarWatch);
      context.sidebarWatch = null;
      return;
    }
    // A tab's context menu opens beside the sidebar; keep the sidebar while it is up.
    if (context.sidebarHeld) {
      outsideSince = 0;
      return;
    }
    const point = screen.getCursorScreenPoint();
    const bounds = context.window.getContentBounds();
    const inside = point.x >= bounds.x - 4 && point.x < bounds.x + VERTICAL_SIDEBAR_WIDTH + 6
      && point.y >= bounds.y - 4 && point.y < bounds.y + bounds.height + 4;
    if (inside) {
      outsideSince = 0;
      return;
    }
    outsideSince ||= Date.now();
    if (Date.now() - outsideSince < SIDEBAR_HIDE_DELAY_MS) return;
    clearInterval(context.sidebarWatch);
    context.sidebarWatch = null;
    concealSidebar(context);
  }, 70);
}
ipcMain.on('tabs:zoom-reset', () => setZoom(100));
ipcMain.on('tabs:open-url', (_event, url, options) => openURLFromLibrary(url, { newTab: options?.newTab === true }));
ipcMain.on('find:query', (_event, query) => findInActiveTab(query));
ipcMain.on('find:step', (_event, forward) => findInActiveTab(findQuery, { followUp: true, forward: forward !== false }));
ipcMain.on('find:close', () => closeFindBar());
ipcMain.handle('history:list', async (event, query) => {
  const profile = contextForContents(event.sender)?.profile;
  await profile?.libraryReady;
  return profile?.history?.list(query) || [];
});
ipcMain.on('omnibox:panel', (event, payload) => {
  const context = contextForContents(event.sender);
  if (!context || event.sender !== context.window.webContents) return;
  const items = Array.isArray(payload?.items) ? payload.items : [];
  const anchor = payload?.anchor;
  if (!items.length || !anchor) {
    hideSuggestPanel(context);
    return;
  }
  showSuggestPanel(context, items, anchor, payload.index);
});
ipcMain.on('omnibox:choose', (event, item) => {
  const context = contextForContents(event.sender);
  if (!context?.suggestWindow || context.suggestWindow.isDestroyed() || event.sender !== context.suggestWindow.webContents) return;
  hideSuggestPanel(context);
  if (!context.window.isDestroyed()) context.window.webContents.send('omnibox:chosen', {
    kind: item?.kind === 'history' ? 'history' : 'search',
    title: String(item?.title || '').slice(0, 300),
    url: String(item?.url || '').slice(0, 2000)
  });
});
ipcMain.handle('omnibox:suggest', async (event, query) => {
  const context = contextForContents(event.sender);
  if (!context) return { source: 'history', items: [] };
  await context.profile.libraryReady;
  const shell = event.sender === context.window.webContents;
  let page = false;
  try {
    const url = event.sender.getURL();
    page = url.startsWith('file:') && url.includes('newtab.html');
  } catch { page = false; }
  if (!shell && !page) return { source: 'history', items: [] };
  const text = String(query || '').trim().slice(0, 200);
  if (!text) return { source: 'history', items: [] };
  const history = context.profile.history;
  const ephemeral = Boolean(context.profile.ephemeral);
  const items = history?.suggest(text) || [];
  if (items.length || ephemeral) return { source: 'history', items };
  return { source: 'google', items: await googleSuggestions(text) };
});
ipcMain.handle('activity:get', (event, range) => {
  if (!shellSender(event)) return null;
  const profile = contextForContents(event.sender)?.profile;
  if (!profile || profile.ephemeral) return { enabled: true, private: true, total: 0, sites: [], range: 'day' };
  if (appearanceManager?.activityDashboard === false) return { enabled: false, private: false, total: 0, sites: [], range: 'day' };
  return { enabled: true, private: false, ...profile.history.activity(range) };
});
ipcMain.handle('history:remove', (_event, id) => historyManager?.remove(id));
ipcMain.handle('history:clear', async () => {
  if (!historyManager) return false;
  const { response } = await showMessage({
    type: 'warning',
    message: 'Clear all browsing history?',
    detail: 'This removes every page from History and the Recently visited list on the Home page. Bookmarks, cookies and downloads are kept.',
    buttons: ['Clear History', 'Cancel'],
    defaultId: 1,
    cancelId: 1
  });
  if (response !== 0) return false;
  historyManager.clear();
  await startPageManager?.clearVisits();
  return true;
});
ipcMain.handle('downloads:list', () => downloadManager?.list() || []);
ipcMain.handle('downloads:summary', () => downloadManager?.summary() || { count: 0, active: 0, progress: -1 });
ipcMain.handle('downloads:act', (_event, id, action) => downloadManager?.act(id, action));
ipcMain.handle('downloads:clear', () => downloadManager?.clear());
ipcMain.on('downloads:open-folder', () => shell.openPath(app.getPath('downloads')));
ipcMain.handle('notes:list', (_event, query) => noteManager?.list(query) || []);
ipcMain.handle('notes:remove', (_event, id) => noteManager?.remove(id));

let passwordDialogOpen = false;
const recentPasswordOffers = new Map();
let clipboardClearToken = 0;

function passwordSnapshot(profile = currentContext?.profile) {
  if (!profile || profile.ephemeral || !profile.passwords) {
    return { private: true, enabled: false, locked: true, count: 0, autoLockMinutes: 0 };
  }
  return { private: false, ...profile.passwords.snapshot() };
}

function publishPasswords(profile = currentContext?.profile) {
  if (!profile) return passwordSnapshot();
  const state = passwordSnapshot(profile);
  sendToProfileWindows(profile, 'passwords:changed', state);
  return state;
}

function shellSender(event) {
  const context = contextForContents(event.sender);
  return Boolean(context && event.sender === context.window.webContents);
}

function fillSavedLogin(contents, profile) {
  const vault = profile?.passwords;
  if (!vault || profile.ephemeral || vault.locked || !vault.open || contents.isDestroyed()) return;
  const origin = originOf(contents.getURL());
  if (!origin) return;
  const matches = vault.open.filter((entry) => entry.origin === origin);
  if (matches.length !== 1) return;
  const login = { username: matches[0].username, password: matches[0].password };
  contents.executeJavaScript(`(${fillLogin})(${JSON.stringify(login)})`, true).catch(() => {});
}

async function offerSavedLogin(context, contents, username, password) {
  const profile = context.profile;
  const vault = profile?.passwords;
  if (!vault || profile.ephemeral || contents.isDestroyed() || context.window.isDestroyed()) return;
  const origin = originOf(contents.getURL());
  if (!origin) return;
  const decision = vault.consider(origin, username, password);
  if (decision === 'ignore' || decision === 'ignored' || decision === 'duplicate') return;
  if (passwordDialogOpen) return;
  const seenAt = recentPasswordOffers.get(`${origin}\n${username}`) || 0;
  if (Date.now() - seenAt < 8000) return;
  passwordDialogOpen = true;
  recentPasswordOffers.set(`${origin}\n${username}`, Date.now());
  try {
    const host = new URL(origin).hostname;
    if (decision === 'setup' || decision === 'locked') {
      vault.pending = { origin, username, password };
      const { response } = await dialog.showMessageBox(context.window, {
        type: 'question',
        message: decision === 'setup' ? `Save the login for ${host}?` : `Unlock passwords to save ${host}?`,
        detail: decision === 'setup'
          ? 'Set a password to lock your saved logins. It stays on this Mac and is separate from the browser lock.'
          : 'Your saved logins are locked. Unlock them to store this one.',
        buttons: [decision === 'setup' ? 'Set a password lock' : 'Unlock', 'Not now'],
        defaultId: 0,
        cancelId: 1
      });
      if (context.window.isDestroyed()) return;
      if (response !== 0) vault.pending = null;
      else runInContext(context, () => openControlPage('passwords'));
      return;
    }
    const { response } = await dialog.showMessageBox(context.window, {
      type: 'question',
      message: decision === 'update' ? `Update the saved password for ${host}?` : `Save the password for ${host}?`,
      detail: username ? `Username: ${username}` : 'No username was found on this form.',
      buttons: [decision === 'update' ? 'Update' : 'Save', 'Never for this site', 'Not now'],
      defaultId: 0,
      cancelId: 2
    });
    if (context.window.isDestroyed()) return;
    if (response === 0) {
      await vault.save({ origin, username, password });
      publishPasswords(profile);
    } else if (response === 1) await vault.ignore(origin);
  } finally {
    passwordDialogOpen = false;
  }
}

function watchPasswordVaults() {
  setInterval(() => {
    const idle = powerMonitor.getSystemIdleTime();
    for (const profile of loadedProfiles.values()) {
      const vault = profile.passwords;
      if (!vault?.enabled || vault.locked || !vault.autoLockMinutes) continue;
      if (idle < vault.autoLockMinutes * 60) continue;
      vault.lock();
      publishPasswords(profile);
    }
  }, 15000);
}

function vaultFor(event) {
  if (!shellSender(event)) return null;
  const context = contextForContents(event.sender);
  if (!context?.profile.passwords) return null;
  return { vault: context.profile.passwords, profile: context.profile, window: context.window };
}

ipcMain.handle('passwords:state', (event) => {
  const owned = vaultFor(event);
  return owned ? passwordSnapshot(owned.profile) : passwordSnapshot(null);
});
ipcMain.handle('passwords:setup', async (event, password) => {
  const owned = vaultFor(event);
  if (!owned) return { error: 'Passwords aren’t saved in a private window.' };
  const result = await owned.vault.setPassword(String(password || ''));
  if (result.ok) result.state = publishPasswords(owned.profile);
  return result;
});
ipcMain.handle('passwords:unlock', async (event, password) => {
  const owned = vaultFor(event);
  if (!owned) return { error: 'Passwords aren’t saved in a private window.' };
  const result = await owned.vault.unlock(String(password || ''));
  if (result.ok) result.state = publishPasswords(owned.profile);
  return result;
});
ipcMain.handle('passwords:lock', (event) => {
  const owned = vaultFor(event);
  if (!owned) return passwordSnapshot(null);
  owned.vault.lock();
  return publishPasswords(owned.profile);
});
ipcMain.handle('passwords:change', async (event, current, next) => {
  const owned = vaultFor(event);
  if (!owned) return { error: 'Passwords aren’t saved in a private window.' };
  const result = await owned.vault.changePassword(String(current || ''), String(next || ''));
  if (result.ok) result.state = publishPasswords(owned.profile);
  return result;
});
ipcMain.handle('passwords:disable', async (event, password) => {
  const owned = vaultFor(event);
  if (!owned) return { error: 'Passwords aren’t saved in a private window.' };
  const { response } = await dialog.showMessageBox(owned.window, {
    type: 'warning',
    message: 'Turn off the password lock?',
    detail: 'Saved logins are erased. Artemis does not keep them without the lock.',
    buttons: ['Erase saved logins', 'Cancel'],
    defaultId: 1,
    cancelId: 1
  });
  if (response !== 0) return { canceled: true, state: passwordSnapshot(owned.profile) };
  const result = await owned.vault.disable(String(password || ''));
  if (result.ok) result.state = publishPasswords(owned.profile);
  return result;
});
ipcMain.handle('passwords:option', async (event, minutes) => {
  const owned = vaultFor(event);
  if (!owned) return passwordSnapshot(null);
  await owned.vault.setAutoLock(Number(minutes));
  return publishPasswords(owned.profile);
});
ipcMain.handle('passwords:list', (event, query) => {
  const owned = vaultFor(event);
  return owned && !owned.vault.locked ? owned.vault.list(query) : [];
});
ipcMain.handle('passwords:reveal', (event, id) => {
  const owned = vaultFor(event);
  return owned ? owned.vault.reveal(String(id || '')) : null;
});
ipcMain.handle('passwords:remove', async (event, id) => {
  const owned = vaultFor(event);
  if (!owned) return { error: 'Unlock your passwords first.' };
  const result = await owned.vault.remove(String(id || ''));
  if (result.ok) result.state = publishPasswords(owned.profile);
  return result;
});
ipcMain.handle('passwords:copy', (event, id) => {
  const owned = vaultFor(event);
  if (!owned || owned.vault.locked) return { error: 'Unlock your passwords first.' };
  const value = owned.vault.reveal(String(id || ''));
  if (!value) return { error: 'That login is no longer saved.' };
  clipboard.writeText(value);
  const token = ++clipboardClearToken;
  setTimeout(() => {
    if (token === clipboardClearToken && clipboard.readText() === value) clipboard.clear();
  }, 30000);
  return { ok: true };
});
ipcMain.on('spaces:activate', (event, id) => {
  if (!shellSender(event)) return;
  tabManager?.focusSpace(String(id || ''));
});
ipcMain.handle('spaces:add', (event, name) => {
  if (!shellSender(event) || !tabManager) return null;
  const id = currentContext?.profile?.studio?.addSpace(name);
  if (id) tabManager.focusSpace(id, { force: true });
  return tabManager.snapshot();
});
ipcMain.handle('spaces:rename', (event, id, name) => {
  if (!shellSender(event)) return null;
  currentContext?.profile?.studio?.renameSpace(String(id || ''), name);
  tabManager?.emitState();
  return tabManager?.snapshot() || null;
});
ipcMain.handle('spaces:remove', (event, id) => {
  if (!shellSender(event) || !tabManager) return null;
  const removed = String(id || '');
  const next = currentContext?.profile?.studio?.removeSpace(removed);
  if (!next) return tabManager.snapshot();
  for (const tab of tabManager.tabs.values()) if (tab.spaceId === removed) tab.spaceId = next;
  tabManager.focusSpace(next, { force: true });
  return tabManager.snapshot();
});
ipcMain.on('guest:open', (event, kind) => {
  const name = kind === 'little' ? 'little' : 'peek';
  const guest = guestByKind(contextForContents(event.sender), name);
  if (!guest || !tabManager) return;
  const url = guest.view.webContents.getURL();
  if (!isSafeBrowserURL(url)) return;
  if (controlPageOpen) closeControlPage();
  tabManager.createTab(url);
  currentContext?.window?.focus();
});
ipcMain.on('guest:close', (event, kind) => {
  const name = kind === 'little' ? 'little' : 'peek';
  guestByKind(contextForContents(event.sender), name)?.window.close();
});
ipcMain.on('guest:navigate', (event, kind, input) => {
  const name = kind === 'little' ? 'little' : 'peek';
  const guest = guestByKind(contextForContents(event.sender), name);
  const target = normaliseAddress(input, appearanceManager?.searchEngine);
  if (guest && target && isSafeBrowserURL(target)) guest.view.webContents.loadURL(target).catch(() => {});
});
ipcMain.on('passwords:offer', (event, payload) => {
  const context = contextForContents(event.sender);
  if (!context) return undefined;
  const tab = [...context.tabManager.tabs.values()].find((item) => item.view?.webContents === event.sender);
  if (!tab || tab.isInternal) return undefined;
  const username = String(payload?.username || '').slice(0, 200);
  const secret = String(payload?.password || '').slice(0, 500);
  if (!secret) return undefined;
  return offerSavedLogin(context, event.sender, username, secret);
});
ipcMain.handle('bookmarks:list', async (event, query) => {
  const profile = contextForContents(event.sender)?.profile;
  await profile?.libraryReady;
  return profile?.bookmarks?.list(query) || [];
});
ipcMain.handle('bookmarks:toggle-active', () => toggleBookmarkForActiveTab());
ipcMain.handle('bookmarks:rename', (_event, id, title) => bookmarkManager?.rename(id, title));
ipcMain.handle('bookmarks:remove', (_event, id) => bookmarkManager?.remove(id));
ipcMain.handle('bookmarks:clear', async () => {
  if (!bookmarkManager?.list().length) return false;
  const { response } = await showMessage({
    type: 'warning',
    message: 'Delete all bookmarks?',
    detail: `This removes all ${bookmarkManager.list().length} bookmarks. Export them first if you might want them back.`,
    buttons: ['Delete All', 'Cancel'],
    defaultId: 1,
    cancelId: 1
  });
  if (response !== 0) return false;
  await bookmarkManager.clear();
  return true;
});
ipcMain.handle('bookmarks:import', async () => {
  if (!bookmarkManager) return { canceled: true };
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, { title: 'Import bookmarks', properties: ['openFile'], filters: [{ name: 'Bookmarks file', extensions: ['html', 'htm'] }] })
    : { canceled: true };
  if (result.canceled || !result.filePaths[0]) return { canceled: true };
  try {
    return { added: await bookmarkManager.importFile(result.filePaths[0]) };
  } catch (error) {
    return { error: error.message };
  }
});
ipcMain.handle('bookmarks:export', async () => {
  if (!bookmarkManager || !mainWindow) return { canceled: true };
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Export bookmarks',
    defaultPath: path.join(app.getPath('documents'), `${APP_NAME} bookmarks.html`),
    filters: [{ name: 'Bookmarks file', extensions: ['html'] }]
  });
  if (result.canceled || !result.filePath) return { canceled: true };
  try {
    return { exported: await bookmarkManager.exportFile(result.filePath) };
  } catch (error) {
    return { error: error.message };
  }
});
ipcMain.handle('appearance:set-preference', (_event, key, value) => appearanceManager?.setPreference(key, value));
ipcMain.handle('page:copy', () => copyActivePage());
ipcMain.handle('page:paste', () => pasteActivePage());
ipcMain.handle('page:screenshot', () => captureActivePage());
ipcMain.handle('page:save', () => saveActivePage());
ipcMain.on('tabs:stop', () => tabManager?.activeContents()?.stop());
ipcMain.handle('app:about', () => ({
  name: APP_NAME,
  version: app.getVersion(),
  os: process.getSystemVersion(),
  arch: process.arch === 'arm64' ? 'Apple silicon' : process.arch,
  channel: app.isPackaged ? 'Official Build' : 'Development',
  chrome: process.versions.chrome,
  electron: process.versions.electron,
  node: process.versions.node,
  v8: process.versions.v8,
  userAgent: app.userAgentFallback,
  profilePath: app.getPath('userData'),
  helpURL: 'https://achilleslinux.github.io/Artemis-Browser/'
}));
ipcMain.handle('app:copy-text', (event, value) => {
  if (!shellSender(event)) return false;
  const text = String(value || '').slice(0, 4000);
  if (!text) return false;
  clipboard.writeText(text);
  return true;
});
ipcMain.handle('app:show-profile', (event) => {
  if (!shellSender(event)) return false;
  shell.openPath(app.getPath('userData'));
  return true;
});
ipcMain.handle('blocker:get', () => adBlocker.snapshot());
ipcMain.handle('blocker:set-level', (_event, level) => adBlocker.setLevel(level));
ipcMain.handle('blocker:save-edit', (_event, level, blockText, allowText) => adBlocker.saveEdit(level, blockText, allowText));
ipcMain.handle('blocker:add-custom', (_event, name, domains) => adBlocker.addCustom(name, domains));
ipcMain.handle('blocker:update-custom', (_event, id, domains) => adBlocker.updateCustom(id, domains));
ipcMain.handle('blocker:delete-custom', (_event, id) => adBlocker.deleteCustom(id));
ipcMain.handle('privacy:get', () => privacyManager?.snapshot() || { cookiePolicy: DEFAULT_COOKIE_POLICY, clearOnQuit: false });
ipcMain.handle('privacy:set-cookie-policy', (_event, value) => privacyManager?.setCookiePolicy(value));
ipcMain.handle('privacy:set-clear-on-quit', (_event, value) => privacyManager?.setClearOnQuit(value));
ipcMain.handle('privacy:list-sites', () => privacyManager?.listSites() || []);
ipcMain.handle('privacy:delete-site', (_event, site) => privacyManager?.deleteSite(site) || []);
ipcMain.handle('privacy:delete-all', async () => {
  if (!privacyManager) return { deleted: false, sites: [] };
  const { response } = await showMessage({
    type: 'warning',
    message: 'Delete all cookies and site data?',
    detail: 'You’ll be signed out of most websites. Installed extensions keep their data.',
    buttons: ['Delete', 'Cancel'],
    defaultId: 1,
    cancelId: 1
  });
  if (response !== 0) return { deleted: false, sites: await privacyManager.listSites() };
  return { deleted: true, sites: await privacyManager.deleteAll() };
});

const APP_NAME = 'Artemis Browser';
const DEV_ICON = path.join(__dirname, '..', 'build', 'icon.png');

// Settings and extensions were saved under the original name; keep using that folder.
app.setPath('userData', path.join(app.getPath('appData'), 'Artemis'));
app.setName(APP_NAME);
app.whenReady().then(async () => {
  if (!app.isPackaged && process.platform === 'darwin') app.dock?.setIcon(DEV_ICON);
  // Sites such as the Chrome Web Store gate their UI on a standard Chrome user agent.
  app.userAgentFallback = app.userAgentFallback.replace(/ (?:Electron|Artemis|artemis-browser)\/\S+/g, '');
  appearanceManager = new AppearanceManager();
  wallpaperManager = new WallpaperManager();
  dailyWallpaper = new DailyWallpaper();
  profileStore = new ProfileStore();
  lockManager = new LockManager();
  updateManager = new UpdateManager();
  adBlocker.onChange = () => {
    for (const context of contexts) {
      for (const tab of context.tabManager.tabs.values()) {
        if (tab.view && !tab.view.webContents.isDestroyed()) adBlocker.paint(tab.view.webContents);
      }
    }
  };
  adBlocker.onBlocked = () => publishBlockCount();
  await Promise.all([appearanceManager.restore(), profileStore.restore(), lockManager.restore(), adBlocker.restore()]);
  const [profile, onboarded] = await Promise.all([loadProfile('default'), hasCompletedOnboarding()]);
  const restore = appearanceManager.startupMode === 'restore' ? await profile.sessionStore.read() : null;
  installMenu();
  createWindow(profile, { restore });
  profile.libraryReady?.catch(() => {});
  if (!onboarded) openOnboarding();
  updateManager.restore().then(() => updateManager.scheduleAutomaticChecks()).catch((error) => {
    console.warn('Unable to restore Artemis update settings:', error.message);
  });
  lockManager.watch();
  watchPasswordVaults();

  app.on('activate', () => {
    if (!contexts.size) openProfileWindow('default');
  });
});

let siteDataClearedForQuit = false;
let quitConfirmed = false;
let quitPromptOpen = false;

async function confirmQuit() {
  if (quitPromptOpen) return;
  quitPromptOpen = true;
  const count = [...contexts].reduce((total, context) => total + context.tabManager.tabs.size, 0);
  const { response, checkboxChecked } = await dialog.showMessageBox(mainWindow, {
    type: 'question',
    buttons: ['Quit', 'Cancel'],
    defaultId: 0,
    cancelId: 1,
    message: `Quit ${APP_NAME} with ${count} tabs open?`,
    detail: appearanceManager.startupMode === 'restore'
      ? 'Your tabs will reopen the next time you start Artemis.'
      : 'Your open tabs will be closed.',
    checkboxLabel: 'Don’t ask again'
  });
  quitPromptOpen = false;
  if (response !== 0) return;
  if (checkboxChecked) await appearanceManager.setPreference('warnBeforeQuit', false);
  quitConfirmed = true;
  app.quit();
}

app.on('before-quit', (event) => {
  const openTabs = [...contexts].reduce((total, context) => total + context.tabManager.tabs.size, 0);
  if (!quitConfirmed && !lockManager?.locked && appearanceManager?.warnBeforeQuit && mainWindow && !mainWindow.isDestroyed() && openTabs > 1) {
    event.preventDefault();
    confirmQuit();
    return;
  }
  const persistent = [...loadedProfiles.values()].filter((profile) => !profile.ephemeral);
  const ephemeral = [...loadedProfiles.values()].filter((profile) => profile.ephemeral);
  const clearing = persistent.filter((profile) => profile.privacy.clearOnQuit);
  if (siteDataClearedForQuit || (!clearing.length && !ephemeral.length)) return;
  event.preventDefault();
  siteDataClearedForQuit = true;
  Promise.allSettled([
    ...clearing.map((profile) => profile.privacy.deleteAll()),
    ...ephemeral.map((profile) => destroyEphemeralProfile(profile))
  ]).finally(() => app.quit());
});

app.on('will-quit', () => {
  for (const profile of loadedProfiles.values()) {
    profile.history.flush();
    profile.downloads.flush();
    profile.sessionStore?.flush();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
