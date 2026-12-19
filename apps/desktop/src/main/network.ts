// The CLI shares the Studio's tools but has no Electron session. The desktop binds its own
// in-memory session at startup, before any tools or catalogues run.
export let studioFetch: typeof fetch = (input, init) => globalThis.fetch(input, init);

export function useNetwork(session: Pick<import('electron').Session, 'fetch'>): void {
  studioFetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    // Electron can also read files and custom schemes. Never expose those to a remote catalogue or SDK.
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new TypeError('Only HTTP and HTTPS requests are allowed.');
    return session.fetch(input instanceof Request ? input : url.href, { ...init, credentials: 'omit' });
  };
}
