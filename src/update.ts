// "A new version is out" for Lull on Spotify. lull.ps1 / lull.sh record which GitHub version is
// installed (window.__lull_local.install); this compares it with the newest one on GitHub every few
// hours and drives Lull's own update pill, a popup, and Settings → About.
//
// Update now: downloads the new Lull (dist/lull.js + lull.css at that exact GitHub commit), keeps it
// in Spotify's storage and reloads Spotify's page; public/loader.js runs it from then on. No
// PowerShell or Terminal needed. When a new version also changes what "lull apply" sets up
// (applyLevel in package.json), the button copies "lull update" instead.
import type { UpdateState } from '@lull/types';
import { notify } from '@lull/components/notifications/notify';
import { localInfo } from './media';
import { ready } from './spotify/platform';
import { terminal } from './os';

const KEY = 'lull.sp.update';
const SWAP = 'lull.sp.swap';
const NOTIFIED = 'lull.sp.update.told';
const EVERY = 6 * 3600_000;
const FIRST_DELAY = 20_000;
const info = localInfo();
const install = info.install || null;
const applyLevel = Number(info.applyLevel) || 0;
/** The version running now: a downloaded one (loader.js) or the installed one. */
const running = (window as unknown as { __lull_swapped?: string }).__lull_swapped || install?.sha || '';

let state: UpdateState = { status: install ? 'idle' : 'dev', version: null, progress: 0, error: null, repo: install?.repo || null };
const listeners = new Set<(s: UpdateState) => void>();
const set = (patch: Partial<UpdateState>) => {
  state = { ...state, ...patch };
  for (const l of [...listeners]) { try { l(state); } catch { /* ignore */ } }
  return state;
};

// `for`: the version running when GitHub was asked; after an update the old answer no longer counts
interface Cached { at: number; sha: string; version: string | null; level?: number; for?: string }
const readCache = (): Cached | null => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
let latest: Cached | null = null;
const inApp = (c: Cached | null) => !!c && (c.level ?? 1) <= applyLevel;

/** The update button's text (pill and Settings → About). */
export const updateLabel = 'Update now';
export const updateHint = 'A new version is out. Press Update now: Lull reloads with it in a few seconds.';

const apply = (c: Cached) => {
  latest = c;
  if (!install || c.sha === running) return set({ status: 'latest', version: null, error: null });
  const s = set({ status: 'ready', version: c.version, error: null });
  // a popup once per new version (the pill stays until you update)
  try {
    if (localStorage.getItem(NOTIFIED) !== c.sha) {
      localStorage.setItem(NOTIFIED, c.sha);
      notify({
        app: 'LULL', icon: '⬆️', durationMs: 15000,
        title: c.version ? `Lull on Spotify ${c.version} is out` : 'A new Lull on Spotify is out',
        body: inApp(c) ? 'Click here to update now.' : `Click to copy “lull update”, then paste it into ${terminal}.`,
        onClick: () => { installUpdate().catch(() => {}); },
      });
    }
  } catch { /* ignore */ }
  return s;
};

let checking: Promise<UpdateState> | null = null;
export function checkUpdate(force = true): Promise<UpdateState> {
  if (!install) return Promise.resolve(state);
  const cached = readCache();
  if (!force && cached && cached.for === running && Date.now() - cached.at < EVERY) return Promise.resolve(apply(cached));
  if (checking) return checking;
  set({ status: 'checking' });
  checking = (async () => {
    try {
      const r = await fetch(`https://api.github.com/repos/${install.repo}/commits/${install.branch || 'main'}`, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
      if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
      const sha = String((await r.json())?.sha || '');
      if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('no version on GitHub');
      let version: string | null = null;
      let level = 1;
      if (sha !== running) {
        try {
          const p = await fetch(`https://raw.githubusercontent.com/${install.repo}/${sha}/package.json`, { cache: 'no-store' });
          if (p.ok) { const j = await p.json(); version = String(j?.version || '') || null; level = Number(j?.applyLevel) || 0; }
        } catch { /* the version number is only a nicety */ }
      }
      const c: Cached = { at: Date.now(), sha, version, level, for: running };
      try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* ignore */ }
      return apply(c);
    } catch (e) {
      return set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
    } finally { checking = null; }
  })();
  return checking;
}

async function copyCommand(): Promise<boolean> {
  let copied = false;
  try { const P = await ready; await P.ClipboardAPI.copy('lull update'); copied = true; }
  catch { try { await navigator.clipboard.writeText('lull update'); copied = true; } catch { /* ignore */ } }
  notify({
    app: 'LULL', icon: '⬆️', durationMs: 9000,
    title: copied ? 'Copied “lull update”' : `Run “lull update” in ${terminal}`,
    body: copied ? `This update needs ${terminal} once: paste it there and press Enter. Spotify restarts with the new version.` : 'Spotify restarts with the new version.',
  });
  return copied;
}

const dropSwap = () => { try { localStorage.removeItem(SWAP); localStorage.removeItem(`${SWAP}.js`); localStorage.removeItem(`${SWAP}.css`); } catch { /* ignore */ } };

let installing = false;
/** The Update button: download the new Lull and reload, or copy "lull update" when that's needed. */
export async function installUpdate(): Promise<boolean> {
  if (!install || installing) return false;
  const c = latest && latest.sha !== running ? latest : null;
  if (!c || !inApp(c)) return copyCommand();
  installing = true;
  set({ status: 'downloading', progress: 0 });
  notify({ app: 'LULL', icon: '⬆️', durationMs: 6000, title: 'Updating Lull on Spotify…', body: 'Lull reloads by itself in a few seconds.' });
  try {
    const base = `https://raw.githubusercontent.com/${install.repo}/${c.sha}/dist`;
    const get = async (f: string) => { const r = await fetch(`${base}/${f}`, { cache: 'no-store' }); if (!r.ok) throw new Error(`GitHub answered ${r.status}`); return r.text(); };
    const [js, css] = await Promise.all([get('lull.js'), get('lull.css')]);
    if (js.length < 100_000 || !js.slice(0, 200).includes('__lull_running')) throw new Error('the download looks incomplete');
    dropSwap();
    localStorage.setItem(`${SWAP}.js`, js);
    localStorage.setItem(`${SWAP}.css`, css);
    localStorage.setItem(SWAP, JSON.stringify({ sha: c.sha, version: c.version, from: install.sha, level: c.level ?? 1, tries: 0 }));
    set({ progress: 1 });
    window.setTimeout(() => location.reload(), 600);
    return true;
  } catch (e) {
    installing = false;
    dropSwap();
    set({ status: 'ready', error: null });
    console.warn('[lull] update download failed', e);
    return copyCommand();
  }
}

/** A downloaded version that's up and running: it no longer counts as a failed start. */
function markStarted() {
  if (running === install?.sha || !document.querySelector('#lull-root .app-main')) return;
  try {
    const m = JSON.parse(localStorage.getItem(SWAP) || 'null');
    if (m && m.sha === running && m.tries) { m.tries = 0; localStorage.setItem(SWAP, JSON.stringify(m)); }
  } catch { /* ignore */ }
}

export const updateState = async () => state;
export function onUpdateState(cb: (s: UpdateState) => void) { listeners.add(cb); return () => { listeners.delete(cb); }; }

export function startUpdateChecks() {
  window.setTimeout(markStarted, 10_000);
  if (!install) return;
  window.setTimeout(() => { checkUpdate(false).catch(() => {}); }, FIRST_DELAY);
  window.setInterval(() => { checkUpdate(false).catch(() => {}); }, EVERY);
}
