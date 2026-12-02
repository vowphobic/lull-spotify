// window.lull — the bridge Lull's interface talks to (Lull's src/types.ts → LullAPI). In the
// real Lull app it's Electron; here every call is answered by Spotify (src/spotify/*) or kept in
// Spotify's browser storage. The connector pages (Spotify / Apple Music / SoundCloud accounts)
// have nothing to do here: you're already in Spotify.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { DEFAULT_SETTINGS, type LullAPI, type Scene, type Settings, type SpotifyStatus, type Track } from '@lull/types';
import * as sp from './spotify/data';
import { ready } from './spotify/platform';
import { bundledPath, bundledUrl, importDropped, isBundled, isMediaPath, localInfo, mediaUrlOf, pathForDropped, removeFile } from './media';
import { openGifPicker } from './gifPicker';
import { openFontPicker, removeFont } from './fontImport';
import { checkUpdate, installUpdate, onUpdateState, startUpdateChecks, updateState } from './update';
import { openExternal } from './host';

const K = { settings: 'lull.sp.settings', scene: 'lull.sp.scene:' };
const readJson = <T,>(key: string, fallback: T): T => { try { const s = localStorage.getItem(key); return s ? (JSON.parse(s) as T) : fallback; } catch { return fallback; } };
const writeJson = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { console.warn('[lull] storage', key, e); } };

type Listener<T> = (v: T) => void;
function emitter<T>() {
  const set = new Set<Listener<T>>();
  return {
    on(cb: Listener<T>) { if (typeof cb === 'function') set.add(cb); return () => { set.delete(cb); }; },
    emit(v: T) { for (const cb of [...set]) { try { cb(v); } catch (e) { console.warn('[lull] listener', e); } } },
    get size() { return set.size; },
  };
}
const noopOff = () => () => {};
const unavailable = (what: string) => Promise.reject(new Error(`[unavailable] ${what} isn’t part of Lull on Spotify.`));

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
function deepMerge<T>(a: T, b: unknown): T {
  const out: Record<string, unknown> = { ...(a as Record<string, unknown>) };
  for (const [k, v] of Object.entries(isObj(b) ? b : {})) out[k] = isObj(v) && isObj(out[k]) ? deepMerge(out[k], v) : v;
  return out as T;
}

// ── settings ────────────────────────────────────────────────────────────────
/** Defaults for a first start (you can change these in Lull's settings). */
const SP_DEFAULTS: Settings = deepMerge(DEFAULT_SETTINGS, { startView: 'nowplaying', onboarded: true });
/** Always true inside Spotify, whatever was saved. */
const FORCED: Partial<Settings> = {
  libraryFolders: [],
  onboarded: true,
  playWith: 'inapp',
  appleMusic: { enabled: false },
  // Search shows Spotify's own results (through the catalogue calls), nothing else
  services: { spotify: false, audius: false, archive: false, jamendo: false },
  soundcloud: { enabled: false, profile: '', saved: [] },
  jamendoClientId: '',
  musicApps: { follow: false, ignored: [] },
  // Lull's own EQ and fades only shape audio Lull plays itself (Spotify has its own)
  equalizer: { ...DEFAULT_SETTINGS.equalizer, enabled: false },
  crossfadeMs: 0,
  helper: { enabled: false, ai: false },
} as Partial<Settings>;
const LYRICS_FORCED = { aiGenerate: 'off', autoSync: false } as const;

function force(s: Settings): Settings {
  const out = deepMerge(s, FORCED);
  out.lyrics = { ...out.lyrics, ...LYRICS_FORCED };
  return out;
}
let settings: Settings = force(deepMerge(SP_DEFAULTS, readJson<Partial<Settings>>(K.settings, {})));
// First start: the custom GIF widget as you set it up in the Lull app (lull.ps1 brings its GIFs along)
(function seedWidget() {
  const app = localInfo().appWidget;
  if (!app || localStorage.getItem('lull.sp.widgetSeeded')) return;
  try { localStorage.setItem('lull.sp.widgetSeeded', '1'); } catch { /* ignore */ }
  if (settings.customWidget?.media?.length) return;
  const media = (Array.isArray(app.media) ? app.media : []).map((n) => bundledPath(String(n)));
  settings = force(deepMerge(settings, { customWidget: { ...app, media } }));
  writeJson(K.settings, settings);
})();
startUpdateChecks();
const settingsChanged = emitter<Settings>();

