'use strict';
const { contextBridge } = require('electron');
// No Studio bridge or network credentials in a static preview.
contextBridge.exposeInMainWorld('__makenovelCapabilities', { runtimeAI: false, temporaryPreview: true });
