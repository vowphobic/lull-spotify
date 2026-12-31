// Lull's player, driven by Spotify. Spotify stays the one real player: its queue, shuffle,
// repeat, history, Connect devices and "Playing from <playlist>" all behave exactly as in
// Spotify. Lull's player store (usePlayer) becomes a mirror of Spotify's player, and its
// buttons (play, next, seek, shuffle…) send commands to Spotify.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useNowPlaying, usePlayer, useSettings } from '@lull/store';
import { engine, type RemoteClock } from '@lull/audio/engine';
import { RemoteModel } from '@lull/audio/spotifyRemote';
import { notify } from '@lull/components/notifications/notify';
import type { Track } from '@lull/types';
import { ready, type Platform } from './spotify/platform';
import { adQuiet } from './adblock';
import { fromPlatformTrack, type SpTrack } from './spotify/convert';
import { allLiked, ctxSizes } from './spotify/data';

const model = new RemoteModel();
let P: Platform | null = null;
let bpm = 110;
let lastVolumeFromSpotify = -1;

const bpmFor = (t: Track | null | undefined) => {
  const s = t?.id || t?.title || '';
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return 100 + (Math.abs(h) % 21);
};

/** Spotify's clock for Lull's engine: lyrics, widgets and visuals all read time from here. */
const clock: RemoteClock = {
  time: () => model.time(),
  duration: () => model.dur,
  paused: () => !model.playing,
  setVolume: (v) => {
    if (!P || !Number.isFinite(v)) return;
    if (Math.abs(v - lastVolumeFromSpotify) < 0.005) return; // that change came from Spotify itself
    lastVolumeFromSpotify = v;
    P.PlaybackAPI.setVolume(Math.max(0, Math.min(1, v))).catch(() => {});
  },
  bpm: () => bpm,
};

const uriOf = (t: Track | null | undefined) => (t ? t.uri || (t.remoteId ? 'spotify:track:' + t.remoteId : '') : '');
const same = (a: Track | null | undefined, b: Track | null | undefined) => !!a && !!b && uriOf(a) === uriOf(b) && ((a as SpTrack).uid || '') === ((b as SpTrack).uid || '');

function oops(title: string, e?: unknown) {
  console.warn('[lull]', title, e);
  try { notify({ app: 'SPOTIFY', icon: '⚠️', title, body: e instanceof Error ? e.message : undefined, durationMs: 3500 }); } catch { /* ignore */ }
}

// ── Spotify → Lull ─────────────────────────────────────────────────────────
const REPEAT = ['off', 'all', 'one'] as const;
let lastItemKey = '';
let pending = { uri: '', until: 0 }; // a song picked in Lull that Spotify hasn't confirmed yet

// Lyrics follow the song on screen, whatever changed it (a click here, Spotify, a skip): always that
// song's own, never the previous one's.
let lyricsUri = '';
function followLyrics(t: Track | null | undefined) {
  const uri = uriOf(t);
  if (!t || !uri || uri === lyricsUri) return;
  const first = !lyricsUri;
  lyricsUri = uri;
  if (first && useNowPlaying.getState().lyrics?.trackId === t.id) return; // restored session: already loaded
  useNowPlaying.getState().reloadLyrics(false, false).catch(() => {});
}

function canvasOf(item: any): string | undefined {
  const u = item?.metadata?.['canvas.url'];
  const kind = String(item?.metadata?.['canvas.type'] || '');
  return typeof u === 'string' && /^https:/.test(u) && /VIDEO/.test(kind) ? u : undefined;
}

