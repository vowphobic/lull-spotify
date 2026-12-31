// Smooth endings: Spotify's crossfade always starts a fixed time before the end, so a long one brings
// the next song in while this one is still in full swing. Spotify also knows where each song winds down
// into the next (what its Mix playlists use), so for every song Lull sets the crossfade to start there:
// never longer than you picked, never so short it sounds like a cut.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { isFitted, settings } from './crossfade';
import { ready } from './spotify/platform';
import { getSp, updateSp, watchSp } from './spSettings';

const SHORTEST = 5000; // ms: Spotify's own usual blend

/** Crossfade length (ms) for a song of `songMs` that winds down at `startMs`, at most `maxMs`. */
export function fitFade(songMs: number, startMs: unknown, maxMs: number): number {
  const tail = songMs - Number(startMs ?? NaN);
  if (!Number.isFinite(tail) || tail <= 0) return maxMs; // Spotify doesn't know this one
  const ms = Math.round(Math.min(maxMs, Math.max(SHORTEST, tail)));
  return ms < maxMs && !isFitted(ms) ? ms + 10 : ms; // see isFitted
}

export function startSmoothFade() {
  ready.then(async (P: any) => {
    const s = await settings();
    if (!s) return;
    let timer = 0;
    let busy = false;
    let again = false;
    let done = ''; // the pair + setting already handled
    let wrote = 0; // and the length set for it
    const fits = new Map<string, number | null>(); // pair → where the first song winds down

    const later = (ms: number) => { clearTimeout(timer); timer = window.setTimeout(run, ms); };

    async function winddown(a: string, b: string): Promise<number | null> {
      const k = a + b;
      if (!fits.has(k)) {
        const t = await P.PlaylistMixingAPI.getAutoTransitionForTrackPair(a, b); // throws: asked again next time
        fits.set(k, t?.overlap?.startAMs == null ? null : Number(t.overlap.startAMs));
        if (fits.size > 100) fits.delete(fits.keys().next().value as string);
      }
      return fits.get(k) ?? null;
    }

    async function step() {
      const [on, ms] = await Promise.all([s!.on.getValue(), s!.ms.getValue()]);
      const sp = getSp();
      if (on && ms > 0 && !isFitted(ms) && ms / 1000 !== sp.fadeMax) updateSp({ fadeMax: ms / 1000 }); // a new pick
      const max = (isFitted(ms) ? sp.fadeMax || Math.ceil(ms / 1000) : ms / 1000) * 1000;
      if (!on || !max) return;
      if (!sp.smoothFade) { if (isFitted(ms)) await s!.ms.setValue(max); done = ''; return; }

      const st = P.PlayerAPI.getState();
      const a = st?.item;
      const b = P.PlayerAPI.getQueue()?.queued?.[0] || P.PlayerAPI.getQueue()?.nextUp?.[0];
      const song = Number(a?.duration?.milliseconds ?? a?.duration) || 0;
      if (!song || !String(a?.uri).startsWith('spotify:track:')) return; // ads, podcasts, your own files
      const key = `${a.uid || a.uri}|${b?.uri}|${max}`;
      if (key === done && ms === wrote) return;
      const pos = () => { const n = P.PlayerAPI.getState(); return (Number(n.positionAsOfTimestamp) || 0) + (n.isPaused ? 0 : Date.now() - Number(n.timestamp)); };
      // leave a running fade alone: wait until the song before is gone, and never change one about to start
      if (pos() < max + 1000) { if (!st.isPaused) later(max + 1500 - pos()); return; }
      if (song - pos() < max + 3000) return;

      const next = String(b?.uri || '');
      const start = next.startsWith('spotify:track:') && Number(st.repeat) !== 2 ? await winddown(a.uri, next) : null;
      const now = P.PlayerAPI.getState();
      if (now?.item?.uri !== a.uri) { again = true; return; } // changed while asking
      if (song - pos() < max + 3000) return;
      const want = fitFade(song, start, max);
      const cur = await s!.ms.getValue();
      if (cur !== ms) { again = true; return; } // you moved the slider meanwhile
      if (cur !== want) await s!.ms.setValue(want);
      done = key;
      wrote = want;
    }

    async function run() {
      if (busy) { again = true; return; }
      busy = true;
      try { await step(); } catch (e) { console.warn('[lull] smooth fade', e); }
      busy = false;
      if (again) { again = false; later(500); }
    }

    const events = P.PlayerAPI.getEvents();
    events.addListener('update', () => later(400));
    events.addListener('queue_update', () => later(400));
    s.ms.subValue(() => later(400));
    s.on.subValue(() => later(400));
    watchSp(() => later(400));
  }).catch((e) => console.warn('[lull] smooth fade', e));
}
