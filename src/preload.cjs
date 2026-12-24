const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('artemis', {
  listTabs: () => ipcRenderer.invoke('tabs:list'),
  newTab: () => ipcRenderer.send('tabs:new'),
  activateTab: (id) => ipcRenderer.send('tabs:activate', id),
  closeTab: (id) => ipcRenderer.send('tabs:close', id),
  navigate: (input) => ipcRenderer.send('tabs:navigate', input),
  navigateTab: (id, input) => ipcRenderer.send('tabs:navigate-tab', String(id || ''), String(input || '')),
  focusPane: (id, typing) => ipcRenderer.send('tabs:focus-pane', String(id || ''), typing === true),
  onSplitAddressFocus: (callback) => {
    const listener = (_event, id) => callback(id);
    ipcRenderer.on('split:focus-address', listener);
    return () => ipcRenderer.removeListener('split:focus-address', listener);
  },
  back: () => ipcRenderer.send('tabs:back'),
  forward: () => ipcRenderer.send('tabs:forward'),
  reload: () => ipcRenderer.send('tabs:reload'),
  home: () => ipcRenderer.send('tabs:home'),
  openControlPage: (section) => ipcRenderer.send('control-page:open', section),
  closeControlPage: () => ipcRenderer.send('control-page:close'),
  listExtensions: () => ipcRenderer.invoke('extensions:list'),
  loadExtension: () => ipcRenderer.invoke('extensions:load'),
  removeExtension: (id) => ipcRenderer.invoke('extensions:remove', id),
  installFromChromeWebStore: (input) => ipcRenderer.invoke('extensions:install-from-chrome-web-store', input),
  openChromeWebStore: () => ipcRenderer.send('extensions:open-chrome-web-store'),
  getAppearance: () => ipcRenderer.invoke('appearance:get'),
  setGlassOpacity: (value) => ipcRenderer.invoke('appearance:set-glass-opacity', value),
  setTheme: (value) => ipcRenderer.invoke('appearance:set-theme', value),
  setSearchEngine: (value) => ipcRenderer.invoke('appearance:set-search-engine', value),
  setPaneColor: (value) => ipcRenderer.invoke('appearance:set-pane-color', value),
  getTheme: () => ipcRenderer.invoke('theme:get'),
  setThemeColor: (value) => ipcRenderer.invoke('theme:set-color', value),
  setThemeGallery: (id) => ipcRenderer.invoke('theme:set-gallery', id),
  clearThemeBackground: () => ipcRenderer.invoke('theme:clear-background'),
  resetTheme: () => ipcRenderer.invoke('theme:reset'),
  listDesktopPictures: () => ipcRenderer.invoke('theme:wallpapers'),
  setThemeWallpaper: (file) => ipcRenderer.invoke('theme:set-wallpaper', file),
  uploadThemeImage: () => ipcRenderer.invoke('theme:upload'),
  openThemeStore: () => ipcRenderer.send('theme:open-web-store'),
  onThemeChanged: (callback) => {
    const listener = (_event, theme) => callback(theme);
    ipcRenderer.on('theme:changed', listener);
    return () => ipcRenderer.removeListener('theme:changed', listener);
  },
  titleBarDoubleClick: () => ipcRenderer.send('window:title-bar-double-click'),
  openURL: (url, options) => ipcRenderer.send('tabs:open-url', url, options),
  find: (query) => ipcRenderer.send('find:query', query),
  findStep: (forward) => ipcRenderer.send('find:step', forward),
  closeFind: () => ipcRenderer.send('find:close'),
  listHistory: (query) => ipcRenderer.invoke('history:list', query),
  suggest: (query) => ipcRenderer.invoke('omnibox:suggest', query),
  getActivity: (range) => ipcRenderer.invoke('activity:get', range),
  removeHistoryEntry: (id) => ipcRenderer.invoke('history:remove', id),
  clearHistory: () => ipcRenderer.invoke('history:clear'),
  listDownloads: () => ipcRenderer.invoke('downloads:list'),
  getDownloadSummary: () => ipcRenderer.invoke('downloads:summary'),
  downloadAction: (id, action) => ipcRenderer.invoke('downloads:act', id, action),
  clearDownloads: () => ipcRenderer.invoke('downloads:clear'),
  openDownloadsFolder: () => ipcRenderer.send('downloads:open-folder'),
  listNotes: (query) => ipcRenderer.invoke('notes:list', query),
  removeNote: (id) => ipcRenderer.invoke('notes:remove', id),
  getPasswordState: () => ipcRenderer.invoke('passwords:state'),
  setupPasswords: (password) => ipcRenderer.invoke('passwords:setup', password),
  unlockPasswords: (password) => ipcRenderer.invoke('passwords:unlock', password),
  lockPasswords: () => ipcRenderer.invoke('passwords:lock'),
  changePasswordLock: (current, next) => ipcRenderer.invoke('passwords:change', current, next),
  disablePasswords: (password) => ipcRenderer.invoke('passwords:disable', password),
  setPasswordOption: (minutes) => ipcRenderer.invoke('passwords:option', minutes),
  listPasswords: (query) => ipcRenderer.invoke('passwords:list', query),
  revealPassword: (id) => ipcRenderer.invoke('passwords:reveal', id),
  removePassword: (id) => ipcRenderer.invoke('passwords:remove', id),
  copyPassword: (id) => ipcRenderer.invoke('passwords:copy', id),
  activateSpace: (id) => ipcRenderer.send('spaces:activate', id),
  addSpace: (name) => ipcRenderer.invoke('spaces:add', name),
  renameSpace: (id, name) => ipcRenderer.invoke('spaces:rename', id, name),
  removeSpace: (id) => ipcRenderer.invoke('spaces:remove', id),
  onPasswordsChanged: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('passwords:changed', listener);
    return () => ipcRenderer.removeListener('passwords:changed', listener);
  },
  listBookmarks: (query) => ipcRenderer.invoke('bookmarks:list', query),
  toggleBookmark: () => ipcRenderer.invoke('bookmarks:toggle-active'),
  renameBookmark: (id, title) => ipcRenderer.invoke('bookmarks:rename', id, title),
  removeBookmark: (id) => ipcRenderer.invoke('bookmarks:remove', id),
  clearBookmarks: () => ipcRenderer.invoke('bookmarks:clear'),
  importBookmarks: () => ipcRenderer.invoke('bookmarks:import'),
  exportBookmarks: () => ipcRenderer.invoke('bookmarks:export'),
  setPreference: (key, value) => ipcRenderer.invoke('appearance:set-preference', key, value),
  setSidebarRevealed: (revealed, mode) => ipcRenderer.send('chrome:sidebar-revealed', revealed === true, mode === 'pinned' ? 'pinned' : 'hover'),
  onSidebarConceal: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('chrome:sidebar-conceal', listener);
    return () => ipcRenderer.removeListener('chrome:sidebar-conceal', listener);
  },
  copyPage: () => ipcRenderer.invoke('page:copy'),
  pastePage: () => ipcRenderer.invoke('page:paste'),
  screenshotPage: () => ipcRenderer.invoke('page:screenshot'),
  savePage: () => ipcRenderer.invoke('page:save'),
  stop: () => ipcRenderer.send('tabs:stop'),
  tabContextMenu: (id) => ipcRenderer.send('tabs:context-menu', id),
  getWindowInfo: () => ipcRenderer.invoke('window:info'),
  onWindowInfo: (callback) => {
    const listener = (_event, info) => callback(info);
    ipcRenderer.on('window:info', listener);
    return () => ipcRenderer.removeListener('window:info', listener);
  },
  newPrivateWindow: (minutes) => ipcRenderer.send('windows:new-private', minutes),
  chooseTimedSession: () => ipcRenderer.send('windows:choose-timed'),
  extendTimer: (minutes) => ipcRenderer.send('timer:extend', minutes),
  stopTimer: () => ipcRenderer.send('timer:stop'),
  showProfileMenu: () => ipcRenderer.send('profiles:menu'),
  listProfiles: () => ipcRenderer.invoke('profiles:list'),
  createProfile: (profile) => ipcRenderer.invoke('profiles:create', profile),
  updateProfile: (id, changes) => ipcRenderer.invoke('profiles:update', id, changes),
  deleteProfile: (id) => ipcRenderer.invoke('profiles:delete', id),
  openProfile: (id) => ipcRenderer.send('profiles:open', id),
  getLock: () => ipcRenderer.invoke('lock:get'),
  setPasscode: (current, next) => ipcRenderer.invoke('lock:set-passcode', current, next),
  removePasscode: (current) => ipcRenderer.invoke('lock:remove-passcode', current),
  setLockOption: (key, value) => ipcRenderer.invoke('lock:set-option', key, value),
  lockNow: () => ipcRenderer.invoke('lock:lock'),
  unlock: (passcode) => ipcRenderer.invoke('lock:unlock', passcode),
  resetLock: () => ipcRenderer.invoke('lock:reset'),
  onLockChanged: (callback) => {
    const listener = (_event, lock) => callback(lock);
    ipcRenderer.on('lock:changed', listener);
    return () => ipcRenderer.removeListener('lock:changed', listener);
  },
  toggleMute: (id) => ipcRenderer.send('tabs:toggle-mute', id),
  getUpdates: () => ipcRenderer.invoke('updates:get'),
  checkForUpdates: () => ipcRenderer.invoke('updates:check'),
  pauseUpdates: (days) => ipcRenderer.invoke('updates:pause', days),
  downloadUpdate: () => ipcRenderer.invoke('updates:download'),
  openUpdateLink: (kind) => ipcRenderer.send('updates:open', kind),
  onUpdatesChanged: (callback) => {
    const listener = (_event, updates) => callback(updates);
    ipcRenderer.on('updates:changed', listener);
    return () => ipcRenderer.removeListener('updates:changed', listener);
  },
  onAppearanceChanged: (callback) => {
    const listener = (_event, appearance) => callback(appearance);
    ipcRenderer.on('appearance:changed', listener);
    return () => ipcRenderer.removeListener('appearance:changed', listener);
  },
  onFindOpen: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('find:open', listener);
    return () => ipcRenderer.removeListener('find:open', listener);
  },
  onFindClose: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('find:close', listener);
    return () => ipcRenderer.removeListener('find:close', listener);
  },
  onFindResult: (callback) => {
    const listener = (_event, result) => callback(result);
    ipcRenderer.on('find:result', listener);
    return () => ipcRenderer.removeListener('find:result', listener);
  },
  onLibraryChanged: (callback) => {
    const listener = (_event, kind) => callback(kind);
    ipcRenderer.on('library:changed', listener);
    return () => ipcRenderer.removeListener('library:changed', listener);
  },
  onDownloadsChanged: (callback) => {
    const listener = (_event, summary) => callback(summary);
    ipcRenderer.on('downloads:changed', listener);
    return () => ipcRenderer.removeListener('downloads:changed', listener);
  },
  onDownloadStarted: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('downloads:started', listener);
    return () => ipcRenderer.removeListener('downloads:started', listener);
  },
  getOnboardingState: () => ipcRenderer.invoke('onboarding:state'),
  openOnboarding: () => ipcRenderer.invoke('onboarding:open'),
  completeOnboarding: () => ipcRenderer.invoke('onboarding:complete'),
  toggleAppMenu: (anchor) => ipcRenderer.send('app-menu:toggle', anchor),
  suggestPanel: (payload) => ipcRenderer.send('omnibox:panel', payload),
  onSuggestionChosen: (callback) => {
    const listener = (_event, item) => callback(item);
    ipcRenderer.on('omnibox:chosen', listener);
    return () => ipcRenderer.removeListener('omnibox:chosen', listener);
  },
  resetZoom: () => ipcRenderer.send('tabs:zoom-reset'),
  getAbout: () => ipcRenderer.invoke('app:about'),
  copyText: (value) => ipcRenderer.invoke('app:copy-text', value),
  showProfileFolder: () => ipcRenderer.invoke('app:show-profile'),
  getBlocker: () => ipcRenderer.invoke('blocker:get'),
  onBlockerChanged: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('blocker:changed', listener);
    return () => ipcRenderer.removeListener('blocker:changed', listener);
  },
  setBlockerLevel: (level) => ipcRenderer.invoke('blocker:set-level', level),
  saveBlockerEdit: (level, blockText, allowText) => ipcRenderer.invoke('blocker:save-edit', level, blockText, allowText),
  addBlockerLevel: (name, domains) => ipcRenderer.invoke('blocker:add-custom', name, domains),
  updateBlockerLevel: (id, domains) => ipcRenderer.invoke('blocker:update-custom', id, domains),
  deleteBlockerLevel: (id) => ipcRenderer.invoke('blocker:delete-custom', id),
  getPrivacy: () => ipcRenderer.invoke('privacy:get'),
  setCookiePolicy: (value) => ipcRenderer.invoke('privacy:set-cookie-policy', value),
  setClearOnQuit: (value) => ipcRenderer.invoke('privacy:set-clear-on-quit', value),
  listSiteData: () => ipcRenderer.invoke('privacy:list-sites'),
  deleteSiteData: (site) => ipcRenderer.invoke('privacy:delete-site', site),
  deleteAllSiteData: () => ipcRenderer.invoke('privacy:delete-all'),
  onTabsChanged: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('tabs:changed', listener);
    return () => ipcRenderer.removeListener('tabs:changed', listener);
  },
  onAddressFocus: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('address:focus', listener);
    return () => ipcRenderer.removeListener('address:focus', listener);
  },
  onControlPageOpen: (callback) => {
    const listener = (_event, section) => callback(section);
    ipcRenderer.on('control-page:open', listener);
    return () => ipcRenderer.removeListener('control-page:open', listener);
  },
  onControlPageClose: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('control-page:close', listener);
    return () => ipcRenderer.removeListener('control-page:close', listener);
  }
});
