const { contextBridge, ipcRenderer } = require('electron');

const kind = new URLSearchParams(globalThis.location.search).get('kind') === 'little' ? 'little' : 'peek';

contextBridge.exposeInMainWorld('artemisGuest', {
  kind,
  open: () => ipcRenderer.send('guest:open', kind),
  close: () => ipcRenderer.send('guest:close', kind),
  navigate: (input) => ipcRenderer.send('guest:navigate', kind, String(input || '').slice(0, 2000)),
  onURL: (callback) => {
    const listener = (_event, url) => callback(url);
    ipcRenderer.on('guest:url', listener);
    return () => ipcRenderer.removeListener('guest:url', listener);
  }
});
