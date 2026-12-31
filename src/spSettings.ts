// Settings that only exist in Lull on Spotify, kept inside Lull's own settings under `sp`
// (so they're saved, synced to every open view and searchable like the rest).
import { useSettings } from '@lull/store';

export type CardId = 'npc' | 'pc' | 'wdg';
export interface SpLayout {
  side: 'left' | 'right';            // which side the cards sit on (lyrics take the other)
  width: number;                      // card column width, 0.7..1.4 (1 = Lull's normal)
  align: 'top' | 'center' | 'bottom'; // where the cards sit vertically
  order: CardId[];                    // top to bottom
  showCard: boolean;                  // the big Now Playing card (cover / GIF)
  showWidgets: boolean;               // the widget row
  gap: number;                        // space between the cards, px
}
export interface SpSettings {
  uiScale: number;                    // Lull's size in Spotify, 0.6..1.6 (1 = like the Lull app)
  layout: SpLayout;
  likedCover: string | null;          // your own Liked Songs cover (image, GIF or clip)
  smoothFade: boolean;                // crossfade starts where each song winds down (src/smoothFade.ts)
  fadeMax: number;                    // the crossfade you picked, seconds: the longest a smooth fade gets
}

export const DEFAULT_LAYOUT: SpLayout = { side: 'left', width: 1, align: 'top', order: ['npc', 'pc', 'wdg'], showCard: true, showWidgets: true, gap: 14 };
export const DEFAULT_SP: SpSettings = { uiScale: 1, layout: DEFAULT_LAYOUT, likedCover: null, smoothFade: true, fadeMax: 0 };
export const SCALE_MIN = 0.6;
export const SCALE_MAX = 1.6;

const clamp = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** Cleaned-up `sp` settings (missing or broken values get their defaults). */
export function readSp(raw: unknown): SpSettings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<SpSettings>;
  const l = (s.layout && typeof s.layout === 'object' ? s.layout : {}) as Partial<SpLayout>;
  const ids: CardId[] = ['npc', 'pc', 'wdg'];
  const order = Array.isArray(l.order) ? l.order.filter((x): x is CardId => ids.includes(x as CardId)) : [];
  for (const id of ids) if (!order.includes(id)) order.push(id);
  return {
    uiScale: clamp(s.uiScale, SCALE_MIN, SCALE_MAX, 1),
    smoothFade: s.smoothFade !== false,
    fadeMax: clamp(s.fadeMax, 0, 12, 0),
    likedCover: typeof s.likedCover === 'string' && s.likedCover ? s.likedCover : null,
    layout: {
      side: l.side === 'right' ? 'right' : 'left',
      width: clamp(l.width, 0.7, 1.4, 1),
      align: l.align === 'center' || l.align === 'bottom' ? l.align : 'top',
      order: [...new Set(order)],
      showCard: l.showCard !== false,
      showWidgets: l.showWidgets !== false,
      gap: clamp(l.gap, 4, 40, 14),
    },
  };
}

const rawSp = (st: { settings: unknown }) => (st.settings as { sp?: unknown } | null)?.sp;
export const getSp = () => readSp(rawSp(useSettings.getState() as { settings: unknown }));
export function useSp(): SpSettings {
  const raw = useSettings((st) => rawSp(st as { settings: unknown }));
  return readSp(raw);
}

export function updateSp(patch: Partial<Omit<SpSettings, 'layout'>> & { layout?: Partial<SpLayout> }) {
  const cur = getSp();
  const next: SpSettings = { ...cur, ...patch, layout: { ...cur.layout, ...(patch.layout || {}) } };
  try { (useSettings.getState().update as (p: unknown) => void)({ sp: next }); } catch (e) { console.warn('[lull] settings', e); }
}

/** Calls `fn` now and whenever the `sp` settings change. */
export function watchSp(fn: (s: SpSettings) => void) {
  let last = '';
  const run = () => {
    const s = getSp();
    const key = JSON.stringify(s);
    if (key !== last) { last = key; fn(s); }
  };
  run();
  return useSettings.subscribe(run);
}
