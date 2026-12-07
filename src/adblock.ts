// Ad blocker (from Zest's Ad Blocker extension). On a free Spotify account this stops audio,
// video, banner and home-page ads; on Premium there are none, so it does nothing.
//   1. asks Spotify's core for ads=0 (Spotify 1.3.12 ignores this one: the servers decide)
//   2. switches off every in-app ad manager and stops them from switching back on
//   3. switches off and empties every ad slot (audio, podcast, video, home, banners): at start,
//      whenever an ad lands in one, on every song change, and every 15 s
//   4. drops requests to ad servers and hides any ad / upsell that still renders
//   5. if an audio ad plays anyway: turns it down to nothing and brings your volume back after
/* eslint-disable @typescript-eslint/no-explicit-any */
import { ready } from './spotify/platform';

const log = (...a: unknown[]) => { try { console.debug('[lull] adblock:', ...a); } catch { /* ignore */ } };
const noop = () => {};
const asyncNoop = async () => {};
const tryRun = (label: string, fn: () => unknown) => {
  try {
    const r = fn() as any;
    if (r && typeof r.catch === 'function') r.catch((e: any) => log(label, 'failed', e?.message || e));
  } catch (e: any) { log(label, 'failed', e?.message || e); }
};

const HIDE = [
  '[data-testid="home-ads-container"]', '[data-testid="home-ad-card"]',
  '[data-testid="embedded-ad"]', '[data-testid="embedded-ad-carousel"]', '[data-testid="embedded-ad-html-display"]',
  '[data-testid="ad-companion-card"]', '[data-testid="canvas-ad-container"]', '[data-testid="video-player-ad-wrapper"]',
  '[data-testid="scroll-card-ad"]', '[data-testid="survey-ad"]', '[data-testid="leavebehind-advertiser"]',
  '[data-testid="sponsored-recommendation-modal-trigger"]', '[data-testid="upgrade-button"]',
  '[data-testid="upsell-download-app-button"]', '.main-leaderboardComponent-container', 'iframe[src*="leaderboard"]',
];
const AD_URL = /\/ads\/|\/ad-logic\/|\/ads-[a-z-]+\/|adeventtracker|doubleclick\.net|googlesyndication|\/pagead\//i;
const SLOTS = ['stream', 'preroll', 'hpto', 'leaderboard', 'embedded-npv', 'embedded-playlist', 'embedded-playlist-leavebehind',
  'podcast-preroll', 'podcast-postroll', 'podcast-midroll-1', 'podcast-midroll-2', 'podcast-midroll-3', 'podcast-midroll-4',
  'podcast-midroll-5', 'podcast-creator-sponsorship-1', 'podcast-creator-sponsorship-2',
  'podcast-episode-page', 'podcast-show-page', 'podcast-see-all'];

// ── 3. ad slots, straight to Spotify's core (its interface has no "switch off" call) ──
const te = new TextEncoder(), td = new TextDecoder();
const str = (field: number, v: string) => { const b = te.encode(v); return [(field << 3) | 2, b.length, ...b]; }; // protobuf string (< 128 bytes)
/** Slot names in a getAllSlotSettings reply: repeated { 1: name, … }. */
function slotNames(reply: ArrayBuffer | Uint8Array): string[] {
  const b = new Uint8Array(reply), out: string[] = [];
  for (let i = 0; i + 1 < b.length && b[i] === 10 && b[i + 1] < 128; i += 2 + b[i + 1]) {
    if (b[i + 2] === 10) out.push(td.decode(b.subarray(i + 4, i + 4 + b[i + 3])));
  }
  return out;
}
function guardSlots(P: any, core: any) {
  const t = P.ProductStateAPI?.productStateApi?.transport || P.Transport;
  const call = (service: string, method: string, bytes: number[] = []) =>
    Promise.resolve().then(() => t.callSingle({ service: `spotify.ads.esperanto.proto.${service}`, method, payload: new Uint8Array(bytes) }));
  const quiet = (p: Promise<unknown>) => { p.catch(() => { /* this account / version doesn't have that slot */ }); };
  const shut = (slot: string) => {
    quiet(call('Settings', 'updateSlotEnabled', str(1, slot))); // "enabled" left out = false
    quiet(call('Settings', 'updateAdServerEndpoint', [...str(1, slot), ...str(2, 'http://localhost/blocked')]));
    quiet(call('Slots', 'clearAllAds', str(1, slot)));
  };
  const watch = core?.subscribeToSlot?.bind(core);
  const watched = new Set<string>();
  const last = new Map<string, number>();
  const onSlot = (slot: string) => { // an ad landed (our own clearing reports here too, so not more than 1×/s)
    const now = performance.now();
    if (now - (last.get(slot) ?? -1e9) < 1000) return;
    last.set(slot, now);
    shut(slot);
  };
  const sweep = async () => {
    let names = SLOTS;
    try { names = [...new Set([...SLOTS, ...slotNames(await call('Settings', 'getAllSlotSettings') as ArrayBuffer)])]; } catch { /* use our list */ }
    for (const n of names) {
      shut(n);
      if (watch && !watched.has(n)) { watched.add(n); tryRun('watch ' + n, () => { watch(n, () => onSlot(n)); }); }
    }
  };
  void sweep();
  setInterval(sweep, 15_000);
  let uri = '';
  P.PlayerAPI.getEvents().addListener('update', (e: any) => {
    const u = e?.data?.item?.uri || '';
    if (u !== uri) { uri = u; void sweep(); }
  });
}

