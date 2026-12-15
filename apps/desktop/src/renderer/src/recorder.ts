import { useCallback, useEffect, useRef, useState } from 'react';
import type { TakeDone } from '../../shared/api';
import { silence } from './preview';
import { reason } from './reason';

// The microphone, as a take is recorded from it (docs/tech/your-own-voice.md, "Microphone"): the devices, one opened as
// it gives its sound (no noise suppression, gain or echo cancellation: the raw take is kept and cleaned later), its
// level and clipping, and a take captured as Opus in WebM until it is stopped, cancelled, or the device goes. Only the
// Studio's own page may open it (ADR 0057).

/** A take stops by itself at this length, under what the Studio keeps of one line (MAX_TAKE in recording.ts). */
export const LONGEST_TAKE = 290;
/** A sample this close to full scale clipped. */
const CLIP = 0.999;
/** Quieter than this, in dBFS, the meter shows nothing. */
export const FLOOR_DB = -60;

export interface MicrophoneDevice {
  id: string;
  /** The system's name for it; empty until the Studio may use a microphone. */
  label: string;
}

/** The microphones the system offers; their names show once the Studio may use one. */
export async function microphones(): Promise<MicrophoneDevice[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((device) => device.kind === 'audioinput' && device.deviceId && device.deviceId !== 'default' && device.deviceId !== 'communications')
    .map((device) => ({ id: device.deviceId, label: device.label }));
}

/** Why the microphone gave no sound, in words the person can act on. */
export function microphoneTrouble(error: unknown): string {
  const name = (error as { name?: string } | null)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'The Studio may not use the microphone. Allow OpenMotionStudio in your system’s privacy settings for the microphone, then record again.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone is connected.';
  if (name === 'NotReadableError') return 'The microphone is in use by another app, or the system could not open it.';
  return reason(error);
}

/** A level in dBFS from a linear amplitude, never below -120. */
export const decibels = (amplitude: number): number => (amplitude > 0 ? Math.max(-120, 20 * Math.log10(amplitude)) : -120);

/** The meter's fill, 0 to 1, for a level in dBFS: FLOOR_DB is empty, full scale is full. */
export const meterFill = (db: number): number => Math.min(1, Math.max(0, (db - FLOOR_DB) / -FLOOR_DB));

/** The loudness and peak of a block of samples, and whether any clipped. */
export function levelOf(samples: Float32Array): { rms: number; peak: number; clipped: boolean } {
  let sum = 0;
  let peak = 0;
  for (const sample of samples) {
    const size = Math.abs(sample);
    sum += sample * sample;
    if (size > peak) peak = size;
  }
  return { rms: decibels(Math.sqrt(sum / Math.max(1, samples.length))), peak: decibels(peak), clipped: peak >= CLIP };
}

/** An open microphone: its stream, which device it is, and whether the one asked for was missing. */
export interface OpenMicrophone {
  stream: MediaStream;
  device: string | undefined;
  /** The device asked for is gone: the system's default was opened instead. */
  fellBack: boolean;
  /** The level now, and whether anything clipped since the last call. */
  level(): { rms: number; peak: number; clipped: boolean };
  close(): void;
}

/** Opens the microphone `device` (or the default), raw; a device that is gone falls back to the default. */
export async function openMicrophone(device?: string): Promise<OpenMicrophone> {
  const raw = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 };
  let stream: MediaStream;
  let fellBack = false;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: device ? { ...raw, deviceId: { exact: device } } : raw });
  } catch (error) {
    const name = (error as { name?: string }).name;
    if (!device || (name !== 'OverconstrainedError' && name !== 'NotFoundError')) throw error;
    stream = await navigator.mediaDevices.getUserMedia({ audio: raw });
    fellBack = true;
  }
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 2048;
  context.createMediaStreamSource(stream).connect(analyser);
  const block = new Float32Array(analyser.fftSize);
  return {
    stream,
    device: stream.getAudioTracks()[0]?.getSettings().deviceId,
    fellBack,
    level() {
      analyser.getFloatTimeDomainData(block);
      return levelOf(block);
    },
    close() {
      stream.getTracks().forEach((track) => track.stop());
      void context.close();
    },
  };
}

/** How a capture ended: stopped by the person, at its longest, or because the device went. */
export type CaptureEnd = 'stopped' | 'longest' | 'lost';

/** A take being captured from an open microphone. */
export interface Capture {
  /** Whether any sample of it clipped so far. */
  clipped(): boolean;
  /** Stops it: what was heard, its type as MediaRecorder names it, and how it ended. */
  stop(): void;
  /** Stops it and drops what was heard. */
  cancel(): void;
}

/**
 * Captures a take from `microphone` until it is stopped, LONGEST_TAKE passes or the device goes (what was heard then is
 * kept); `done` is told once, unless it was cancelled. The microphone is closed when it ends.
 */
