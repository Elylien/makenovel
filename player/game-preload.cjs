'use strict';
// Only describe the host. No storage, shell or network bridge is exposed to a book.
const { contextBridge } = require('electron');
contextBridge.exposeInMainWorld('__makenovelCapabilities', { runtimeAI: false });