// ── 5. an ad that plays anyway ──
// Turned down to 1% (nothing you can hear) instead of 0: Spotify can pause an ad on a muted player.
const QUIET = 0.01;
let wanted: number | null = null; // your volume, while an ad is turned down
/** True while an ad is turned down: that volume isn't yours, so nothing should save or show it. */
export const adQuiet = () => wanted !== null;
export const isAd = (item: any) => !!item && (item.type === 'ad' || item.provider === 'ad' || String(item.uri || '').startsWith('spotify:ad:'));
function silenceAds(P: any) {
  const pb = P.PlaybackAPI;
  let vol = -1, inAd = false, back = 0;
  const set = (v: number) => tryRun('volume', () => pb.setVolume(v));
  const heard = (v: number) => {
    if (!(v >= 0 && v <= 1)) return;
    if (inAd) { if (v > QUIET + 0.005) { wanted = v; set(QUIET); } return; } // moved during the ad: that's the volume to come back to
    if (wanted === null) vol = v;
  };
  const check = (state: any) => {
    const ad = isAd(state?.item);
    if (ad === inAd) return;
    inAd = ad;
    window.clearTimeout(back);
    if (ad) {
      if (wanted === null && vol > QUIET) wanted = vol;
      if (wanted !== null) set(QUIET);
      log('an ad got through, turned down');
    } else if (wanted !== null) {
      const v = wanted;
      vol = v;
      set(v);
      back = window.setTimeout(() => { wanted = null; window.dispatchEvent(new Event('lull:ad-over')); }, 800); // let Spotify's volume events settle first
    }
  };
  pb.getEvents().addListener('volume', (e: any) => heard(Number(e?.data?.volume)));
  P.PlayerAPI.getEvents().addListener('update', (e: any) => check(e?.data ?? P.PlayerAPI.getState()));
  Promise.resolve(pb.getVolume()).then((v: number) => { heard(Number(v)); check(P.PlayerAPI.getState()); }).catch(() => {});
}

/** Call before Spotify's own scripts run (the CSS and network parts must be in place first). */
export function startAdblock() {
  // 4b. CSS first, so nothing flashes while the platform loads (Spotify's normal look, Ctrl+Shift+L)
  const style = document.createElement('style');
  style.id = 'lull-adblock';
  style.textContent = HIDE.join(',') + '{display:none !important}';
  (document.head || document.documentElement).appendChild(style);

  // 4a. network: answer ad requests with an empty reply
  const realFetch = window.fetch;
  window.fetch = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request)?.url;
    if (url && AD_URL.test(url)) return Promise.resolve(new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }));
    return realFetch.call(this, input, init);
  } as typeof window.fetch;

  ready.then(async (P) => {
    tryRun('silence ads', () => silenceAds(P)); // first: it needs none of the ad code below
    // 1. product state: ads = "0"
    const ps = P.ProductStateAPI;
    const psApi = ps?.productStateApi;
    const forceNoAds = () => { if (psApi) tryRun('ads override', () => psApi.putOverridesValues({ pairs: { ads: '0' } })); };
    forceNoAds();
    if (ps?.subValues) ps.subValues((v: any) => { if (v && v.ads !== undefined && v.ads !== '0') { log('ads flag flipped back on, forcing off'); forceNoAds(); } });

    // 2. ad managers
    const am = await P.AdManagers;
    const core = am?.inStreamApi?.adsCoreConnector;
    tryRun('guard slots', () => guardSlots(P, core));
    if (!am) { log('no ad managers in this Spotify version'); return; }
    const kill = (obj: any, label: string, disableName = 'disable', enableNames = ['enable']) => {
      if (!obj) return;
      if (typeof obj[disableName] === 'function') tryRun(label + '.' + disableName, () => obj[disableName]());
      for (const n of enableNames) if (typeof obj[n] === 'function') obj[n] = asyncNoop;
    };
    kill(am.audio, 'audio');
    kill(am.inStreamApi, 'inStream');
    kill(am.vto?.manager, 'videoTakeover');
    kill(am.embeddedAd?.embeddedAdManager, 'embeddedAd');
    kill(am.leaderboard, 'leaderboard', 'disableLeaderboard', ['enableLeaderboard', 'fetchAndDisplayLeaderboard', 'refreshLeaderboard', 'renderLeaderboard']);
    if (am.home) am.home.fetchHomeAd = async () => null;
    if (am.embeddedAd?.embeddedAdManager) am.embeddedAd.embeddedAdManager.fetchAd = async () => null;
    if (am.embeddedPlaylist?.embeddedPlaylistManager) am.embeddedPlaylist.embeddedPlaylistManager.fetchAd = async () => null;

    // Spotify's interface can't ask for ads or make new slots either
    if (core) {
      const dead = { cancel: noop };
      core.subscribeToSlot = () => dead;
      core.subscribeToInStreamAds = () => dead;
      for (const n of ['triggerSlot', 'fetchSlot', 'enableSlot', 'createSlot']) core[n] = asyncNoop;
    }
    log('active');
  }).catch((e) => log('failed', e));
}
