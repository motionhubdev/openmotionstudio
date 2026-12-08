// The code view: the project's files as a tree in the project tools, and the one opened across the stage, read-only,
// its syntax coloured. The film's code is the agent's to write; here it is read, copied, opened in the person's own
// editor, and pointed at: lines picked go with the next message, and a scene, layer or line of the outline brings
// the lines that write it into sight. A GLB opens in the Studio's model viewer instead, with whether the Blender scene
// it was exported from changed since. What is shown is read again when the film is rebuilt or the window comes back.

import { SystemMessage, usePreferences } from './preferences';
import { ArrowLeft, AtSign, Box, ChevronRight, Clapperboard, Copy, ExternalLink, File, FileCode, Folder, FolderOpen, MessageSquare, Quote, Shapes } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { parse, type TokenType } from 'sugar-high/core';
import { tokenize as css } from 'sugar-high/lang/css';
import { tokenize as markdown } from 'sugar-high/lang/markdown';
import { tokenize as typescript } from 'sugar-high/lang/typescript';
import { type FileKind, fileKind, isManaged, type ProjectFile, type Reference } from '../../shared/api';
import { assetReference } from './assets-panel';
import type { FromPreview } from '../../shared/preview';
import { filmSpans, spanLines } from '../../shared/spans';
import { reason } from './reason';

/** A scene, a layer or a line of the outline whose lines the code view is asked to show; `n` counts the asks. */
export type CodeFocus = { target: { scene?: string; layer?: string; line?: string }; n: number };

/** The tokenizer for a file, by its extension: TypeScript (and JSX, and JSON) unless it is CSS or Markdown. */
const tokenizerFor = (path: string) => (/\.css$/i.test(path) ? css : /\.md$/i.test(path) ? markdown : typescript);

/** The lines picked, as a reference for the next message: where they are and what they say. */
export function codeReference(path: string, text: string, from: number, to: number): Reference {
  const place = `${path}:${from}${to > from ? `-${to}` : ''}`;
  const lines = text.split('\n').slice(from - 1, to).join('\n');
  return { kind: 'code', label: place, path, source: place, detail: `Lines ${from}${to > from ? `-${to}` : ''} of ${path}:\n${lines}`.slice(0, 4000) };
}

/** A file read, and read again when the film is rebuilt or the window comes back into focus. */
function useFile(path: string, revision: number) {
  const [file, setFile] = useState<{ path: string; text: string | null; error: string | null }>({ path, text: null, error: null });
  useEffect(() => {
    let live = true;
    const read = () =>
      window.studio.readProjectFile(path).then(
        (text) => live && setFile({ path, text, error: null }),
        (e) => live && setFile({ path, text: null, error: reason(e) }),
      );
    void read();
    addEventListener('focus', read);
    return () => {
      live = false;
      removeEventListener('focus', read);
    };
  }, [path, revision]);
  return file.path === path ? file : { path, text: null, error: null };
}

/** The lines a selection inside `pre` covers, by the rows it starts and ends in, or null. */
function pickedLines(pre: HTMLElement | null): { from: number; to: number } | null {
  const selection = getSelection();
  if (!pre || !selection || selection.isCollapsed || !selection.anchorNode || !selection.focusNode) return null;
  const row = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('[data-line]');
  const a = row(selection.anchorNode);
  const b = row(selection.focusNode);
  if (!a || !b || !pre.contains(a) || !pre.contains(b)) return null;
  const [from, to] = [Number(a.dataset.line), Number(b.dataset.line)].sort((x, y) => x - y);
  return { from: from!, to: to! };
}

