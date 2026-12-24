import { ArrowLeft, ArrowUpRight, Film, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { LibraryProject, PlaybookExample, PlaybookStatus, PlaybookTexts } from '../../shared/api';
import { CHAPTERS, ExampleStage, lineDiff } from './playbook-page';
import { SystemMessage, usePreferences } from './preferences';
import { reason } from './reason';
import './book-library.css';

type Props = { status: PlaybookStatus; disabled: boolean; onChanged(): void };

function FilmPreview({ folder, film }: { folder: string; film: LibraryProject }) {
  const [example, setExample] = useState<PlaybookExample | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let live = true;
    void window.studio.playbookExample({ folder }, film.path).then(
      result => { if (live) setExample(result); },
      error => { if (live) setProblem(reason(error)); },
    );
    return () => { live = false; };
  }, [folder, film.path]);
  return <ExampleStage example={example} problem={problem} cover={film.cover} onTime={() => {}} />;
}

export function BookFilms({ status, disabled, onChanged }: Props) {
  const { t, chinese } = usePreferences();
  const { playbook } = status;
  const [films, setFilms] = useState<LibraryProject[] | null>(null);
  const [current, setCurrent] = useState('');
  const [selected, select] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let live = true;
    void Promise.all([window.studio.projectLibrary(), window.studio.currentProject()]).then(([library, project]) => {
      if (!live) return;
      setCurrent(project?.path ?? '');
      setFilms(library.filter(film => film.film && !film.missing && film.origin?.folder === playbook.folder && film.origin.id === playbook.id)
        .sort((a, b) => Number(b.path === project?.path) - Number(a.path === project?.path) || b.lastOpened - a.lastOpened));
    }, error => { if (live) setProblem(reason(error)); });
    return () => { live = false; };
  }, [status]);
  const act = async (path: string, open: boolean) => {
    setBusy(true);
    setProblem('');
    try {
      if (open) {
        select('');
        await window.studio.openRecent(path);
      } else {
        await window.studio.setPlaybookExample(playbook.folder, path);
        onChanged();
      }
    } catch (error) { setProblem(reason(error)); }
    finally { setBusy(false); }
  };
  const summaries = new Map(status.films.map(film => [film.path, film.settled]));
  const watching = films?.find(film => film.path === selected);
  const actions = (film: LibraryProject) => (
    <div className="book-film-actions">
      {playbook.example === film.path ? <span className="note">{t('The example')}</span> : status.mine && (
        <button className="quiet" disabled={disabled || busy} onClick={() => void act(film.path, false)}>{t('Set as the example')}</button>
      )}
      {current !== film.path && <button className="quiet" disabled={disabled || busy} onClick={() => void act(film.path, true)}>{t('Open')}<ArrowUpRight size={14} /></button>}
    </div>
  );
  return <>
    {problem && <p role="alert" className="callout"><SystemMessage text={problem} error /></p>}
    {films?.length === 0 && <p className="note">{t('No film from it in your projects yet.')}</p>}
    {watching ? (
      <div className="book-film-preview">
        <div className="book-film-heading">
          <button className="icon-button" aria-label={t('Back to related films')} onClick={() => select('')}><ArrowLeft size={16} /></button>
          <strong className="verbatim">{watching.name}</strong>
          {actions(watching)}
        </div>
        <FilmPreview key={watching.path} film={watching} folder={playbook.folder} />
        {summaries.get(watching.path) && <p className="book-film-summary">{summaries.get(watching.path)}</p>}
      </div>
    ) : (
      <div className="book-film-grid">
        {films?.map(film => (
          <article key={film.path}>
            <button type="button" className="book-film-poster" aria-label={t('Preview {0}', { 0: film.name })} onClick={() => select(film.path)}>
              {film.cover ? <img src={film.cover} alt="" /> : <Film size={30} />}
              <span><Play size={16} fill="currentColor" /></span>
            </button>
            <div className="book-film-heading"><strong className="verbatim">{film.name}</strong>{film.path === current && <small>{t('Current film')}</small>}</div>
            <span className="note">{film.origin?.version && `v${film.origin.version} · `}{t('Last opened {0}', { 0: new Date(film.lastOpened).toLocaleDateString(chinese ? 'zh-CN' : 'en-US') })}</span>
            {summaries.get(film.path) && <p className="book-film-summary">{summaries.get(film.path)}</p>}
            {actions(film)}
          </article>
        ))}
      </div>
    )}
  </>;
}

export function BookHistory({ status, disabled, onChanged }: Props) {
  const { t } = usePreferences();
  const { playbook } = status;
  const [texts, setTexts] = useState<PlaybookTexts | null>(null);
  const [against, compare] = useState<number>();
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    if (!status.mine) return;
    setProblem('');
    void window.studio.playbookTexts({ folder: playbook.folder }, against).then(
      result => { if (live) setTexts(result); },
      error => { if (live) setProblem(reason(error)); },
    );
    return () => { live = false; };
  }, [status, against]);
  const restore = async (version: number) => {
    setBusy(true);
    setProblem('');
    try {
      if (await window.studio.revertPlaybook(playbook.folder, version)) {
        compare(undefined);
        onChanged();
      }
    } catch (error) { setProblem(reason(error)); }
    finally { setBusy(false); }
  };
  const versions = [...new Set([playbook.version, ...playbook.history.map(row => row.version), ...(texts?.versions ?? [])])].sort((a, b) => b - a);
  const changes = texts?.chapters.filter(chapter => chapter.previous !== undefined && chapter.previous !== chapter.text) ?? [];
  return <div className="book-versions">
    {problem && <p className="callout" role="alert"><SystemMessage text={problem} error /></p>}
    {versions.map(version => {
      const entries = playbook.history.filter(row => row.version === version).reverse();
      const kept = texts?.versions?.includes(version);
      const showing = version === against;
      return <section key={version}>
        <div className="book-version-heading">
          <strong className="mono">{`v${version}`}</strong>
          {version === playbook.version && <small>{t('Current version')}</small>}
          <span className="note">{entries[0]?.date}</span>
          {kept && <>
            <button className="quiet" aria-expanded={showing} onClick={() => compare(showing ? undefined : version)}>{t(showing ? 'Hide changes' : 'Show changes')}</button>
            <button className="quiet" disabled={disabled || busy} onClick={() => void restore(version)}>{t('Go back to this')}</button>
          </>}
        </div>
        {entries.map((row, index) => <p key={index}>{row.note}{row.project && <span className="note"> · {row.project}</span>}</p>)}
        {showing && texts?.against === version && <div className="book-version-compare">
          <span className="note">{t('Method changes from v{0} to v{1}', { 0: version, 1: playbook.version })}</span>
          {!changes.length && <p className="note">{t('No chapter changes.')}</p>}
          {changes.map(chapter => <div key={chapter.heading}>
            <strong>{CHAPTERS[chapter.heading] ? t(CHAPTERS[chapter.heading]!) : chapter.heading}</strong>
            <pre className="playbook-diff">{lineDiff(chapter.previous!, chapter.text).map((row, index) => <div key={index} className={row.kind}><span>{row.kind === 'added' ? '+' : row.kind === 'removed' ? '−' : ' '}</span>{row.line || ' '}</div>)}</pre>
          </div>)}
        </div>}
      </section>;
    })}
  </div>;
}