// ── Spotify account (for the Spotify settings page) ─────────────────────────
const statusChanged = emitter<SpotifyStatus>();
let status: SpotifyStatus = { configured: true, connected: true, canStream: true };
ready.then(async (P) => {
  try {
    const u = await P.UserAPI?.getUser?.();
    const product = String(P.initialProductState?.type || P.ProductStateAPI?.productStateApi?.getValues?.()?.type || '').toLowerCase();
    const img = (u?.images || []).slice().sort((a: any, b: any) => (b.width || 0) - (a.width || 0))[0]?.url;
    status = { configured: true, connected: true, canStream: true, user: { name: u?.displayName || P.username || 'You', product: product || 'premium', ...(img ? { image: img } : {}) } };
    statusChanged.emit(status);
  } catch { /* keep the plain status */ }
}).catch(() => {});

// ── live updates from Spotify (liked songs, playlists) ──────────────────────
const libraryChanged = emitter<Track[]>();
const playlistsChanged = emitter<Awaited<ReturnType<typeof sp.listPlaylists>>>();
let libTimer = 0;
let plTimer = 0;
ready.then((P) => {
  const onLib = () => {
    clearTimeout(libTimer);
    libTimer = window.setTimeout(() => { if (libraryChanged.size) sp.allLiked().then((t) => libraryChanged.emit(t)).catch(() => {}); }, 1200);
  };
  const onPl = () => {
    clearTimeout(plTimer);
    plTimer = window.setTimeout(() => { if (playlistsChanged.size) sp.listPlaylists().then((l) => playlistsChanged.emit(l)).catch(() => {}); }, 800);
  };
  try { P.LibraryAPI.getEvents().addListener('update', onLib); } catch { /* older Spotify */ }
  try { P.RootlistAPI.getEvents().addListener('update', onPl); } catch { /* older Spotify */ }
  try { P.PlaylistAPI.getEvents().addListener('update', onPl); } catch { /* older Spotify */ }
}).catch(() => {});

