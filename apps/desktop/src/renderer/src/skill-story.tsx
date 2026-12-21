import { ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Dialog } from './dialog';
import { Markdown } from './markdown';
import { usePreferences } from './preferences';
import { stories, vortex } from './skill-stories';

function Demo({ asset, poster, name, download }: { asset: string; poster: string; name: string; download: string[] }) {
  const { t, chinese } = usePreferences();
  const [animate, setAnimate] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const change = () => setAnimate(!media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  const playing = animate && !failed;
  return <figure>
    <div className="story-media" style={{ backgroundImage: `url("${poster}")` }}>
      <img loading="lazy" src={playing ? `https://openmotion.studio/skills/demos/${asset}.gif?v=1` : poster}
        alt={name} onError={() => setFailed(true)} />
      {asset === 'vortex' && <><span>{t('Original clip')}</span><span>{t('OMS remake')}</span></>}
      {asset === 'stillform' && <><span>{t('{0} s', {0: '0.08'})}</span><span>{t('{0} s', {0: '0.58'})}</span></>}
    </div>
    <figcaption>{name}
      <button className="quiet" onClick={() => { setFailed(false); setAnimate(!playing); }}>
        {failed ? t('GIF unavailable') + ' · ' + t('Retry') : playing ? t('Show still') : t('Play GIF')}
      </button>
      <a href={'https://openmotion.studio' + download[0]} target="_blank" rel="noreferrer">{download[chinese ? 2 : 1]} <ExternalLink size={12} aria-hidden /></a>
    </figcaption>
    {asset === 'stillform' && <small>{t('Ansel Adams · The Tetons—Snake River (1942)')}</small>}
  </figure>;
}

export function SkillStory({ id }: { id: string }) {
  const { chinese, t } = usePreferences();
  const [zoom, setZoom] = useState<number>();
  const story = stories.get(id);
  if (!story) return null;
  const selected = zoom === undefined ? undefined : story.frames[zoom];
  return <section className="skill-story">
    {(chinese ? story.zh : story.en).split(/^(\{\{[a-z]+\}\})$/m).map((part, index) => {
      if (part === '{{comparison}}') return <Demo key={part} download={['/skills/demos/solar-print.oms?v=1', 'Remake project', '下载复刻工程']} asset="vortex" poster={vortex} name="Let It Move · Solar Print" />;
      if (part === '{{demo}}') return <Demo key={part} download={story.download} asset={story.key} poster={story.poster}
        name={story.name[chinese ? 1 : 0] + ' · ' + story.length} />;
      if (part === '{{frames}}' || part === '{{strip}}') {
        const strip = part === '{{strip}}';
        return <div key={part} className={strip ? 'story-strip' : 'story-frames'}>
          {story.frames.map((frame, i) => <div key={frame.at}>
            <button type="button" onClick={() => setZoom(i)}>
              <img src={frame.image} alt={chinese ? frame.zh : frame.en} />
              <time>{t('{0} s', {0: frame.at.toFixed(2)})}</time>
            </button>
            {!strip && <div><strong>{chinese ? frame.zh : frame.en}</strong>
              <p>{chinese ? frame.captionZh : frame.caption}</p></div>}
          </div>)}
        </div>;
      }
      return part.trim() && <Markdown key={index} source={part.trim()} />;
    })}
    {selected && <Dialog label={chinese ? selected.zh : selected.en} onClose={() => setZoom(undefined)}>
      <div className="story-zoom">
        <img src={selected.image} alt={chinese ? selected.zh : selected.en} />
        <button className="button" onClick={() => setZoom(undefined)}>{t('Close')}</button>
      </div>
    </Dialog>}
  </section>;
}