function applyState(s: any) {
  if (!s) return;
  const ctx = s.context?.uri || '';
  const item = s.item;
  const track = item ? fromPlatformTrack(item, { ctx, ...(canvasOf(item) ? { canvas: canvasOf(item) } : {}) }) : null;
  const playing = !!item && !s.isPaused;
  const durS = (Number(s.duration) || 0) / 1000;
  const posMs = s.isPaused ? Number(s.positionAsOfTimestamp) || 0 : (Number(s.positionAsOfTimestamp) || 0) + (Date.now() - (Number(s.timestamp) || Date.now())) * (Number(s.speed) || 1);
  const posS = Math.max(0, Math.min(durS || Infinity, posMs / 1000));

  const key = item ? `${item.uri}|${item.uid || ''}` : '';
  // also when Lull shows another song than Spotify plays (a pick that didn't start), once a pick had its time
  const shown = usePlayer.getState().current;
  const waiting = !!pending.uri && pending.uri !== item?.uri && performance.now() < pending.until;
  const changed = key !== lastItemKey || (!waiting && !!track && uriOf(shown) !== uriOf(track));
  if (!waiting) pending.uri = '';
  lastItemKey = key;
  model.dur = durS;
  if (changed) model.snap(posS, playing); else model.correct(posS, playing);
  if (changed) bpm = bpmFor(track);

  const st = usePlayer.getState();
  const patch: Record<string, unknown> = { isPlaying: playing, duration: durS || track?.duration || 0, error: null };
  if (changed) {
    // keep the same object when Lull already shows this song (restored session) → no lyric reload flash
    const keep = st.current && track && uriOf(st.current) === uriOf(track);
    patch.current = keep ? { ...st.current, ...track } : track;
    patch.position = posS;
  }
  usePlayer.setState(patch);
  followLyrics(usePlayer.getState().current);
  // shuffle / repeat live in Spotify; show them in Lull's buttons (not while a click is on its way)
  const set = useSettings.getState();
  if (performance.now() < modeBusyUntil) { refreshQueue(s); return; }
  const repeat = REPEAT[Number(s.repeat) || 0] ?? 'off';
  if (set.settings.shuffle !== !!s.shuffle || set.settings.repeat !== repeat) {
    useSettings.setState({ settings: { ...set.settings, shuffle: !!s.shuffle, repeat } });
  }
  refreshQueue(s);
}

let queueTimer = 0;
function refreshQueue(state?: any) {
  clearTimeout(queueTimer);
  queueTimer = window.setTimeout(() => {
    if (!P) return;
    try {
      const s = state || P.PlayerAPI.getState();
      const q = P.PlayerAPI.getQueue() || {};
      const ctx = s?.context?.uri || '';
      const conv = (arr: any[], extra: Partial<SpTrack> = {}) => (arr || []).map((i: any) => fromPlatformTrack(i, { ctx, ...extra })).filter((t): t is SpTrack => !!t);
      const prev = conv((s?.previousItems || []).slice(-20));
      const queued = conv(q.queued, { queued: true } as any);
      const nextUp = conv((q.nextUp || []).slice(0, 80));
      const cur = usePlayer.getState().current;
      const list: Track[] = cur ? [...prev, cur, ...queued, ...nextUp] : [...queued, ...nextUp];
      const index = cur ? prev.length : -1;
      usePlayer.setState({ queue: list, original: list, index });
    } catch (e) { console.warn('[lull] queue', e); }
  }, 60);
}

// ── Lull → Spotify ─────────────────────────────────────────────────────────
const FEATURE = { featureIdentifier: 'lull' };
// shuffle / repeat clicks go to Spotify one after another (fast clicks must end where the button shows)
let modeChain: Promise<unknown> = Promise.resolve();
let modeBusyUntil = 0;
function sendMode(fn: () => Promise<unknown>, what: string) {
  modeBusyUntil = performance.now() + 1500;
  modeChain = modeChain.then(fn).catch((e: unknown) => oops(`Couldn’t change ${what}`, e)).finally(() => { modeBusyUntil = performance.now() + 600; });
}

