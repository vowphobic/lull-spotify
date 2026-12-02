// Ad blocker (from Zest's Ad Blocker extension). On a free Spotify account this stops audio,
// video, banner and home-page ads; on Premium there are none, so it does nothing.
//   1. tells Spotify's core the account has no ads (product state ads=0), and keeps it that way
//   2. switches off every in-app ad manager and stops them from switching back on
//   3. clears all ad slots (audio, podcast, video, home, banners)
//   4. drops requests to ad servers and hides any ad / upsell that still renders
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
  'podcast-midroll-5', 'podcast-creator-sponsorship-1', 'podcast-creator-sponsorship-2'];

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
    // 1. product state: ads = "0"
    const ps = P.ProductStateAPI;
    const psApi = ps?.productStateApi;
    const forceNoAds = () => { if (psApi) tryRun('ads override', () => psApi.putOverridesValues({ pairs: { ads: '0' } })); };
    forceNoAds();
    if (ps?.subValues) ps.subValues((v: any) => { if (v && v.ads !== undefined && v.ads !== '0') { log('ads flag flipped back on, forcing off'); forceNoAds(); } });

    // 2. ad managers
    const am = await P.AdManagers;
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

    // 3. ad slots in the core
    const core = am.inStreamApi?.adsCoreConnector;
    if (core) {
      const clearAll = () => SLOTS.forEach((s) => tryRun('clear ' + s, () => core.clearSlot(s)));
      clearAll();
      const dead = { cancel: noop };
      core.subscribeToSlot = (slot: string) => { tryRun('clear ' + slot, () => core.clearSlot(slot)); return dead; };
      core.subscribeToInStreamAds = () => dead;
      core.triggerSlot = asyncNoop;
      core.fetchSlot = asyncNoop;
      core.enableSlot = asyncNoop;
      setInterval(clearAll, 60_000); // anything queued since gets wiped too
    }
    log('active');
  }).catch((e) => log('failed', e));
}