/** One file across the stage, read-only. Memoised: the workspace draws on every tick of the playhead. */
export const CodeView = memo(function CodeView({
  path,
  revision,
  focus,
  onClose,
  onReference,
}: {
  path: string;
  revision: number;
  focus: CodeFocus | null;
  onClose(): void;
  onReference(ref: Reference): void;
}) {
  const { t: tr } = usePreferences();
  const { text, error } = useFile(path, revision);
  const lines = useMemo(() => (text === null ? [] : parse(text, { tokenize: tokenizerFor(path) }).lines), [text, path]);
  const pre = useRef<HTMLPreElement>(null);
  const [picked, setPicked] = useState<{ from: number; to: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState('');
  /** The file the system's opener refused or would have run, offered in its folder instead. */
  const [unopened, setUnopened] = useState<string | null>(null);
  // The lines film.tsx writes the scene, layer or line asked for with, brought to the middle and lit.
  const lit = useMemo(() => (focus && text !== null && path === 'film.tsx' ? spanLines(filmSpans(text)(focus.target)) : null), [focus, text, path]);
  useEffect(() => {
    if (lit) pre.current?.querySelector(`[data-line="${lit.from}"]`)?.scrollIntoView({ block: 'center' });
  }, [lit, focus?.n]);
  useEffect(() => setPicked(null), [path, text]);
  useEffect(() => {
    setProblem('');
    setUnopened(null);
  }, [path]);
  // Esc goes back to the picture, unless a dialog or a menu is open over it.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('.dialog, .menu')) onClose();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onClose]);

  const gutter = `calc(${String(lines.length).length}ch + 28px)`;
  const range = picked && `${picked.from}${picked.to > picked.from ? `–${picked.to}` : ''}`;
  return (
    <div className="stage code-view">
      <div className="code-head">
        <button type="button" className="button quiet" onClick={onClose} data-tip={tr("Back to the picture")} data-key="Esc">
          <ArrowLeft size={14} />
          {tr("Picture")}
        </button>
        <h2 className="mono">{path}</h2>
        {text !== null && <span className="note">{tr("{0} lines", {0: lines.length})}</span>}
        <span className="spacer" />
        <button
          type="button"
          className="button quiet"
          disabled={!picked || text === null}
          data-tip={picked ? tr("Add these lines to your message") : tr("Select lines to add them to your message")}
          onClick={() => {
            if (!picked || text === null) return;
            onReference(codeReference(path, text, picked.from, picked.to));
            getSelection()?.removeAllRanges();
            setPicked(null);
          }}
        >
          <Quote size={14} />
          {range ? tr("Lines {0} to the message", {0: range}) : tr("Add lines")}
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={tr("Copy")}
          data-tip={copied ? tr("Copied") : tr("Copy")}
          disabled={text === null}
          onClick={() =>
            text !== null &&
            navigator.clipboard.writeText(text).then(
              () => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              },
              (e) => setProblem(reason(e)),
            )
          }
        >
          <Copy size={14} />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={tr("Open in your editor")}
          data-tip={tr("Open in your editor")}
          onClick={() =>
            window.studio.openProjectFile(path).catch((e) => {
              setProblem(reason(e));
              setUnopened(path);
            })
          }
        >
          <ExternalLink size={14} />
        </button>
      </div>
      <p className="code-note">{tr("Read only: the assistant writes the code. Select lines to point at them.")}</p>
      {(error || problem) && (
        <p className="callout" role="alert">
          {error || <SystemMessage text={problem} error />}
          {!error && unopened && <ShowInFolder path={unopened} onError={setProblem} />}
        </p>
      )}
      {text !== null && (
        <pre
          ref={pre}
          className="code-text"
          tabIndex={0}
          aria-label={tr("The code of {0}", {0: path})}
          onMouseUp={() => setPicked(pickedLines(pre.current))}
          onKeyUp={() => setPicked(pickedLines(pre.current))}
        >
          <code>
            {lines.map((line) => {
              const n = line.index + 1;
              const on = lit && n >= lit.from && n <= lit.to;
              return (
                <span key={line.index} data-line={n} className={`code-line${on ? ' lit' : ''}`}>
                  <span className="code-number" aria-hidden="true" style={{ width: gutter }}>
                    {n}
                  </span>
                  <span className="code-tokens">
                    {line.tokens.length === 0 || line.value === ''
                      ? ' '
                      : line.tokens.map((token, i) => (
                          <span key={i} className={`tok-${token.type as TokenType}`}>
                            {token.value}
                          </span>
                        ))}
                  </span>
                </span>
              );
            })}
          </code>
        </pre>
      )}
    </div>
  );
});

/** The model viewer's word once its GLB has loaded: its size and what it holds. */
type ModelInfo = Extract<FromPreview, { type: 'oms:model' }>;

/** A GLB's entry in the project's files, read again when the film is rebuilt or the window comes back: its freshness. */
function useListed(path: string, revision: number, onError: (message: string) => void): ProjectFile | null {
  const [file, setFile] = useState<ProjectFile | null>(null);
  useEffect(() => {
    let live = true;
    const read = () =>
      window.studio.projectFiles().then(
        (files) => live && setFile(files.find((f) => f.path === path) ?? null),
        (e: unknown) => live && onError(reason(e)),
      );
    void read();
    addEventListener('focus', read);
    return () => {
      live = false;
      removeEventListener('focus', read);
    };
  }, [path, revision]);
  return file?.path === path ? file : null;
}

