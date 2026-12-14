// What a Studio window's page may ask of Chromium. Electron grants every permission a session has no handler for, so
// each window's session gets one: the Studio's own interface (the window's main frame, loaded from its files or, in
// development, its dev server) keeps what it uses (the clipboard, full screen) and the microphone, audio only, for a
// take; a frame inside it (a film's preview on oms-preview:, ADR 0004) and anything else gets nothing. The camera and
// the screen are never asked for. Whether the operating system lets the Studio hear the microphone is asked of it
// (macOS) when a take starts.

import type { Session } from 'electron';

/** What the interface uses; anything else is refused it too. */
const INTERFACE_USES = new Set(['clipboard-sanitized-write', 'fullscreen']);

export interface Asked {
  permission: string;
  /** Whether the frame asking is the window's own page. */
  isMainFrame: boolean;
  /** The URL of the frame asking. */
  url: string;
  /** For `media`: what it asks to capture (a request names a list, a check one kind). */
  mediaTypes?: readonly string[];
}

/** Whether `url` is the Studio's interface: its files, or the dev server it is loaded from in development. */
export function isInterface(url: string, devServer: string | undefined): boolean {
  if (devServer) return url.startsWith(devServer.endsWith('/') ? devServer : `${devServer}/`) || url === devServer;
  return url.startsWith('file:');
}

/** Whether a window's page may use `permission`: only the interface, only what it uses and the microphone alone. */
export function mayUse(asked: Asked, devServer: string | undefined): boolean {
  if (!asked.isMainFrame || !isInterface(asked.url, devServer)) return false;
  if (asked.permission === 'media') return !!asked.mediaTypes?.length && asked.mediaTypes.every((type) => type === 'audio');
  return INTERFACE_USES.has(asked.permission);
}

/** Gives a Studio window's session its handlers: every request and check through mayUse, every device refused. */
export function guardPermissions(session: Session, devServer: string | undefined): void {
  session.setPermissionRequestHandler((_contents, permission, done, details) => {
    const media = details as { mediaTypes?: string[] };
    done(mayUse({ permission, isMainFrame: details.isMainFrame, url: details.requestingUrl, mediaTypes: media.mediaTypes }, devServer));
  });
  session.setPermissionCheckHandler((_contents, permission, origin, details) =>
    mayUse({
      permission,
      isMainFrame: details.isMainFrame,
      url: details.requestingUrl ?? origin,
      mediaTypes: details.mediaType ? [details.mediaType] : undefined,
    }, devServer));
  session.setDevicePermissionHandler(() => false);
}