export function capture(
  microphone: OpenMicrophone,
  done: (take: { audio: Uint8Array; type: string; end: CaptureEnd; clipped: boolean }) => void,
  failed: (error: unknown) => void,
): Capture {
  const type = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
  const recorder = new MediaRecorder(microphone.stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 256_000 });
  const chunks: Blob[] = [];
  let end: CaptureEnd | 'cancelled' = 'stopped';
  let clipped = false;
  // The meter's caller reads the level; the capture watches for clipping itself, so a take nobody watched is still told.
  const watch = setInterval(() => {
    if (microphone.level().clipped) clipped = true;
  }, 50);
  const longest = setTimeout(() => finish('longest'), LONGEST_TAKE * 1000);
  const track = microphone.stream.getAudioTracks()[0];
  const lost = () => finish('lost');
  track?.addEventListener('ended', lost);
  recorder.ondataavailable = (event) => event.data.size && chunks.push(event.data);
  recorder.onerror = (event) => failed((event as Event & { error?: unknown }).error ?? new Error('The microphone stopped recording.'));
  recorder.onstop = () => {
    clearInterval(watch);
    clearTimeout(longest);
    track?.removeEventListener('ended', lost);
    microphone.close();
    if (end === 'cancelled') return;
    const how = end;
    void new Blob(chunks, { type: recorder.mimeType })
      .arrayBuffer()
      .then((audio) => done({ audio: new Uint8Array(audio), type: recorder.mimeType, end: how, clipped }), failed);
  };
  function finish(how: CaptureEnd | 'cancelled') {
    if (recorder.state === 'inactive') return;
    end = how;
    recorder.stop();
  }
  recorder.start(1000);
  return { clipped: () => clipped, stop: () => finish('stopped'), cancel: () => finish('cancelled') };
}

/** Records `seconds` of the microphone, as for measuring a room: its bytes and type. */
export function recordFor(microphone: OpenMicrophone, seconds: number): Promise<{ audio: Uint8Array; type: string }> {
  return new Promise((resolve, reject) => {
    const taking = capture(microphone, ({ audio, type, end }) => (end === 'lost' ? reject(new Error('The microphone was disconnected.')) : resolve({ audio, type })), reject);
    setTimeout(() => taking.stop(), seconds * 1000);
  });
}

/** What a take of a line came to: the clip it made, and what the person should know of how it was taken. */
export interface Taken {
  done: TakeDone;
  end: CaptureEnd;
  clipped: boolean;
}

/**
 * Recording a take of one line at a time from `device` (none: the default): the film's sound stopped, the level read
 * while it runs, and the take sent to be made the line's clip when it stops. Leaving the view drops a take not stopped.
 */
export function useRecorder(device: string | undefined, handlers: {
  onSaved(taken: Taken): void;
  onError(message: string): void;
  /** Something to tell that is not a failure: the chosen microphone missing. */
  onNotice(message: string): void;
}) {
  const [take, setTake] = useState<{ line: string; since: number; saving: boolean } | null>(null);
  const [level, setLevel] = useState(-120);
  const [now, setNow] = useState(0);
  const live = useRef<{ capture: Capture; microphone: OpenMicrophone } | null>(null);
  const told = useRef(handlers);
  told.current = handlers;

  // The level and the clock, read on every frame while a take runs.
  useEffect(() => {
    if (!take || take.saving) return;
    let frame = 0;
    const read = () => {
      const current = live.current;
      if (current) setLevel(current.microphone.level().rms);
      setNow(Date.now());
      frame = requestAnimationFrame(read);
    };
    frame = requestAnimationFrame(read);
    return () => cancelAnimationFrame(frame);
  }, [take]);
  useEffect(() => () => {
    live.current?.capture.cancel();
    live.current = null;
  }, []);

  const start = useCallback(async (line: string) => {
    if (live.current) return;
    silence();
    let microphone: OpenMicrophone;
    try {
      microphone = await openMicrophone(device);
    } catch (error) {
      told.current.onError(microphoneTrouble(error));
      return;
    }
    if (microphone.fellBack) told.current.onNotice('The chosen microphone is not connected: recording from the system’s default.');
    const taking = capture(
      microphone,
      ({ audio, type, end, clipped }) => {
        live.current = null;
        setTake((was) => (was ? { ...was, saving: true } : was));
        window.studio.recordTake(line, audio, type).then(
          (done) => told.current.onSaved({ done, end, clipped }),
          (error) => told.current.onError(reason(error)),
        ).finally(() => setTake(null));
      },
      (error) => {
        live.current = null;
        setTake(null);
        told.current.onError(microphoneTrouble(error));
      },
    );
    live.current = { capture: taking, microphone };
    setTake({ line, since: Date.now(), saving: false });
    setNow(Date.now());
  }, [device]);
  const stop = useCallback(() => live.current?.capture.stop(), []);
  const cancel = useCallback(() => {
    live.current?.capture.cancel();
    live.current = null;
    setTake(null);
  }, []);
  return { take, level, seconds: take ? Math.max(0, (now - take.since) / 1000) : 0, start, stop, cancel };
}
