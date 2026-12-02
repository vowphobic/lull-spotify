// Lull's size inside Spotify ("Interface size" in Settings → Appearance).
// Spotify's window zoom also scales Lull, and many people run Spotify zoomed out (its
// "compact" setting). So while Lull is showing, Spotify's zoom is set to Lull's own size;
// Spotify's normal look (Ctrl+Shift+L) gets your Spotify zoom back. Ctrl + / Ctrl − while
// Lull is showing change Lull's size and are remembered.
import { useSettings } from '@lull/store';
import { ready } from './spotify/platform';
import { localInfo } from './media';
import { getSp, updateSp, watchSp, SCALE_MAX, SCALE_MIN } from './spSettings';

const KEY = 'lull.sp.spotifyZoom';
const LN = Math.log(1.2); // Chromium: each zoom step is ×1.2, Spotify counts levels in hundredths
export const levelOf = (scale: number) => Math.round((100 * Math.log(scale)) / LN);
export const scaleOf = (level: number) => Math.pow(1.2, level / 100);

let shown = true;
let target: number | null = null; // the level we asked Spotify for last

function spotifyLevel(fallback: number): number {
  const saved = Number(localStorage.getItem(KEY));
  if (localStorage.getItem(KEY) !== null && Number.isFinite(saved)) return saved;
  const fromApply = (localInfo() as { spotifyZoom?: number }).spotifyZoom;
  const v = typeof fromApply === 'number' && Number.isFinite(fromApply) ? fromApply : fallback;
  try { localStorage.setItem(KEY, String(v)); } catch { /* ignore */ }
  return v;
}

export function startZoom() {
  ready.then(async (P) => {
    const Z = P.ZoomAPI;
    const setting = P.SettingsAPI?.viewportZoom;
    if (!Z?.setZoomLevel || !Z.getZoomLevel) return;
    const start = Number(await Z.getZoomLevel()) || 0;
    spotifyLevel(start); // remember your Spotify zoom before Lull changes it

    const want = () => (shown ? levelOf(getSp().uiScale) : spotifyLevel(start));
    const apply = () => {
      const lvl = want();
      if (lvl === target) return;
      target = lvl;
      try { Z.setZoomLevel(lvl); } catch { /* ignore */ }
    };

    // Ctrl + / Ctrl − (Spotify's own shortcuts) or Spotify's Zoom setting
    setting?.subValue?.((v: unknown) => {
      const lvl = Number(v);
      if (!Number.isFinite(lvl) || lvl === target) return;
      target = lvl;
      if (shown) {
        const s = Math.min(SCALE_MAX, Math.max(SCALE_MIN, Math.round(scaleOf(lvl) * 100) / 100));
        if (Math.abs(s - getSp().uiScale) > 0.004) updateSp({ uiScale: s });
      } else {
        try { localStorage.setItem(KEY, String(lvl)); } catch { /* ignore */ }
      }
    });

    window.addEventListener('lull:shown', (e) => { shown = !!(e as CustomEvent<boolean>).detail; apply(); });
    const go = () => watchSp(() => apply());
    if (useSettings.getState().loaded) go();
    else { const off = useSettings.subscribe((st) => { if (st.loaded) { off(); go(); } }); }
  }).catch(() => {});
}
