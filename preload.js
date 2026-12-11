const { contextBridge, ipcRenderer, shell } = require('electron');

contextBridge.exposeInMainWorld('suyoka', {
    app: {
        getInfo: () => ipcRenderer.invoke('app:get-info'),
        checkYtdlp: () => ipcRenderer.invoke('app:check-ytdlp'),
        getDefaultPath: () => ipcRenderer.invoke('app:get-default-path'),
        minimize: () => ipcRenderer.invoke('app:minimize'),
        maximize: () => ipcRenderer.invoke('app:maximize'),
        close: () => ipcRenderer.invoke('app:close')
    },
    dl: {
        start: (task) => ipcRenderer.invoke('dl:start', task),
        cancel: (taskId) => ipcRenderer.invoke('dl:cancel', taskId),
        onProgress: (callback) => {
            const handler = (_, data) => callback(data);
            ipcRenderer.on('dl:progress', handler);
            return () => ipcRenderer.removeListener('dl:progress', handler);
        },
        onFinished: (callback) => {
            const handler = (_, data) => callback(data);
            ipcRenderer.on('dl:finished', handler);
            return () => ipcRenderer.removeListener('dl:finished', handler);
        },
        onLog: (callback) => {
            const handler = (_, data) => callback(data);
            ipcRenderer.on('dl:log', handler);
            return () => ipcRenderer.removeListener('dl:log', handler);
        }
    },
    dialog: {
        openFolder: () => ipcRenderer.invoke('dl:open-folder')
    },
    shell: {
        openExternal: (url) => shell.openExternal(url)
    }
});