/** "Outdated: blender/scene.blend changed after this export", for a GLB whose scene was saved after it; else null. */
const outdated = (file: ProjectFile | null | undefined, tr: ReturnType<typeof usePreferences>['t']): string | null =>
  file?.model?.outdated && file.model.source ? tr("Outdated: {0} changed after this export", { 0: file.model.source }) : null;

/**
 * A GLB across the stage, in the Studio's model viewer: a sandboxed frame on the oms-preview: scheme (src/preview/model.ts),
 * as a film is drawn, since a model may be an agent's output. It turns until the person takes it; the head says what it
 * holds, or why it did not load, and whether the scene it was exported from changed since, with, while MCP for Blender is
 * on, a message to the assistant to export it again, put in the composer for the person to send.
 */
export const ModelView = memo(function ModelView({
  path,
  revision,
  onClose,
  onReference,
  onDraft,
}: {
  path: string;
  revision: number;
  onClose(): void;
  onReference(ref: Reference): void;
  /** Puts words in the composer, for the person to read and send. */
  onDraft(text: string): void;
}) {
  const { t: tr } = usePreferences();
  const frame = useRef<HTMLIFrameElement>(null);
  const [problem, setProblem] = useState('');
  const file = useListed(path, revision, setProblem);
  const [model, setModel] = useState<ModelInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  /** Whether MCP for Blender (the catalogue's server `blender`) is on, so the agent can export from the bound scene. */
  const [blender, setBlender] = useState(false);
  useEffect(() => {
    window.studio.mcpServers().then(
      (servers) => setBlender(servers.some((s) => s.id === 'blender' && s.catalogue && s.enabled)),
      (e: unknown) => setProblem(reason(e)),
    );
  }, []);
  // A new export is a new file: the viewer loads it afresh.
  const modified = file?.model?.modified ?? 0;
  useEffect(() => {
    setModel(null);
    setLoading(true);
    setError('');
  }, [path, modified]);
  useEffect(() => {
    const onMessage = (event: MessageEvent<FromPreview>) => {
      if (event.source !== frame.current?.contentWindow) return;
      const message = event.data;
      if (message?.type === 'oms:loading') setLoading(Array.isArray(message.labels) && message.labels.length > 0);
      else if (message?.type === 'oms:error') {
        setLoading(false);
        setError(String(message.message));
      } else if (message?.type === 'oms:model') {
        setLoading(false);
        setModel(message);
      }
    };
    addEventListener('message', onMessage);
    return () => removeEventListener('message', onMessage);
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('.dialog, .menu')) onClose();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onClose]);

  const ref = fileReference(path);
  const stale = outdated(file, tr);
  const source = file?.model?.source ?? null;
  const size = model?.size.map((x) => (Math.round(x * 100) / 100).toString());
  return (
    <div className="stage code-view model-view">
      <div className="code-head">
        <button type="button" className="button quiet" onClick={onClose} data-tip={tr("Back to the picture")} data-key="Esc">
          <ArrowLeft size={14} />
          {tr("Picture")}
        </button>
        <h2 className="mono">{path}</h2>
        {model && size && (
          <span className="note">
            {tr("{0} × {1} × {2} m", { 0: size[0]!, 1: size[1]!, 2: size[2]! })} ·{' '}
            {tr("{0} meshes, {1} materials, {2} animations", { 0: model.meshes, 1: model.materials, 2: model.animations })}
          </span>
        )}
        <span className="spacer" />
        {ref && (
          <button type="button" className="icon-button" aria-label={tr("Add to your message")} data-tip={tr("Add to your message")} onClick={() => onReference(ref)}>
            <AtSign size={14} />
          </button>
        )}
        <button
          type="button"
          className="icon-button"
          aria-label={tr("Show in folder")}
          data-tip={tr("Show in folder")}
          onClick={() => void window.studio.showProjectFile(path).catch((e) => setProblem(reason(e)))}
        >
          <FolderOpen size={14} />
        </button>
      </div>
      <p className="code-note">
        {stale ? (
          <>
            <strong className="model-outdated">{stale}</strong>
            {blender && (
              <>
                {' '}
                <button
                  type="button"
                  className="link"
                  onClick={() =>
                    onDraft(
                      tr(
                        "Export {0} again from {1}, which changed after the last export: export the scene bound to this project in Blender, through MCP for Blender, as GLB to {0}, then check that the film still loads it.",
                        { 0: path, 1: source! },
                      ),
                    )
                  }
                >
                  <MessageSquare size={11} /> {tr("Ask the assistant to export it again")}
                </button>
              </>
            )}
          </>
        ) : source ? (
          tr("Exported from {0}. Drag to turn it.", { 0: source })
        ) : (
          tr("Source unknown: no Blender scene of its name in blender/. Drag to turn it.")
        )}
      </p>
      {(error || problem) && (
        <p className="callout" role="alert">
          {error || <SystemMessage text={problem} error />}
        </p>
      )}
      <div className="model-stage">
        {loading && !error && <p className="note model-loading">{tr("Loading {0}…", { 0: path })}</p>}
        <iframe
          key={`${path}:${modified}`}
          ref={frame}
          title={tr("The model {0}", { 0: path })}
          sandbox="allow-scripts"
          src={`oms-preview://film/model?file=${encodeURIComponent(path)}&v=${modified}`}
        />
      </div>
    </div>
  );
});

