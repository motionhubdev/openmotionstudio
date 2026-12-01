import { afterEach, describe, expect, it, vi } from 'vitest';
import { onSilence, silence } from '../preview';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('leaving a surface', () => {
  it('stops every video and sound on the page and what is held outside it, but leaves a silent loop that starts itself', () => {
    const paused: string[] = [];
    const media = (id: string, muted: boolean, autoplay: boolean) => ({ muted, autoplay, pause: () => paused.push(id) });
    const page = [
      media('template', false, false),
      media('muted template', true, false),
      media('sample', false, true),
      media('reel', true, true),
    ];
    vi.stubGlobal('document', { querySelectorAll: (selector: string) => (selector === 'video, audio' ? page : []) });
    const held = vi.fn();
    const stop = onSilence(held);

    silence();
    expect(paused).toEqual(['template', 'muted template', 'sample']);
    expect(held).toHaveBeenCalledTimes(1);

    stop();
    silence();
    expect(held).toHaveBeenCalledTimes(1);
  });
});
