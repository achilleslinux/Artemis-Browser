const { contextBridge, ipcRenderer } = require('electron');

const isArtemisNewTab = process.isMainFrame
  && globalThis.location.protocol === 'file:'
  && decodeURIComponent(globalThis.location.pathname).endsWith('/newtab.html');

// This bridge is intentionally absent from remote websites. The local new-tab
// page can request a navigation and the in-memory wallpaper; normal pages get
// no additional Electron capability.
if (isArtemisNewTab) {
  contextBridge.exposeInMainWorld('artemisNewTab', {
    navigate: (input) => ipcRenderer.send('tabs:navigate', input),
    getWallpaper: () => ipcRenderer.invoke('wallpaper:get'),
    getAppearance: () => ipcRenderer.invoke('appearance:get'),
    onAppearanceChanged: (callback) => {
      const listener = (_event, appearance) => callback(appearance);
      ipcRenderer.on('appearance:changed', listener);
      return () => ipcRenderer.removeListener('appearance:changed', listener);
    },
    getStartPage: () => ipcRenderer.invoke('start-page:get'),
    getTheme: () => ipcRenderer.invoke('theme:get'),
    onThemeChanged: (callback) => {
      const listener = (_event, theme) => callback(theme);
      ipcRenderer.on('theme:changed', listener);
      return () => ipcRenderer.removeListener('theme:changed', listener);
    },
    customize: () => ipcRenderer.send('theme:customize'),
    addSpeedDial: (dial) => ipcRenderer.invoke('start-page:add-speed-dial', dial)
  });
}

const isChromeWebStore = process.isMainFrame
  && globalThis.location.protocol === 'https:'
  && globalThis.location.hostname === 'chromewebstore.google.com';

// Electron's built-in Web Store bindings (webstorePrivate, management, runtime)
// are incomplete and can crash the main process, so Artemis supplies its own. The Store can only ask: the main process
// accepts installs and removals solely for the listing shown in this tab and
// confirms each one with a native dialog.
if (isChromeWebStore) {
  contextBridge.executeInMainWorld({
    func: installWebStoreAPI,
    args: [{
      list: () => ipcRenderer.invoke('web-store:list'),
      install: (id) => ipcRenderer.invoke('web-store:install', String(id)),
      uninstall: (id) => ipcRenderer.invoke('web-store:uninstall', String(id))
    }]
  });
}

// Runs in the page's world, so it must be self-contained.
function installWebStoreAPI(store) {
  const chromeVersion = (navigator.userAgent.match(/Chrome\/([\d.]+)/) || [])[1] || '';
  const reply = (args, value) => {
    const callback = [...args].reverse().find((arg) => typeof arg === 'function');
    if (callback) setTimeout(() => callback(value));
    return Promise.resolve(value);
  };
  const createEvent = () => {
    const listeners = new Set();
    return {
      addListener: (listener) => listeners.add(listener),
      removeListener: (listener) => listeners.delete(listener),
      hasListener: (listener) => listeners.has(listener),
      hasListeners: () => listeners.size > 0
    };
  };
  const toInfo = (extension) => ({
    id: extension.id,
    name: extension.name,
    shortName: extension.name,
    description: extension.description,
    version: extension.version,
    enabled: true,
    mayDisable: true,
    isApp: false,
    type: 'extension',
    installType: 'normal',
    offlineEnabled: false,
    homepageUrl: '',
    updateUrl: '',
    optionsUrl: '',
    permissions: [],
    hostPermissions: [],
    icons: []
  });
  const find = async (id) => (await store.list()).find((extension) => extension.id === id);
  const withFallback = (api) => new Proxy(api, {
    get(target, key) {
      if (key in target || typeof key !== 'string' || key === 'then' || key === 'toJSON') return target[key];
      return (...args) => reply(args, undefined);
    }
  });

  // When an extension is actually added or removed, letting the Store update its UI in
  // place (via management events or the uninstall callback) crashes Electron's browser
  // process. Reloading shows the new state safely instead.
  const showUpdatedListing = () => setTimeout(() => location.reload(), 250);

  const webstorePrivate = {
    async beginInstallWithManifest3(details, ...args) {
      const result = await store.install(details?.id);
      if (!result.installed) return reply(args, result.canceled ? 'user_cancelled' : 'unknown_error');
      showUpdatedListing();
      return reply(args, '');
    },
    completeInstall: (_id, ...args) => reply(args, undefined),
    async getExtensionStatus(id, ...args) {
      return reply(args, (await find(id)) ? 'enabled' : 'installable');
    },
    getFullChromeVersion: (...args) => reply(args, { version_number: chromeVersion, app_name: 'Artemis Browser' }),
    getBrowserLogin: (...args) => reply(args, { login: '' }),
    getStoreLogin: (...args) => reply(args, ''),
    getMV2DeprecationStatus: (...args) => reply(args, 'inactive'),
    getReferrerChain: (...args) => reply(args, ''),
    isInIncognitoMode: (...args) => reply(args, false),
    isPendingCustodianApproval: (_id, ...args) => reply(args, false),
    getIsLauncherEnabled: (...args) => reply(args, false),
    getEphemeralAppsEnabled: (...args) => reply(args, false)
  };

  const management = {
    async getAll(...args) {
      return reply(args, (await store.list()).map(toInfo));
    },
    async get(id, ...args) {
      const extension = await find(id);
      return reply(args, extension ? toInfo(extension) : undefined);
    },
    async uninstall(id, ...args) {
      const result = await store.uninstall(id);
      if (!result.removed) return reply(args, undefined);
      showUpdatedListing();
      return new Promise(() => {});
    },
    getPermissionWarningsById: (_id, ...args) => reply(args, []),
    getPermissionWarningsByManifest: (_manifest, ...args) => reply(args, []),
    onInstalled: createEvent(),
    onUninstalled: createEvent(),
    onEnabled: createEvent(),
    onDisabled: createEvent()
  };

  const runtime = {
    sendMessage: (...args) => reply(args, undefined),
    connect: () => ({ name: '', onMessage: createEvent(), onDisconnect: createEvent(), postMessage() {}, disconnect() {} })
  };
  for (const key of Object.keys(window.chrome?.runtime || {})) {
    if (/^[A-Z]/.test(key)) runtime[key] = window.chrome.runtime[key];
  }
  const chrome = window.chrome || (window.chrome = {});
  for (const [name, api] of [['webstorePrivate', webstorePrivate], ['management', management], ['runtime', runtime]]) {
    Object.defineProperty(chrome, name, { value: withFallback(api), configurable: true, writable: true, enumerable: true });
  }
}
