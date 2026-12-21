// Loaded in the isolated Electron runner before Studio. Real windows, child views, close events and destruction;
// model only desktop presentation so an editor cannot steal focus or appear on the developer's desktop.
const { app, BaseWindow, Notification } = require('electron');
const visible = new WeakSet();
const minimized = new WeakSet();
let front;
Object.assign(BaseWindow.prototype, {
  show() {
    if (visible.has(this)) return;
    visible.add(this);
    this.emit('show');
  },
  hide() {
    visible.delete(this);
    if (front === this) front = null;
    this.emit('hide');
  },
  focus() {
    if (front === this) return;
    if (front && !front.isDestroyed()) front.emit('blur');
    front = this;
    this.emit('focus');
  },
  minimize() { minimized.add(this); this.emit('minimize'); },
  restore() { minimized.delete(this); this.emit('restore'); },
  isMinimized() { return minimized.has(this); },
  isVisible() { return visible.has(this); },
  isFocused() { return front === this && !minimized.has(this); },
  flashFrame() {},
});
app.on('web-contents-created', (_, contents) => contents.setBackgroundThrottling(false));
Notification.prototype.show = () => {};

// A WebContentsView has a BaseWindow, not a BrowserWindow. Find its actual owner, not the last created window.
module.exports = (contents) => BaseWindow.getAllWindows().find(win => win.contentView.children.some(view => view.webContents === contents));