async function playList(tracks: Track[], startIndex: number) {
  if (!P) P = await ready;
  const first = tracks[Math.max(0, Math.min(startIndex, tracks.length - 1))] as SpTrack | undefined;
  if (!first) return;
  usePlayer.setState({ current: first, isPlaying: true, position: 0, duration: first.duration || 0, error: null });
  pending = { uri: uriOf(first), until: performance.now() + 4000 };
  window.setTimeout(() => { if (P) applyState(P.PlayerAPI.getState()); }, 4100);
  followLyrics(first);
  try {
    // a song from a playlist / album / Liked Songs plays inside that context (like clicking it in Spotify)
    const ctx = first.ctx;
    const allSame = !!ctx && tracks.every((t) => !(t as SpTrack).ctx || (t as SpTrack).ctx === ctx);
    const size = ctx ? ctxSizes.get(ctx) : undefined;
    // the first songs of a playlist / Liked Songs, in order (the rest not loaded yet) count as the whole thing
    const prefix = tracks.every((t, i) => (t as SpTrack).ctxIndex === i);
    const whole = size == null || tracks.length >= size || prefix;
    if (ctx && allSame && whole && /^spotify:(playlist|album|artist|user:[^:]+:collection)/.test(ctx)) {
      const skipTo: Record<string, unknown> = { uri: uriOf(first) };
      if (first.uid) skipTo.uid = first.uid;
      if (Number.isInteger(first.ctxIndex)) skipTo.index = first.ctxIndex;
      await P.PlayerAPI.play({ uri: ctx }, FEATURE, { skipTo });
      return;
    }
    // any other list (search results, a mix of songs): play exactly those songs
    const uris = tracks.map(uriOf).filter((u) => u.startsWith('spotify:'));
    const at = Math.max(0, uris.indexOf(uriOf(first)));
    await P.PlayerAPI.play({ uri: 'spotify:app:lull', pages: [{ items: uris.slice(0, 1000).map((uri) => ({ uri })) }] }, FEATURE, { skipTo: { index: at } });
  } catch (e) {
    oops('Spotify couldn’t play that', e);
    pending.uri = '';
    applyState(P.PlayerAPI.getState()); // back to the song that's really on
  }
}

/** Play a whole context (Liked Songs, a playlist) from the top, or from a random song with shuffle on. */
export async function playContext(uri: string, total = 0) {
  if (!P) P = await ready;
  const shuffle = !!useSettings.getState().settings.shuffle;
  const opts: Record<string, unknown> = {};
  if (shuffle && total > 1) opts.skipTo = { index: Math.floor(Math.random() * total) };
  try {
    if (shuffle) await P.PlayerAPI.setShuffle(true).catch(() => {});
    await P.PlayerAPI.play({ uri }, FEATURE, opts);
  } catch (e) { oops('Spotify couldn’t play that', e); }
}

