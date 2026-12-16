const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('artemisSuggest', {
  onItems: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('omnibox:items', listener);
    return () => ipcRenderer.removeListener('omnibox:items', listener);
  },
  choose: (item) => ipcRenderer.send('omnibox:choose', {
    kind: item?.kind === 'history' ? 'history' : 'search',
    title: String(item?.title || '').slice(0, 300),
    url: String(item?.url || '').slice(0, 2000)
  })
});
