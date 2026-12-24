// The built-in browser in the workspace (docs/tech/built-in-browser.md): its head is drawn here, the page itself is a
// view of the main process's drawn over the box this keeps. A native view covers whatever the page draws there, so it is
// put away while a dialog or a menu of the Studio's is open, and shown only once a page is open. While a take records,
// the page is laid out at the take's size, larger than the box: the box shows the take's own frames instead.

import { ArrowLeft, ChevronLeft, ChevronRight, Circle, Globe, Plus, RotateCw, Square, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { BrowserState, BrowseCommand } from '../../shared/api';
import { SystemMessage, Translated, usePreferences } from './preferences';
import { reason } from './reason';

const BLANK: BrowserState = { url: '', title: '', loading: false, canGoBack: false, canGoForward: false, driver: 'person', edits: [], tabs: [], active: null };

/** What a tab is called on its strip: its page's title, else its site. */
const tabName = (tab: BrowserState['tabs'][number]) => tab.title || tab.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '');

/** Whether something of the Studio's is open over the page's box, which the native view would hide. */
const covered = () => !!document.querySelector('dialog[open], [role=dialog], .dialog, .menu, [role=menu], .studio-settings');

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

export function BrowserView({ onClose }: { onClose: () => void }) {
  const { t: tr } = usePreferences();
  const [state, setState] = useState<BrowserState>(BLANK);
  const [address, setAddress] = useState('');
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [frame, setFrame] = useState<string | null>(null);
  const recording = state.driver === 'recording';
  const page = useRef<HTMLDivElement>(null);
  const open = useRef(false);
  const place = useRef<() => void>(() => {});
  open.current = !!state.url && !recording;

  useEffect(() => {
    let live = true;
    window.studio.browserState().then((now) => live && setState(now), (e) => setError(reason(e)));
    const off = window.studio.onBrowserState(setState);
    const frames = window.studio.onBrowserFrame(setFrame);
    return () => {
      live = false;
      off();
      frames();
    };
  }, []);
  useEffect(() => {
    if (!recording) setFrame(null);
  }, [recording]);
  useEffect(() => {
    if (!editing) setAddress(state.url);
  }, [state.url, editing]);

  // The native view follows the page's box, and goes when the view does.
  useEffect(() => {
    const box = page.current;
    if (!box) return;
    let shown = '';
    place.current = () => {
      const r = box.getBoundingClientRect();
      const rect = !open.current || covered() || r.width < 2 || r.height < 2 ? null : { x: r.left, y: r.top, width: r.width, height: r.height };
      const key = JSON.stringify(rect);
      if (key === shown) return;
      shown = key;
      window.studio.showBrowser(rect).catch((e) => setError(reason(e)));
    };
    const fit = () => place.current();
    const resized = new ResizeObserver(fit);
    resized.observe(box);
    const opened = new MutationObserver(fit);
    opened.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'class', 'role'] });
    addEventListener('resize', fit);
    fit();
    return () => {
      resized.disconnect();
      opened.disconnect();
      removeEventListener('resize', fit);
      window.studio.showBrowser(null).catch(() => {});
    };
  }, []);
  useEffect(() => place.current(), [state.url, state.active, state.tabs.length, recording]);

  // Esc goes back to the picture, unless a dialog or a menu is open, or the address is being written.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !editing && !covered()) onClose();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onClose, editing]);

  const command = (what: BrowseCommand) => {
    setError(null);
    window.studio.browse(what).catch((e) => setError(reason(e)));
  };
  const agent = state.driver !== 'person';

  return (
    <div className="centre-view centre-wide browser-view">
      <div className="library-head browser-head">
        <button type="button" className="button quiet" onClick={onClose} data-tip={tr("Back to the picture")} data-key="Esc">
          <ArrowLeft size={14} />
          {tr("Picture")}
        </button>
        <h2>
          <Translated text="Browser" />
        </h2>
        <span className="browser-nav">
          <button type="button" className="icon-button" aria-label={tr("Back")} data-tip={tr("Back")} disabled={!state.canGoBack || agent} onClick={() => command('back')}>
            <ChevronLeft size={16} />
          </button>
          <button type="button" className="icon-button" aria-label={tr("Forward")} data-tip={tr("Forward")} disabled={!state.canGoForward || agent} onClick={() => command('forward')}>
            <ChevronRight size={16} />
          </button>
          <button type="button" className="icon-button" aria-label={tr("Reload")} data-tip={tr("Reload")} disabled={!state.url || agent} onClick={() => command('reload')}>
            <RotateCw size={14} className={state.loading ? 'spin' : undefined} />
          </button>
        </span>
        <form
          className="browser-address"
          onSubmit={(event) => {
            event.preventDefault();
            if (!address.trim()) return;
            (event.currentTarget.querySelector('input') as HTMLInputElement | null)?.blur();
            command({ go: address });
          }}
        >
          <Globe size={13} />
          <input
            type="text"
            value={address}
            disabled={agent}
            placeholder={tr("Address")}
            aria-label={tr("Address")}
            spellCheck={false}
            onFocus={(event) => {
              setEditing(true);
              event.currentTarget.select();
            }}
            onBlur={() => setEditing(false)}
            onChange={(event) => setAddress(event.target.value)}
          />
        </form>
        {state.driver === 'agent' && <span className="browser-pill">{tr("The agent is browsing")}</span>}
        {state.driver === 'recording' && (
          <span className="browser-pill recording">
            <Circle size={9} />
            {tr("Recording {0}", { 0: clock(state.seconds ?? 0) })}
            <button type="button" className="icon-button" aria-label={tr("Stop the take")} data-tip={tr("Stop the take")} onClick={() => command('stop')}>
              <Square size={11} />
            </button>
          </span>
        )}
        {state.edits.length > 0 && (
          <span className="note" data-tip={state.edits.join('\n')}>
            {state.edits.length === 1 ? tr("1 page edit") : tr("{0} page edits", { 0: state.edits.length })}
          </span>
        )}
      </div>
      {state.tabs.length > 0 && (
        <div className="browser-tabs" role="tablist" aria-label={tr("Tabs")}>
          {state.tabs.map((tab) => (
            <span key={tab.id} className={tab.id === state.active ? 'browser-tab active' : 'browser-tab'}>
              <button type="button" role="tab" aria-selected={tab.id === state.active} disabled={agent} data-tip={tab.url || undefined} onClick={() => tab.id !== state.active && command({ tab: tab.id })}>
                {tab.loading && <RotateCw size={11} className="spin" />}
                <span className="browser-tab-name">{tabName(tab) || <Translated text="New tab" />}</span>
              </button>
              <button type="button" className="icon-button" aria-label={tr("Close the tab")} data-tip={tr("Close the tab")} disabled={agent} onClick={() => command({ close: tab.id })}>
                <X size={12} />
              </button>
            </span>
          ))}
          <button type="button" className="icon-button" aria-label={tr("New tab")} data-tip={tr("New tab")} disabled={agent} onClick={() => command('new')}>
            <Plus size={14} />
          </button>
        </div>
      )}
      {error && (
        <p className="error browser-error" role="alert">
          <SystemMessage text={error} error />
        </p>
      )}
      <div ref={page} className="browser-page">
        {recording && frame && <img className="browser-take" src={frame} alt="" />}
        {!state.url && <p className="note">{tr("Open a page here, or ask the agent to. This browser keeps your sign-ins for every project; the agent asks before it browses a site.")}</p>}
      </div>
    </div>
  );
}
