import { describe, expect, it } from 'vitest';
import { isInterface, mayUse } from '../permissions';

describe('what a window page may use', () => {
  const ui = 'file:///Applications/OpenMotionStudio.app/Contents/Resources/app.asar/out/renderer/index.html';

  it('gives the interface the microphone, audio only, and what it already uses', () => {
    expect(mayUse({ permission: 'media', isMainFrame: true, url: ui, mediaTypes: ['audio'] }, undefined)).toBe(true);
    expect(mayUse({ permission: 'media', isMainFrame: true, url: ui, mediaTypes: ['audio', 'video'] }, undefined)).toBe(false);
    expect(mayUse({ permission: 'media', isMainFrame: true, url: ui, mediaTypes: ['video'] }, undefined)).toBe(false);
    expect(mayUse({ permission: 'media', isMainFrame: true, url: ui }, undefined)).toBe(false);
    expect(mayUse({ permission: 'clipboard-sanitized-write', isMainFrame: true, url: ui }, undefined)).toBe(true);
    expect(mayUse({ permission: 'fullscreen', isMainFrame: true, url: ui }, undefined)).toBe(true);
    for (const permission of ['display-capture', 'geolocation', 'notifications', 'openExternal', 'clipboard-read', 'hid'])
      expect(mayUse({ permission, isMainFrame: true, url: ui }, undefined)).toBe(false);
  });

  it('gives a film in its frame, or any page but the interface, nothing', () => {
    for (const permission of ['media', 'fullscreen', 'clipboard-sanitized-write']) {
      expect(mayUse({ permission, isMainFrame: false, url: 'oms-preview://film/index.html', mediaTypes: ['audio'] }, undefined)).toBe(false);
      expect(mayUse({ permission, isMainFrame: false, url: ui, mediaTypes: ['audio'] }, undefined)).toBe(false);
      expect(mayUse({ permission, isMainFrame: true, url: 'https://example.com/', mediaTypes: ['audio'] }, undefined)).toBe(false);
    }
  });

  it('knows the interface by its files, or the dev server in development', () => {
    expect(isInterface(ui, undefined)).toBe(true);
    expect(isInterface('http://localhost:5173/', undefined)).toBe(false);
    expect(isInterface('http://localhost:5173/index.html', 'http://localhost:5173')).toBe(true);
    expect(isInterface('http://localhost:51730/', 'http://localhost:5173')).toBe(false);
    expect(isInterface(ui, 'http://localhost:5173')).toBe(false);
  });
});
