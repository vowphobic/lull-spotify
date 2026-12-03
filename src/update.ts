// "A new version is out" for Lull on Spotify. lull.ps1 records which GitHub version is installed
// (window.__lull_local.install); this compares it with the newest one on GitHub every few hours and
// drives Lull's own update pill and Settings → About row. Updating itself needs PowerShell
// ("lull update"), so the button copies that command.
import type { UpdateState } from '@lull/types';
import { notify } from '@lull/components/notifications/notify';
import { localInfo } from './media';
import { ready } from './spotify/platform';
import { terminal } from './os';

const KEY = 'lull.sp.update';
const EVERY = 6 * 3600_000;
const FIRST_DELAY = 20_000;
const install = localInfo().install || null;

let state: UpdateState = { status: install ? 'idle' : 'dev', version: null, progress: 0, error: null, repo: install?.repo || null };
const listeners = new Set<(s: UpdateState) => void>();
const set = (patch: Partial<UpdateState>) => {
  state = { ...state, ...patch };
  for (const l of [...listeners]) { try { l(state); } catch { /* ignore */ } }
  return state;
};

// `for`: the version installed when GitHub was asked; after an update the old answer no longer counts
interface Cached { at: number; sha: string; version: string | null; for?: string }
const readCache = (): Cached | null => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
const apply = (c: Cached) => (install && c.sha !== install.sha
  ? set({ status: 'ready', version: c.version, error: null })
  : set({ status: 'latest', version: null, error: null }));

let running: Promise<UpdateState> | null = null;
export function checkUpdate(force = true): Promise<UpdateState> {
  if (!install) return Promise.resolve(state);
  const cached = readCache();
  if (!force && cached && cached.for === install.sha && Date.now() - cached.at < EVERY) return Promise.resolve(apply(cached));
  if (running) return running;
  set({ status: 'checking' });
  running = (async () => {
    try {
      const r = await fetch(`https://api.github.com/repos/${install.repo}/commits/${install.branch || 'main'}`, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
      if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
      const sha = String((await r.json())?.sha || '');
      if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('no version on GitHub');
      let version: string | null = null;
      if (sha !== install.sha) {
        try {
          const p = await fetch(`https://raw.githubusercontent.com/${install.repo}/${sha}/package.json`, { cache: 'no-store' });
          if (p.ok) version = String((await p.json())?.version || '') || null;
        } catch { /* the version number is only a nicety */ }
      }
      const c: Cached = { at: Date.now(), sha, version, for: install.sha };
      try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* ignore */ }
      return apply(c);
    } catch (e) {
      return set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
    } finally { running = null; }
  })();
  return running;
}

/** The update button: copies "lull update" (Spotify can't run it by itself). */
export async function installUpdate(): Promise<boolean> {
  let copied = false;
  try { const P = await ready; await P.ClipboardAPI.copy('lull update'); copied = true; }
  catch { try { await navigator.clipboard.writeText('lull update'); copied = true; } catch { /* ignore */ } }
  notify({
    app: 'LULL', icon: '⬆️', durationMs: 9000,
    title: copied ? 'Copied “lull update”' : `Run “lull update” in ${terminal}`,
    body: copied ? `Paste it into ${terminal} and press Enter. Spotify restarts with the new version.` : 'Spotify restarts with the new version.',
  });
  return copied;
}

export const updateState = async () => state;
export function onUpdateState(cb: (s: UpdateState) => void) { listeners.add(cb); return () => { listeners.delete(cb); }; }

export function startUpdateChecks() {
  if (!install) return;
  window.setTimeout(() => { checkUpdate(false).catch(() => {}); }, FIRST_DELAY);
  window.setInterval(() => { checkUpdate(false).catch(() => {}); }, EVERY);
}
