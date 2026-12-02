// Spotify's internal "platform" object (handed over by the hook lull.ps1 adds to Spotify's
// code) and small helpers around it. Everything here runs inside Spotify's own window, so it
// talks to Spotify the same way Spotify's own pages do: no Web API, no tokens, no rate limits.
/* eslint-disable @typescript-eslint/no-explicit-any */

export type Platform = Record<string, any>;

declare global {
  // eslint-disable-next-line no-var
  var __lull_platform: any;
  // eslint-disable-next-line no-var
  var __zest_platform: any;
  // eslint-disable-next-line no-var
  var __lull_gql: Record<string, any> | undefined;      // GraphQL definitions Spotify created so far
  // eslint-disable-next-line no-var
  var __zest_gql: Record<string, any> | undefined;
  // eslint-disable-next-line no-var
  var __lull_gql_hashes: Record<string, [string, string]> | undefined; // name → [kind, sha256], from lull.ps1
}

let platform: Platform | null = null;
let resolveReady!: (p: Platform) => void;
export const ready: Promise<Platform> = new Promise((r) => { resolveReady = r; });

function build(raw: any): Platform {
  const P: Platform = {};
  for (const key of Object.keys(raw)) {
    try {
      if (key.startsWith('get') && typeof raw[key] === 'function') P[key.slice(3)] = raw[key]();
      else P[key] = raw[key];
    } catch { /* some getters throw before login */ }
  }
  // most APIs live in a DI container keyed by Symbol.for("<Name>API")
  const reg = P.Registry;
  if (reg && reg._map) {
    for (const [sym] of reg._map.entries()) {
      const name = sym && sym.description;
      if (typeof name !== 'string' || !name.endsWith('API') || name in P) continue;
      try { P[name] = reg.resolve(sym); } catch { /* not available */ }
    }
  }
  return P;
}

(function wait() {
  const raw = globalThis.__lull_platform || globalThis.__zest_platform;
  if (!raw) { setTimeout(wait, 40); return; }
  try {
    platform = build(raw);
    // the player needs a moment after the platform appears
    const P = platform;
    const ok = () => !!(P.PlayerAPI && P.PlaybackAPI && P.LibraryAPI && P.GraphQLLoader);
    if (ok()) resolveReady(P);
    else { const t = setInterval(() => { if (ok()) { clearInterval(t); resolveReady(P); } }, 100); }
  } catch (e) { console.error('[lull] platform', e); setTimeout(wait, 500); }
})();

/** The platform if it's ready (else null). */
export const now = (): Platform | null => platform;

// ── GraphQL ──────────────────────────────────────────────────────────────────
let Ctor: any = null;
function defs(): Record<string, any> {
  return { ...(globalThis.__zest_gql || {}), ...(globalThis.__lull_gql || {}) };
}
/** A GraphQL query definition by name: one Spotify already made, or one built from lull.ps1's hash list. */
function def(name: string): any {
  const d = defs();
  if (d[name]) return d[name];
  const h = globalThis.__lull_gql_hashes?.[name];
  if (!h) return null;
  if (!Ctor) { const any = Object.values(d)[0]; if (any) Ctor = Object.getPrototypeOf(any).constructor; }
  if (!Ctor) return null;
  try { return new Ctor(name, h[0], h[1], null); } catch { return null; }
}

export class GqlMissing extends Error {}

export async function gql<T = any>(name: string, vars: Record<string, unknown>): Promise<T> {
  const P = await ready;
  const d = def(name);
  if (!d) throw new GqlMissing(`This Spotify version doesn’t have “${name}”. Run “lull apply” again.`);
  const res = await P.GraphQLLoader(d, vars, {});
  if (res?.errors?.length && !res.data) throw new Error(res.errors[0]?.message || 'Spotify didn’t answer');
  return res as T;
}

// ── small converters ────────────────────────────────────────────────────────
/** "spotify:image:abc" → https URL (other URLs pass through). */
export function imageUrl(u: string | null | undefined): string {
  if (!u) return '';
  if (u.startsWith('spotify:image:')) return 'https://i.scdn.co/image/' + u.slice(14);
  if (u.startsWith('spotify:mosaic:')) {
    const ids = u.slice(15).split(/[:,]/).filter(Boolean);
    return ids.length ? `https://mosaic.scdn.co/640/${ids.join('')}` : '';
  }
  return u;
}

/** Spotify id from a uri ("spotify:track:abc" → "abc"). */
export const idOf = (uri: string | null | undefined) => String(uri || '').split(':').pop() || '';
