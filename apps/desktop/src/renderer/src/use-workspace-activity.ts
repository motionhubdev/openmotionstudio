import { useEffect, useMemo, useState } from 'react';
import type { BrowserState } from '../../shared/api';
import { usePreferences } from './preferences';
import type { Workspace } from './workspace-nav';

type Progress = { done: number; of: number };

export function useWorkspaceActivity() {
  const { t } = usePreferences();
  const [browser, setBrowser] = useState<Pick<BrowserState, 'driver' | 'seconds'>>();
  const [tools, setTools] = useState<string[]>([]);
  const [voice, setVoice] = useState<Progress>();

  useEffect(() => {
    // A live event takes precedence over a slower initial snapshot.
    let pending = true;
    const offBrowser = window.studio.onBrowserState(({ driver, seconds }) => {
      pending = false;
      setBrowser({ driver, seconds });
    });
    window.studio.browserState().then(({ driver, seconds }) => {
      if (pending) setBrowser({ driver, seconds });
    }, error => { if (pending) console.error(error); });

    const active = new Map<string, string>();
    const offAgent = window.studio.onAgentEvent(event => {
      if (event.type === 'tool' && ['voice_lines', 'search_motions', 'use_motion'].includes(event.name)) {
        active.set(event.id, event.name);
      } else if (event.type === 'end' && active.size) {
        active.clear();
      } else if (event.type !== 'tool-result' || !active.delete(event.id)) return;
      const names = [...active.values()];
      setTools(names);
      if (!names.includes('voice_lines')) setVoice(undefined);
    });
    // The same progress stream also carries narration initiated by the person.
    const offVoice = window.studio.onVoiceProgress(progress => {
      if ([...active.values()].includes('voice_lines')) setVoice(progress);
    });
    return () => {
      pending = false;
      offBrowser();
      offAgent();
      offVoice();
    };
  }, []);

  return useMemo(() => {
    const activity: Partial<Record<Workspace, string>> = {};
    const recording = browser?.driver === 'recording';
    if (recording) {
      const seconds = browser.seconds ?? 0;
      activity.browser = t('Recording {0}', { 0: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` });
    } else if (browser?.driver === 'agent') activity.browser = t('The agent is browsing');
    if (tools.includes('voice_lines')) {
      activity.voice = voice ? t('Voicing {0} of {1} lines', { 0: voice.done, 1: voice.of }) : t('Generating narration');
    }
    if (tools.includes('use_motion')) activity.motions = t('Adding a motion');
    else if (tools.includes('search_motions')) activity.motions = t('Searching for motions');
    return { activity, recording };
  }, [browser, tools, voice, t]);
}
