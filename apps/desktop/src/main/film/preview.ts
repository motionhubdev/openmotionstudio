// The oms-preview: scheme, which serves the open film's preview page, the Studio's preview
// scripts, the film's bundle with its assets, and the project's own files. It is what a
// film's code runs under, so its policy lets the page load only from this scheme and reach
// nothing else (ADR 0004).
//
//   oms-preview://film/                  the page (?render=1 for stills and export, ?v= the build)
//   oms-preview://film/model?file=<path> the Studio's model viewer: one GLB of the project (model.js)
//   oms-preview://film/studio/<file>     the Studio's preview scripts (resources/preview/: core.js, pick.js, model.js)
//   oms-preview://film/build/<file>      the film's bundle and assets, and its motions' faces (fonts.css), from <project>/.oms/build/
//   oms-preview://film/project/<file>    the project's own files (a motion's poster, previews and faces)

import { app, protocol, type Session, type WebContents } from 'electron';
import { extname, join } from 'node:path';
import { catalogueResource } from '../motions';
import { buildDir } from './film';
import { filmFile, filmPolicy, safePreviewFile, TYPES } from './serve';
import { referenceResponse, streamMedia } from '../references';
import { PICTURE_HOST, pictureResponse } from '../pictures';
import { PLUGIN_SCHEME } from '../plugins/host';

export const SCHEME = 'oms-preview';
export const PREVIEW_URL = `${SCHEME}://film/`;

const FILM_ORIGIN = `${SCHEME}://film`;

const filmHost = (url: string | undefined) => {
  try {
    if (url === undefined) return null;
    // by protocol and host: URL gives a scheme it does not know the origin 'null'
    const { protocol, host } = new URL(url);
    return protocol === `${SCHEME}:` && (host === 'film' || /^example-[0-9]+$/.test(host)) ? host : null;
  } catch {
    return null;
  }
};

/** Whether a frame on `from`, or started by a frame on `by`, may go to `to`: a film never leaves its own host. */
export function filmMayNavigate(to: string, from?: string, by?: string): boolean {
  const target = filmHost(to);
  const current = filmHost(from);
  const initiator = filmHost(by);
  return (!current || current === target) && (!initiator || initiator === target);
}

/** Holds every film frame in `contents` to its own host, which the policy alone cannot: it does not cover navigation. */
export function keepFilmsInPlace(contents: WebContents): void {
  contents.on('will-frame-navigate', (event) => {
    if (!filmMayNavigate(event.url, event.frame?.url, event.initiator?.url)) event.preventDefault();
  });
}

/** Must run before the app is ready. */
export function registerPreviewScheme(): void {
  // CORS-enabled: a font or a fetched file is a CORS request, and a sandboxed frame's origin is null.
  // Registered once for both: a second call would replace the first. oms-plugin: is a plugin's page (plugins/host.ts).
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, corsEnabled: true, supportFetchAPI: true } },
    { scheme: PLUGIN_SCHEME, privileges: { standard: true, secure: true, corsEnabled: true, supportFetchAPI: true } },
  ]);
}

/** Where the Studio's preview scripts are built to (scripts/build-preview.mjs). */
export const studioScripts = (): string => join(app.getAppPath(), 'resources', 'preview');

const CATALOGUE_POLICY = `default-src 'none'; script-src ${SCHEME}://catalogue; style-src ${SCHEME}://catalogue 'unsafe-inline'; img-src ${SCHEME}://catalogue data: blob:; font-src ${SCHEME}://catalogue data:; media-src ${SCHEME}://catalogue; connect-src ${SCHEME}://catalogue`;

function respond(body: string | Buffer, type: string, policy = filmPolicy(FILM_ORIGIN)): Response {
  return new Response(body, {
    headers: {
      'content-type': type,
      'content-security-policy': policy,
      'cache-control': 'no-store',
      // The only page that can ask is the film's own, from this scheme: the scheme serves nothing private to it.
      'access-control-allow-origin': '*',
    },
  });
}

/**
 * An editor project and an example may play in one session. Each example has its own host, so an old frame
 * cannot request the new example's assets and neither can reach the editor's project.
 */
export function servePreview(session: Session, film: () => string | null, example: () => { dir: string; output: string; key: number } | null): void {
  session.protocol.handle(SCHEME, async (request) => {
    const url = new URL(request.url);
    const shown = example();
    if (shown && url.host === `example-${shown.key}`) {
      const found = await filmFile(shown.dir, shown.output, studioScripts(), url.pathname);
      return found ? respond(found.body, found.type, filmPolicy(`${SCHEME}://${url.host}`)) : new Response('Not found', { status: 404 });
    }
    const dir = film();
    if (!dir) return new Response('Not found', { status: 404 });
    if (url.host === 'catalogue') {
      try {
        const resource = await catalogueResource(dir, url.pathname);
        return respond(resource.body, resource.type, CATALOGUE_POLICY);
      } catch {
        return new Response('The catalogue player could not be loaded.', { status: 502 });
      }
    }
    // A reference video, for the Studio's own Reference view: a film's page cannot reach this host (filmPolicy).
    if (url.host === 'reference') return referenceResponse(dir, url.pathname, request.headers.get('range'));
    // A picture of the conversation, for the Studio's own panel (ADR 0066): a film's page cannot reach this host either.
    if (url.host === PICTURE_HOST) return pictureResponse(dir, url.pathname);
    if (url.host !== 'film') return new Response('Not found', { status: 404 });
    // Chromium seeks in the original project media without buffering a multi-gigabyte file in the main process.
    const type = TYPES[extname(url.pathname).toLowerCase()];
    if (url.pathname.startsWith('/project/') && (type?.startsWith('video/') || type?.startsWith('audio/'))) {
      try {
        const file = await safePreviewFile(dir, url.pathname.slice('/project/'.length), true);
        if (!file) return new Response('Not found', { status: 404 });
        return await streamMedia(file, type, request.headers.get('range'), {
          'content-security-policy': filmPolicy(FILM_ORIGIN), 'access-control-allow-origin': '*',
        });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        return new Response('Not found', { status: 404 });
      }
    }
    const found = await filmFile(dir, buildDir(dir), studioScripts(), url.pathname);
    if (found) return respond(found.body, found.type);
    return new Response('Not found', { status: 404 });
  });
}