type TreeNode = { name: string; path: string; file?: ProjectFile; children: TreeNode[] };

/** Paths as a tree: folders first, then files, each by name. */
export function treeOf(files: ProjectFile[]): TreeNode[] {
  const root: TreeNode[] = [];
  for (const file of files) {
    let level = root;
    const parts = file.path.split('/');
    parts.forEach((name, i) => {
      const leaf = i === parts.length - 1;
      let node = level.find((n) => n.name === name && !n.file === !leaf);
      if (!node) level.push((node = { name, path: parts.slice(0, i + 1).join('/'), ...(leaf ? { file } : {}), children: [] }));
      level = node.children;
    });
  }
  const sort = (nodes: TreeNode[]): TreeNode[] =>
    nodes.sort((a, b) => Number(!!a.file) - Number(!!b.file) || a.name.localeCompare(b.name)).map((n) => ({ ...n, children: sort(n.children) }));
  return sort(root);
}

/** Folders that start folded: what the film takes (its motions), its media, and the Studio's own (shown on request). */
const FOLDED = new Set(['motions', 'media', 'voice', '.oms']);

/** How the code view names each kind of file it recognises, and the icon it draws for it. */
const KINDS: Record<FileKind, { label: string; Icon: typeof File }> = {
  blend: { label: 'Blender source', Icon: Shapes },
  script: { label: 'Blender script', Icon: FileCode },
  model: { label: '3D model', Icon: Box },
  clip: { label: 'Clip', Icon: Clapperboard },
};

/** The files the tree draws: the managed intermediates in .oms/jobs/ only when every file is asked for. */
export const shownFiles = (files: ProjectFile[], every: boolean): ProjectFile[] => (every ? files : files.filter((f) => !isManaged(f.path)));

/** A model or a clip of the person's, as a reference for the next message; null for any other file. */
export function fileReference(path: string): Reference | null {
  const kind = fileKind(path);
  return (kind === 'model' || kind === 'clip') && !isManaged(path) ? assetReference({ path, name: path.slice(path.lastIndexOf('/') + 1), kind }) : null;
}

/** Show in folder, beside a file the system's opener did not open: where the person opens it themselves. */
function ShowInFolder({ path, onError }: { path: string; onError(message: string): void }) {
  const { t: tr } = usePreferences();
  return (
    <>
      {' '}
      <button type="button" className="link" onClick={() => void window.studio.showProjectFile(path).catch((e) => onError(reason(e)))}>
        {tr("Show in folder")}
      </button>
    </>
  );
}

/**
 * The project's files, in the project tools: a text file opens across the stage, and a GLB in the model viewer there,
 * anything else in its own program (a .blend in Blender); each can be shown in its folder, and a model or a clip added
 * to the message. A GLB whose Blender scene changed after it was exported says it is outdated.
 */
