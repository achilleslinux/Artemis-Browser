const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('artemisMenu', {
  getState: () => ipcRenderer.invoke('app-menu:state'),
  run: (command) => ipcRenderer.send('app-menu:run', command),
  close: () => ipcRenderer.send('app-menu:close'),
  resize: (height) => ipcRenderer.send('app-menu:resize', height),
  onFont: (callback) => {
    const listener = (_event, stack) => callback(stack);
    ipcRenderer.on('app-menu:font', listener);
    return () => ipcRenderer.removeListener('app-menu:font', listener);
  },
  onState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('app-menu:state', listener);
    return () => ipcRenderer.removeListener('app-menu:state', listener);
  }
});
