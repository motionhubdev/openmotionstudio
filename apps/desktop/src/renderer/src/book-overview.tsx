import { ArrowRight, CheckCircle2, Circle, CircleAlert, Folder } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { PlaybookExample, PlaybookStatus, PlaybookTexts } from '../../shared/api';
import { Markdown } from './markdown';
import { ExampleStage, needLabel } from './playbook-page';
import { usePreferences } from './preferences';
import type { Player } from './preview';
import { reason } from './reason';
import './book-overview.css';

export function BookOverview({ status, texts, onMethod, onRules, onFilms, onSettings }: {
  status: PlaybookStatus;
  texts: PlaybookTexts | null;
  onMethod(): void;
  onRules(): void;
  onFilms(): void;
  onSettings(): void;
}) {
  const { t, chinese } = usePreferences();
  const { playbook, rules, needs, films, mine } = status;
  const [example, setExample] = useState<PlaybookExample | null>(null);
  const [problem, setProblem] = useState('');
  const [film, setFilm] = useState<Player['film']>(null);
  useEffect(() => {
    let current = true;
    setExample(null);
    setProblem('');
    void window.studio.playbookExample(mine ? { folder: playbook.folder } : { from: 'builtin', id: playbook.id }).then(
      result => { if (current) setExample(result); },
      error => { if (current) setProblem(reason(error)); },
    );
    return () => { current = false; };
  }, [mine, playbook.id, playbook.folder, playbook.example, playbook.updated, playbook.version]);

  const summary = (chinese && playbook.summary_zh) || playbook.summary;
  const inputs = texts?.chapters.find(chapter => chapter.heading === 'Inputs')?.text.replace(/<!--[\s\S]*?-->/g, '').trim();
  const preparation = !!inputs || playbook.leave.length > 0 || needs.length > 0;
  return (
    <div className="book-overview">
      <div className="bo-hero">
        <ExampleStage example={example} problem={problem} onFilm={setFilm} />
        <div className="bo-about">
          <h3>{example?.film ? t('Example: {0}', { 0: example.film }) : t('Playbook example')}</h3>
          {film && <span className="note">{film.width} × {film.height} · {film.fps} {t('fps')} · {t('{0} seconds', { 0: Math.round(film.seconds * 10) / 10 })}</span>}
          {summary && <p>{summary}</p>}
          {example && !example.film && example.unmet.length > 0 && (
            <p className="note">{t('This example plays without some of the media you provide for each film.')}</p>
          )}
          <button type="button" className="button" onClick={onMethod}>{t('Read the method')}<ArrowRight size={14} /></button>
        </div>
      </div>
      {preparation && (
        <section className="bo-section">
          <h3>{t('What to prepare')}</h3>
          {inputs && <Markdown source={inputs} />}
          {playbook.leave.map(path => <div className="bo-line" key={path}><Folder size={15} /><code>{path}</code></div>)}
          {needs.map(({ need, met }) => (
            <div className="bo-line" key={`${need.kind}-${need.provider}-${need.id}`}>
              {met === null ? <Circle size={15} /> : met ? <CheckCircle2 className="bo-ready" size={15} /> : <CircleAlert size={15} />}
              <span>{needLabel(need, t)}</span>
              {met === false ? <button type="button" className="quiet" onClick={onSettings}>{t('Set up')}</button> :
                <span className="note">{met ? t('set up') : t('Check manually')}</span>}
            </div>
          ))}
        </section>
      )}
      {rules.length > 0 && (
        <section className="bo-section">
          <div className="bo-heading">
            <h3>{t('House rules')}</h3>
            <button type="button" className="quiet" onClick={onRules}>{t('View rules')}<ArrowRight size={14} /></button>
          </div>
          <Markdown source={rules.slice(0, 3).map(rule => rule.text).join('\n')} />
        </section>
      )}
      {films.length > 0 && (
        <section className="bo-section">
          <div className="bo-heading">
            <h3>{t('Earlier films')}</h3>
            <button type="button" className="quiet" onClick={onFilms}>{t('View films')}<ArrowRight size={14} /></button>
          </div>
          <p>{films.slice(0, 3).map(item => item.name).join(' · ')}</p>
        </section>
      )}
    </div>
  );
}
