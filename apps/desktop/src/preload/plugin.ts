// A plugin page's preload (docs/tech/plugins.md): hands the host's one port to the page and exposes nothing else (no
// contextBridge, no ipcRenderer, no Node). The page's own script (src/plugin-page/host.ts) takes it.

import { ipcRenderer } from 'electron';

/** The one call this makes on the page's window (this file is checked with Node's types, not the DOM's). */
declare const window: { postMessage(message: string, targetOrigin: string, transfer: unknown[]): void };

ipcRenderer.once('oms-plugin-port', (event) => window.postMessage('oms-port', '*', event.ports));