function installActions() {
  usePlayer.setState({
    async playTracks(tracks: Track[], startIndex = 0) {
      if (!Array.isArray(tracks) || !tracks.length) return;
      await playList(tracks, startIndex);
    },
    async playPreview(t: Track) { if (t) await playList([t], 0); },
    async playAt(index: number) {
      if (!P) return;
      const { queue, index: cur } = usePlayer.getState();
      const t = queue[index] as SpTrack | undefined;
      if (!t) return;
      if (index === cur) { P.PlayerAPI.seekTo(0).catch(() => {}); return; }
      try { await P.PlayerAPI.skipTo({ uri: uriOf(t), uid: t.uid }); }
      catch { await playList([t], 0); }
    },
    enqueue(t: Track, next = false) {
      if (!P || !t) return;
      const item = { uri: uriOf(t) };
      const q = P.PlayerAPI.getQueue?.() || {};
      const firstQueued = (q.queued || [])[0];
      const p = next && firstQueued
        ? P.PlayerAPI.insertIntoQueue([item], { before: { uri: firstQueued.uri, uid: firstQueued.uid } })
        : P.PlayerAPI.addToQueue([item]);
      Promise.resolve(p).then(() => refreshQueue(), (e: unknown) => oops('Couldn’t add that to the queue', e));
    },
    removeFromQueue(index: number) {
      if (!P) return;
      const t = usePlayer.getState().queue[index] as SpTrack | undefined;
      if (!t) return;
      if (!(t as any).queued) {
        notify({ app: 'QUEUE', icon: 'ℹ️', title: 'That song is part of what’s playing', body: 'Only songs you added to the queue can be taken out.', durationMs: 3200 });
        return;
      }
      P.PlayerAPI.removeFromQueue([{ uri: uriOf(t), uid: t.uid }]).then(() => refreshQueue(), (e: unknown) => oops('Couldn’t remove that from the queue', e));
    },
    async toggle() {
      if (!P) return;
      const s = P.PlayerAPI.getState();
      if (!s?.item) {
        // nothing loaded in Spotify yet → play your Liked Songs
        const liked = await allLiked().catch(() => []);
        if (liked.length) await playList(liked, 0);
        return;
      }
      usePlayer.setState({ isPlaying: !!s.isPaused });
      try { if (s.isPaused) await P.PlayerAPI.resume(); else await P.PlayerAPI.pause(); }
      catch (e) { oops('Spotify didn’t respond', e); }
    },
    async next() { if (P) await P.PlayerAPI.skipToNext().catch((e: unknown) => oops('Couldn’t skip', e)); },
    async prev() { if (P) await P.PlayerAPI.skipToPrevious().catch((e: unknown) => oops('Couldn’t go back', e)); },
    seek(t: number) {
      if (!P || !Number.isFinite(t)) return;
      const d = model.dur;
      const at = Math.max(0, d ? Math.min(t, d - 0.25) : t);
      model.snap(at, model.playing);
      usePlayer.setState({ position: at });
      P.PlayerAPI.seekTo(Math.round(at * 1000)).catch(() => {});
    },
    setShuffle(on: boolean) {
      if (!P) return;
      const s = useSettings.getState().settings;
      useSettings.setState({ settings: { ...s, shuffle: !!on } });
      sendMode(() => P!.PlayerAPI.setShuffle(!!on), 'shuffle');
    },
    cycleRepeat() {
      if (!P) return;
      const s = useSettings.getState().settings;
      const next = s.repeat === 'off' ? 'all' : s.repeat === 'all' ? 'one' : 'off';
      useSettings.setState({ settings: { ...s, repeat: next } });
      sendMode(() => P!.PlayerAPI.setRepeat(REPEAT.indexOf(next)), 'repeat');
    },
  } as any);
}

/** Wire Lull's player to Spotify. Call once, after Lull's store has loaded. */
export function startPlayerBridge() {
  installActions();
  engine.setRemote(clock);
  // coarse position for sliders / time labels (~4×/s)
  window.setInterval(() => {
    const st = usePlayer.getState();
    const t = model.time();
    if (Math.abs(t - st.position) >= 0.2) usePlayer.setState({ position: t });
    if (engine.remote !== clock) engine.setRemote(clock); // something else tried to take the clock
  }, 250);

  ready.then((platform) => {
    P = platform;
    const ev = P.PlayerAPI.getEvents();
    ev.addListener('update', (e: any) => { try { applyState(e?.data ?? P!.PlayerAPI.getState()); } catch (err) { console.warn('[lull] state', err); } });
    try { ev.addListener('queue_update', () => refreshQueue()); } catch { /* older Spotify */ }
    // volume: Spotify ↔ Lull's slider
    const syncVolume = (v: number) => {
      // at start Spotify sends -1 ("not known yet"); taken as a volume it was clamped to 0 and pushed back
      if (!Number.isFinite(v) || v < 0 || v > 1) return;
      if (adQuiet()) return; // an ad is turned down: the slider keeps your volume
      lastVolumeFromSpotify = v;
      const s = useSettings.getState().settings;
      if (Math.abs((s.volume ?? 0) - v) > 0.004) useSettings.setState({ settings: { ...s, volume: v } });
      engine.setVolume(v); // engine forwards to clock.setVolume → ignored (same value)
    };
    try { P.PlaybackAPI.getEvents().addListener('volume', (e: any) => syncVolume(Number(e?.data?.volume))); } catch { /* ignore */ }
    const readVolume = () => { P!.PlaybackAPI.getVolume().then(syncVolume).catch(() => {}); };
    readVolume();
    window.addEventListener('lull:ad-over', readVolume); // you may have moved it during the ad
    applyState(P.PlayerAPI.getState());
  }).catch((e) => console.error('[lull] player bridge', e));
}
