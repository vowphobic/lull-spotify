// Spotify's own crossfade (songs fade into each other), as one number: 0 = off, 1..12 seconds.
// Spotify keeps it as a switch plus a length in ms. Lull shows Spotify's value, changes that one, and
// follows changes made in Spotify's own settings. With smooth fades on, the length in Spotify is
// fitted to each song (src/smoothFade.ts) and the slider shows the longest it may get.
import { useCallback, useEffect, useRef, useState } from 'react';
import { notify } from '@lull/components/notifications/notify';
import { ready } from './spotify/platform';
import { getSp } from './spSettings';

export const CROSSFADE_MAX = 12;
interface Setting<T> { getValue(): Promise<T>; setValue(v: T): Promise<void>; subValue(fn: (v: T) => void): () => void }

/** Smooth fades write lengths that are never whole seconds; a person's pick always is. */
export const isFitted = (ms: number) => Number(ms) % 1000 !== 0;

export async function settings(): Promise<{ on: Setting<boolean>; ms: Setting<number> } | null> {
  const pb = (await ready).SettingsAPI?.playback;
  return pb?.audioCrossfade?.setValue && pb?.audioCrossfadeMs?.setValue ? { on: pb.audioCrossfade, ms: pb.audioCrossfadeMs } : null;
}
const toSeconds = (on: boolean, ms: number) => (on ? Math.min(CROSSFADE_MAX, Math.max(0, (isFitted(ms) && getSp().fadeMax) || Math.round(Number(ms) / 1000) || 0)) : 0);

// writes go to Spotify one after another, so the last position of the slider always wins
let chain: Promise<void> = Promise.resolve();
function write(sec: number): Promise<void> {
  const job = chain.then(async () => {
    const s = await settings();
    if (!s) throw new Error('Spotify has no crossfade setting');
    if (sec > 0) await s.ms.setValue(sec * 1000); // the length first, so it never starts with the old one
    if ((await s.on.getValue()) !== sec > 0) await s.on.setValue(sec > 0);
  });
  chain = job.catch(() => {});
  return job;
}

/** [seconds, change]. `seconds` is null while loading, or when this Spotify has no crossfade setting. */
export function useCrossfade(): [number | null, (sec: number) => void] {
  const [sec, setSec] = useState<number | null>(null);
  const next = useRef<number | null>(null); // moved, not in Spotify yet
  const timer = useRef(0);
  const alive = useRef(true);

  const load = useCallback(async () => {
    const s = await settings();
    if (!s) return;
    const [on, ms] = await Promise.all([s.on.getValue(), s.ms.getValue()]);
    if (alive.current && next.current === null) setSec(toSeconds(on, ms));
  }, []);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const v = next.current;
    if (v === null) return;
    write(v)
      .catch((e) => {
        console.warn('[lull] crossfade', e);
        notify({ app: 'SPOTIFY', icon: '⚠️', title: 'Couldn’t change crossfade', durationMs: 3000 });
      })
      .finally(() => { if (next.current === v) { next.current = null; load().catch(() => {}); } });
  }, [load]);

  useEffect(() => {
    alive.current = true;
    let gone = false;
    const offs: (() => void)[] = [];
    const again = () => { load().catch(() => {}); };
    load().catch((e) => console.warn('[lull] crossfade', e));
    settings().then((s) => { if (s && !gone) offs.push(s.on.subValue(again), s.ms.subValue(again)); }).catch(() => {});
    return () => { gone = true; alive.current = false; flush(); offs.forEach((off) => off()); };
  }, [load, flush]);

  const change = useCallback((v: number) => {
    const n = Math.min(CROSSFADE_MAX, Math.max(0, Math.round(v)));
    next.current = n;
    setSec(n);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 250); // not on every step of a drag
  }, [flush]);

  return [sec, change];
}