export function CodeFiles({
  revision,
  open,
  onOpen,
  onReference,
}: {
  revision: number;
  open: string | null;
  onOpen(path: string): void;
  onReference(ref: Reference): void;
}) {
  const { t: tr } = usePreferences();
  const [files, setFiles] = useState<ProjectFile[] | null>(null);
  const [error, setError] = useState('');
  /** Whether the managed intermediates are drawn too. */
  const [every, setEvery] = useState(false);
  /** The folders the person turned from how they start (folded or open). */
  const [turned, setTurned] = useState<Set<string>>(new Set());
  useEffect(() => {
    let live = true;
    const read = () =>
      window.studio.projectFiles().then(
        (found) => {
          if (!live) return;
          setFiles(found);
          setError('');
          setUnopened(null);
        },
        (e) => live && setError(reason(e)),
      );
    void read();
    addEventListener('focus', read);
    return () => {
      live = false;
      removeEventListener('focus', read);
    };
  }, [revision]);
  const managed = useMemo(() => (files ?? []).filter((f) => isManaged(f.path)).length, [files]);
  const tree = useMemo(() => treeOf(shownFiles(files ?? [], every)), [files, every]);
  const isOpen = (node: TreeNode) => FOLDED.has(node.path) === turned.has(node.path);
  const toggle = (node: TreeNode) =>
    setTurned((current) => {
      const next = new Set(current);
      if (next.has(node.path)) next.delete(node.path);
      else next.add(node.path);
      return next;
    });
  /** The file the system's opener refused or would have run, offered in its folder instead. */
  const [unopened, setUnopened] = useState<string | null>(null);
  const failed = (e: unknown) => setError(reason(e));
  const openOwn = (path: string) =>
    void window.studio.openProjectFile(path).then(
      () => setUnopened(null),
      (e) => {
        failed(e);
        setUnopened(path);
      },
    );
  const draw = (nodes: TreeNode[], depth: number): React.ReactNode =>
    nodes.map((node) => {
      if (!node.file) {
        return (
          <li key={node.path}>
            <button type="button" className="code-folder" aria-expanded={isOpen(node)} style={{ paddingLeft: 8 + depth * 14 }} onClick={() => toggle(node)}>
              <ChevronRight size={12} />
              <Folder size={13} />
              <span>{node.name}</span>
            </button>
            {isOpen(node) && <ul>{draw(node.children, depth + 1)}</ul>}
          </li>
        );
      }
      const file = node.file;
      const kind = fileKind(node.path);
      const Icon = kind ? KINDS[kind].Icon : file.text ? FileCode : File;
      const ref = fileReference(node.path);
      const inStudio = file.text || kind === 'model';
      const stale = outdated(file, tr);
      return (
        <li key={node.path} className="code-row">
          <button
            type="button"
            className="code-file"
            aria-current={open === node.path ? 'page' : undefined}
            style={{ paddingLeft: 8 + depth * 14 }}
            data-tip={stale ?? (inStudio ? undefined : kind === 'blend' ? tr("Open in Blender") : tr("Opens in its own program"))}
            onClick={() => (inStudio ? onOpen(node.path) : openOwn(node.path))}
          >
            <Icon size={13} />
            <span>{node.name}</span>
            {stale ? <em className="code-kind outdated">{tr("Outdated")}</em> : kind && <em className="code-kind">{tr(KINDS[kind].label)}</em>}
          </button>
          <span className="code-actions">
            {ref && (
              <button type="button" className="icon-button" aria-label={tr("Add to your message")} data-tip={tr("Add to your message")} onClick={() => onReference(ref)}>
                <AtSign size={13} />
              </button>
            )}
            {kind === 'script' && (
              <button type="button" className="icon-button" aria-label={tr("Open in your editor")} data-tip={tr("Open in your editor")} onClick={() => openOwn(node.path)}>
                <ExternalLink size={13} />
              </button>
            )}
            <button type="button" className="icon-button" aria-label={tr("Show in folder")} data-tip={tr("Show in folder")} onClick={() => void window.studio.showProjectFile(node.path).catch(failed)}>
              <FolderOpen size={13} />
            </button>
          </span>
        </li>
      );
    });
  return (
    <div className="body code-files">
      <p className="note">{tr("The video's code, read-only. Open a file to read it beside the assistant.")}</p>
      {managed > 0 && (
        <p className="note">
          <button type="button" className="link" onClick={() => setEvery(!every)}>
            {every ? tr("Fold away what the Studio manages ({0})", { 0: managed }) : tr("Show every file, with what the Studio manages ({0})", { 0: managed })}
          </button>
        </p>
      )}
      {error && (
        <p className="callout" role="alert">
          <SystemMessage text={error} error />
          {unopened && <ShowInFolder path={unopened} onError={setError} />}
        </p>
      )}
      {files === null ? <p className="note">{tr("Looking for your files…")}</p> : <ul className="code-tree">{draw(tree, 0)}</ul>}
    </div>
  );
}
