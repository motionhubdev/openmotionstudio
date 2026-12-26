import type { ChatItem } from '../../shared/api';
import { translate } from '../../shared/i18n';

/** Select a Studio-authored prompt. Never paste model prose, tool results or paths into the composer. */
export function nextPrompt(items: ChatItem[], language?: 'en' | 'zh'): string {
  const reply = items.findLast(item => item.kind === 'assistant' && item.text.trim() !== '');
  if (reply?.kind !== 'assistant') return '';
  const text = reply.text.slice(-6000).replace(/[*_`]/g, '');
  const request = items.findLast(item => item.kind === 'user')?.text ?? '';
  const words = request.replace(/https?:\/\/\S+|\/\w[\w-]*|\S+\.\w+\b/g, '').trim();
  const chinese = language ? language === 'zh' : /\p{Script=Han}/u.test(/[a-z\p{Script=Han}]/iu.test(words) ? words : text);
  const t = (key: string, values?: Record<string, string | number>) => translate(key, chinese, values);
  const used = (name: string) => items.some(item => item.kind === 'tool' && item.name === name && item.result?.ok);

  // Recognize the deliverables in a closing recommendation, not an arbitrary instruction following it.
  const step = [...text.matchAll(/(?:下一步|接下来建议|next step|next,|i recommend)[:：\s]*([^。！？.!?\n]{1,120})/gi)].at(-1)?.[1];
  if (step) {
    const views = /三视图|character turnaround|three[- ]view/i.test(step);
    const visuals = /关键视觉|关键画面|key visuals?|style frames?/i.test(step);
    if (views && visuals) {
      const count = /([一二三四五六七八九十]|\b\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:张关键(?:视觉|画面)|key visuals?|style frames?)/i.exec(step)?.[1]?.toLowerCase();
      const n = count && (Number(count) || '一二三四五六七八九十'.indexOf(count) + 1 || 'one two three four five six seven eight nine ten'.split(' ').indexOf(count) + 1);
      if (n && n >= 2 && n <= 10) return t('Sketch out a character turnaround and {count} key visuals.', { count: n });
      return t('Sketch out a character turnaround and key visuals.');
    }
    if (views) return t('Design front, side and back views of this character.');
    if (visuals) return t('Describe the composition and lighting for each key visual.');
    if (/分镜|storyboard|shot list/i.test(step)) return t('Turn this idea into a shot list with timings.');
  }

  if (/音乐|配乐|soundtrack|music/i.test(request + text) && /\.(?:wav|mp3|m4a|ogg)\b/i.test(text))
    return t('Mark the beats and transitions in this track and suggest what to listen for.');
  if (used('generate_image') && /角色|人物|character/i.test(request + text))
    return t('Plan a short music video featuring this character.');
  if ((used('study_reference') || /拆解|分析|analy[sz]|breakdown/i.test(text)) && /主角|角色|character|protagonist/i.test(text))
    return t('Design an original character inspired by this visual style.');
  if (used('study_reference') || /video-breakdown/i.test(request))
    return t('Turn the analysis into a shot list for an original short.');
  if (used('save_media') && /视频|影片|video|clip|\.mp4|\.webm/i.test(request + text))
    return t('Break down the shots, motion and musical timing of the downloaded video.');
  if (used('verify_film') || used('check')) return t('Review the pacing and suggest one improvement.');
  return t('What next step would you recommend, and why?');
}
