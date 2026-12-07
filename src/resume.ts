// Spotify opens where you left it: same volume, same song, paused at the exact second.
// Spotify mostly does this itself, but its volume can come back as 0 and its position can be a
// second or two off, so Lull keeps its own copy (localStorage) and puts things right at start.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { ready } from './spotify/platform';
import { adQuiet, isAd } from './adblock';

const VOL = 'lull.sp.volume';   // { v, muted }
const POS = 'lull.sp.resume';   // { uri, ms }
const GRACE = 6000;             // startup noise: don't save anything Spotify reports before this

const read = (k: string) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } };

export function startResume() {
  const t0 = performance.now();
  const settled = () => performance.now() - t0 > GRACE;
  const savedVol = read(VOL) as { v: number; muted?: boolean } | null;
  const savedPos = read(POS) as { uri: string; ms: number } | null;

  ready.then((P) => {
    const pb = P.PlaybackAPI, player = P.PlayerAPI;
    const mute = (() => { try { return pb.getMuteHelper?.(); } catch { return null; } })();
    const isMuted = () => { try { return !!mute?.isMuted?.(); } catch { return false; } };

    // ── volume ──
    const saveVol = async () => {
      if (!settled() || adQuiet()) return; // (an ad turned down isn't your volume)
      try { const v = Number(await pb.getVolume()); if (v >= 0 && v <= 1 && !adQuiet()) write(VOL, { v, muted: isMuted() }); } catch { /* */ }
    };
    try { pb.getEvents().addListener('volume', () => { void saveVol(); }); } catch { /* */ }
    window.addEventListener('lull:ad-over', () => { void saveVol(); });
    const fixVol = async () => {
      if (!savedVol || !(savedVol.v > 0) || savedVol.muted || adQuiet()) return;
      try {
        const v = Number(await pb.getVolume());
        if (isMuted()) mute?.unmute?.();
        if (!(v > 0.015) || isMuted()) /* 0, or 1% when Spotify was closed during an ad */ await pb.setVolume(savedVol.v);
      } catch { /* */ }
    };
    window.setTimeout(fixVol, 1500);
    window.setTimeout(fixVol, GRACE - 500); // in case something set it to 0 after the first check

    // ── song position ──
    const now = () => {
      const s = player.getState?.();
      const uri = s?.item?.uri;
      if (!uri) return null;
      const base = Number(s.positionAsOfTimestamp) || 0;
      const ms = s.isPaused ? base : base + (Date.now() - (Number(s.timestamp) || Date.now())) * (Number(s.speed) || 1);
      return { uri: String(uri), ms: Math.max(0, Math.round(ms)), paused: !!s.isPaused };
    };
    let restored = !savedPos;
    const savePos = () => {
      if (!restored) return; // don't overwrite the saved spot before it's been put back
      const n = now();
      if (n && !isAd(player.getState()?.item)) write(POS, { uri: n.uri, ms: n.ms });
    };
    const tryRestore = () => {
      if (restored) return true;
      const n = now();
      if (!n) return false;
      restored = true;
      if (n.uri === savedPos!.uri && n.paused && Math.abs(n.ms - savedPos!.ms) > 250) player.seekTo(savedPos!.ms).catch(() => {});
      return true;
    };
    if (!tryRestore()) {
      const t = window.setInterval(() => { if (tryRestore()) window.clearInterval(t); }, 200);
      window.setTimeout(() => { window.clearInterval(t); restored = true; }, 15000);
    }
    window.setInterval(savePos, 1000);
    try { player.getEvents().addListener('update', () => savePos()); } catch { /* */ }
    const bye = () => { savePos(); void saveVol(); };
    window.addEventListener('pagehide', bye);
    window.addEventListener('beforeunload', bye);
  }).catch(() => {});
}