// ── the API ─────────────────────────────────────────────────────────────────
function createShim() {
  return {
    // "Library" = your Liked Songs (Lull builds its Songs / Albums / Artists tabs from them)
    library: {
      get: () => sp.allLiked(),
      addFolder: async () => null,
      removeFolder: async () => {},
      rescan: () => sp.allLiked(),
      addFiles: async () => [] as Track[],
      onProgress: noopOff,
      onChanged: (cb: Listener<Track[]>) => libraryChanged.on(cb),
    },
    lyrics: {
      get: (track: Track, opts?: { online?: boolean; refresh?: boolean }) => sp.getLyrics(track, opts),
      save: async () => {},
      saveSync: async () => {},
    },
    aiLyrics: {
      status: async () => ({ modelReady: false, modelBytes: 0, model: '', busy: false }),
      run: async () => ({ ok: false as const, code: 'unavailable', message: 'AI lyrics aren’t part of Lull on Spotify.' }),
      cancel: async () => {},
      onProgress: noopOff,
    },
    scenes: {
      get: async (track: Track) => { const s = readJson<Scene | null>(K.scene + track.id, null); return s ? { ...s, trackId: track.id } : null; },
      save: async (track: Track, scene: Scene) => writeJson(K.scene + track.id, scene),
      remove: async (track: Track) => { try { localStorage.removeItem(K.scene + track.id); } catch { /* ignore */ } },
      openFolder: async () => {},
    },
    settings: {
      get: async () => settings,
      set: async (patch: Partial<Settings>) => {
        settings = force(deepMerge(settings, isObj(patch) ? patch : {}));
        writeJson(K.settings, settings);
        settingsChanged.emit(settings);
        return settings;
      },
      onChanged: (cb: Listener<Settings>) => settingsChanged.on(cb),
    },
    spotify: {
      status: async () => status,
      setClientId: async () => status,
      connect: async () => status,
      disconnect: async () => status,
      search: async () => [] as Track[], // Search already shows Spotify's results (catalog below)
      liked: (offset = 0, limit = 50) => sp.likedPage(offset, limit),
      setLiked: (track: Track, liked: boolean) => sp.setLiked(track, liked),
      areLiked: (ids: string[]) => sp.areLiked(ids),
      openApp: async () => {},
      onStatus: (cb: Listener<SpotifyStatus>) => statusChanged.on(cb),
      // no `player`: songs are played by src/player.ts, straight through Spotify
    },
    apple: {
      status: async () => ({ enabled: false, connected: false, storefront: null, subscription: false, error: null }),
      connect: () => unavailable('Apple Music'),
      disconnect: async () => ({ enabled: false, connected: false, storefront: null, subscription: false, error: null }),
      search: async () => [] as Track[],
      resolve: async () => null,
      play: async () => null,
      prepare: async () => null,
      queueNext: async () => null,
      pause: async () => null, resume: async () => null, seek: async () => null, setVolume: async () => null, stop: async () => null,
      lyrics: async () => null,
      onStatus: noopOff,
      onState: noopOff,
    },
    audius: { search: async () => [] as Track[], trending: async () => [] as Track[], streamUrl: () => '' },
    archive: { search: async () => [] as Track[], popular: async () => [], album: async () => [] as Track[], streamUrl: () => '' },
    jamendo: { search: async () => [] as Track[], popular: async () => [] as Track[], streamUrl: () => '', status: async () => ({ configured: false }) },
    // "the music catalogue" = Spotify's
    catalog: {
      search: (q: string, limit?: number) => sp.searchTracks(q, limit),
      searchAll: (q: string) => sp.searchAll(q),
      charts: (limit?: number) => sp.charts(limit),
      chartArtists: (limit?: number) => sp.chartArtists(limit),
      artist: (id: string) => sp.artistPage(id),
      album: (id: string) => sp.albumPage(id),
      previewUrl: (u: string) => String(u || ''),
    },
    system: {
      available: async () => false,
      sessions: async () => [],
      onSessions: noopOff,
      control: async () => false,
    },
    // your Spotify playlists (Your Library), edited in Spotify
    playlists: {
      list: () => sp.listPlaylists(),
      get: (id: string) => sp.getPlaylist(id),
      create: (o: { name: string; tracks?: Track[] }) => sp.createPlaylist(String(o?.name || 'My Playlist'), Array.isArray(o?.tracks) ? o.tracks : []),
      update: (id: string, patch: { name?: string; description?: string }) => sp.renamePlaylist(id, patch || {}),
      remove: (id: string) => sp.deletePlaylist(id),
      addTracks: (id: string, tracks: Track[], position?: number) => sp.addToPlaylist(id, Array.isArray(tracks) ? tracks : [], position),
      removeTracks: (id: string, ids: string[]) => sp.removeFromPlaylist(id, Array.isArray(ids) ? ids : []),
      move: (id: string, from: number, to: number) => sp.movePlaylistTrack(id, from, to),
      reorder: (id: string, targetId: string, place: 'before' | 'after') => sp.movePlaylistInLibrary(id, targetId, place),
      onChanged: (cb: Listener<Awaited<ReturnType<typeof sp.listPlaylists>>>) => playlistsChanged.on(cb),
    },
    // Lull's own likes aren't used: every song is a Spotify song, liked in Spotify
    likes: {
      list: async () => [] as Track[],
      set: async () => { throw new Error('Spotify songs are liked in your Spotify library.'); },
      onChanged: noopOff,
    },
    // "Add your own" lyric font: Lull's own window (Spotify can't open file pickers)
    fonts: {
      pick: () => openFontPicker(),
      remove: (file: string) => removeFont(file),
    },
    widgetMedia: {
      pick: () => openGifPicker(), // Spotify can't open the Windows file picker: Lull's own one
      import: (paths: string[]) => importDropped(Array.isArray(paths) ? paths : []),
      remove: async (p: string) => { if (!isBundled(p)) await removeFile(p); }, // folder GIFs stay in the folder
    },
    app: {
      version: async () => __LULL_SP_VERSION__,
      updateState,
      checkUpdate: () => checkUpdate(true),
      installUpdate,
      onUpdateState,
      openExternal: async (url: string) => openExternal(String(url || '')),
      openUserData: async () => {},
      takeOpenFiles: async () => [] as string[],
      onOpenFiles: noopOff,
      log: (...args: unknown[]) => { try { console.debug('[lull]', ...args.map(String)); } catch { /* ignore */ } },
      setBackground: () => {},
      copyText: async (text: string) => {
        try { const P = await ready; await P.ClipboardAPI.copy(String(text ?? '').slice(0, 100000)); return true; }
        catch { try { await navigator.clipboard.writeText(String(text ?? '')); return true; } catch { return false; } }
      },
    },
    pathForFile: (f: File) => pathForDropped(f),
    imageProxyUrl: (u: string) => String(u || ''),
    mediaUrl: (p: string) => {
      const s = String(p || '');
      if (isMediaPath(s)) return mediaUrlOf(s);
      if (isBundled(s)) return bundledUrl(s);
      if (/^(https?:|data:|blob:)/i.test(s)) return s;
      return '';
    },
  };
}

declare global { const __LULL_SP_VERSION__: string }

export function installShim() {
  (window as unknown as { lull: LullAPI }).lull = createShim() as unknown as LullAPI;
}
