// Lull's data calls (search, artist / album pages, charts, playlists, liked songs, lyrics)
// answered by Spotify's own internal APIs.
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { AlbumPage, ArtistPage, CatalogAlbum, CatalogArtist, CatalogSearch, Playlist, PlaylistSummary, RawLyrics, Track } from '@lull/types';
import { gql, idOf, imageUrl, ready } from './platform';
import { fromGqlAlbum, fromGqlArtist, fromGqlTrack, fromPlatformTrack, pickImages, type SpTrack } from './convert';

const TOP_50_GLOBAL = 'spotify:playlist:37i9dQZEVXbMDoHDwVN2tF';
const compact = <T,>(arr: readonly T[]) => arr.filter((x): x is NonNullable<T> => !!x);
const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
/** How many songs each loaded playlist / album / Liked Songs has: a list that's only part of one
 *  (a filtered view, Lull's Albums tab built from Liked Songs) plays as itself, not as the whole thing. */
export const ctxSizes = new Map<string, number>();

// ── search ──────────────────────────────────────────────────────────────────
export async function searchAll(q: string, limit = 20): Promise<CatalogSearch> {
  const query = String(q || '').trim();
  if (!query) return { tracks: [], artists: [], albums: [] };
  const r = await gql('searchDesktop', {
    searchTerm: query, offset: 0, limit, numberOfTopResults: 5,
    includeAudiobooks: false, includeArtistHasConcertsField: false, includePreReleases: false,
    includeLocalConcertsField: false, includeAuthors: false,
  });
  const s = r?.data?.searchV2 || {};
  const tracks = compact(list(s.tracksV2?.items).map((i: any) => fromGqlTrack(i?.item?.data)));
  const artists = compact(list(s.artists?.items).map((i: any) => fromGqlArtist(i)));
  const albums = compact(list(s.albumsV2?.items).map((i: any) => fromGqlAlbum(i)));
  // the top result first when it's an artist
  const top = s.topResultsV2?.itemsV2?.[0]?.item?.data;
  if (top?.uri?.startsWith('spotify:artist:')) {
    const i = artists.findIndex((a) => a.id === idOf(top.uri));
    if (i > 0) artists.unshift(...artists.splice(i, 1));
  }
  return { tracks, artists, albums };
}

export async function searchTracks(q: string, limit = 25): Promise<Track[]> {
  return (await searchAll(q, Math.min(50, limit))).tracks;
}

// ── artist ──────────────────────────────────────────────────────────────────
export async function artistPage(id: string): Promise<ArtistPage> {
  const uri = 'spotify:artist:' + idOf(id);
  const r = await gql('queryArtistOverview', { uri, locale: '', includePrerelease: false });
  const a = r?.data?.artistUnion;
  if (!a?.profile) throw new Error('That artist couldn’t be found.');
  const pics = pickImages(a.visuals?.avatarImage?.sources);
  const artist: CatalogArtist = {
    id: idOf(uri), name: a.profile.name || 'Unknown Artist',
    ...(pics.large ? { pictureUrl: pics.large, pictureThumbUrl: pics.thumb } : {}),
    ...(a.stats?.followers ? { fans: Number(a.stats.followers) } : {}),
    link: 'https://open.spotify.com/artist/' + idOf(uri),
  };
  const me = { name: artist.name, id: artist.id };
  const topTracks = compact(list(a.discography?.topTracks?.items).map((i: any, n: number) =>
    fromGqlTrack(i?.track, undefined, { ctx: uri, uid: i?.uid, ctxIndex: n })));
  // full discography (newest first); the overview's shelves if that query isn't there
  let albums: CatalogAlbum[] = [];
  try {
    const d = await gql('queryArtistDiscographyAll', { uri, offset: 0, limit: 100, order: 'DATE_DESC' });
    albums = compact((d?.data?.artistUnion?.discography?.all?.items || []).flatMap((i: any) => (i?.releases?.items || []).slice(0, 1)).map((x: any) => fromGqlAlbum(x, me)));
  } catch { /* fall back below */ }
  if (!albums.length) {
    const disc = a.discography || {};
    albums = compact(['albums', 'singles', 'compilations'].flatMap((k) => (disc[k]?.items || []).flatMap((i: any) => (i?.releases?.items || []).slice(0, 1))).map((x: any) => fromGqlAlbum(x, me)));
    albums.sort((x, y) => String(y.releaseDate || y.year || '').localeCompare(String(x.releaseDate || x.year || '')));
  }
  artist.albumCount = albums.length;
  const related = compact(list(a.relatedContent?.relatedArtists?.items).map((x: any) => fromGqlArtist(x))).slice(0, 12);
  return { artist, topTracks, albums, related };
}

// ── album ───────────────────────────────────────────────────────────────────
export async function albumPage(id: string): Promise<AlbumPage> {
  const uri = 'spotify:album:' + idOf(id);
  const first = await gql('getAlbum', { uri, locale: '', offset: 0, limit: 50 });
  const a = first?.data?.albumUnion;
  if (!a?.name) throw new Error('That album couldn’t be found.');
  const album = fromGqlAlbum({ ...a, uri }) as CatalogAlbum;
  const pics = pickImages(a.coverArt?.sources);
  const list = a.tracksV2 || a.tracks || {};
  const items: any[] = [...(list.items || [])];
  const total = Number(list.totalCount) || items.length;
  for (let off = items.length; off < total && off < 500; off += 50) {
    const more = await gql('getAlbum', { uri, locale: '', offset: off, limit: 50 }).catch(() => null);
    const m = more?.data?.albumUnion?.tracksV2?.items || more?.data?.albumUnion?.tracks?.items || [];
    if (!m.length) break;
    items.push(...m);
  }
  const tracks = compact(items.map((i: any, n: number) => fromGqlTrack(i?.track, { name: a.name, uri, pics }, { ctx: uri, uid: i?.uid, ctxIndex: n })));
  album.trackCount = tracks.length;
  ctxSizes.set(uri, tracks.length);
  const duration = tracks.reduce((s, t) => s + (t.duration || 0), 0);
  return { album, tracks, duration, ...(a.label ? { label: String(a.label) } : {}) };
}

// ── charts ──────────────────────────────────────────────────────────────────
export async function charts(limit = 50): Promise<Track[]> {
  return (await playlistTracks(TOP_50_GLOBAL, limit)).slice(0, limit);
}

let chartArtistCache: { at: number; list: CatalogArtist[] } | null = null;
export async function chartArtists(limit = 12): Promise<CatalogArtist[]> {
  if (chartArtistCache && Date.now() - chartArtistCache.at < 30 * 60_000) return chartArtistCache.list.slice(0, limit);
  const top = await charts(50);
  const ids = [...new Set(top.map((t) => t.artistId).filter((x): x is string => !!x))].slice(0, limit);
  const list = compact(await Promise.all(ids.map((id) => artistPage(id).then((p) => p.artist).catch(() => null))));
  chartArtistCache = { at: Date.now(), list };
  return list;
}

// ── playlists (Spotify's own: Your Library) ─────────────────────────────────
async function playlistTracks(uri: string, max = 10000): Promise<SpTrack[]> {
  const P = await ready;
  const out: SpTrack[] = [];
  const PAGE = 500;
  for (let off = 0; off < max; off += PAGE) {
    const r = await P.PlaylistAPI.getContents(uri, { offset: off, limit: Math.min(PAGE, max - off) });
    const items: any[] = r?.items || [];
    items.forEach((it, i) => { const t = fromPlatformTrack(it, { ctx: uri, ctxIndex: off + i }); if (t) out.push(t); });
    if (items.length < PAGE || off + items.length >= (r?.totalLength ?? 0)) break;
  }
  ctxSizes.set(uri, out.length);
  return out;
}

const plUri = (id: string) => (String(id).startsWith('spotify:') ? String(id) : 'spotify:playlist:' + id);

function summaryOf(p: any): PlaylistSummary {
  const pics = pickImages(p.images);
  const added = Date.parse(p.addedAt?.toString?.() || '') || 0;
  const s: PlaylistSummary = {
    id: idOf(p.uri), name: String(p.name || 'Playlist'), source: 'lull',
    mosaic: [], count: Number(p.totalLength) || 0, duration: Number(p.duration?.milliseconds || 0) / 1000,
    createdAt: added, updatedAt: added,
  };
  if (p.description) s.description = String(p.description).replace(/<[^>]+>/g, '');
  if (pics.large) s.coverUrl = pics.large;
  return s;
}

export async function listPlaylists(): Promise<PlaylistSummary[]> {
  const P = await ready;
  const root = await P.RootlistAPI.getContents();
  const out: PlaylistSummary[] = [];
  const walk = (items: any[]) => {
    for (const it of items || []) {
      if (it?.type === 'folder') walk(it.items);
      else if (it?.type === 'playlist' && it.uri) out.push(summaryOf(it));
    }
  };
  walk(root?.items);
  return out;
}

export async function getPlaylist(id: string): Promise<Playlist | null> {
  const P = await ready;
  const uri = plUri(id);
  const meta = await P.PlaylistAPI.getMetadata(uri).catch(() => null);
  if (!meta) return null;
  const tracks = await playlistTracks(uri);
  const s = summaryOf(meta);
  s.count = tracks.length;
  s.duration = tracks.reduce((a, t) => a + (t.duration || 0), 0);
  // a 2×2 mosaic when the playlist has no picture of its own
  if (!s.coverUrl) {
    const seen = new Set<string>();
    for (const t of tracks) { if (t.artworkThumbUrl && !seen.has(t.albumId || t.artworkThumbUrl)) { seen.add(t.albumId || t.artworkThumbUrl); s.mosaic.push(t.artworkThumbUrl); } if (s.mosaic.length >= 4) break; }
  }
  return { ...s, tracks };
}

export async function createPlaylist(name: string, tracks: Track[] = []): Promise<Playlist> {
  const P = await ready;
  const uri: string = await P.RootlistAPI.createPlaylist(name, { before: 'start' });
  const uris = tracks.map((t) => t.uri || (t.remoteId ? 'spotify:track:' + t.remoteId : '')).filter((u) => u.startsWith('spotify:'));
  if (uris.length) await P.PlaylistAPI.add(uri, uris, { after: 'end' });
  return (await getPlaylist(uri)) as Playlist;
}

export async function renamePlaylist(id: string, patch: { name?: string; description?: string }) {
  const P = await ready;
  const uri = plUri(id);
  const details: Record<string, string> = {};
  if (patch.name !== undefined) details.name = patch.name;
  if (patch.description !== undefined) details.description = patch.description;
  await P.PlaylistAPI.updateDetails(uri, details);
  return getPlaylist(uri);
}

/** Moves a playlist in Your Library, next to another one (Spotify's "custom order"). */
export async function movePlaylistInLibrary(id: string, targetId: string, place: 'before' | 'after') {
  const P = await ready;
  const uri = plUri(id);
  const target = plUri(targetId);
  if (uri === target) return listPlaylists();
  await P.RootlistAPI.move([{ uri }], { [place]: { uri: target } });
  return listPlaylists();
}

export async function deletePlaylist(id: string) {
  const P = await ready;
  await P.RootlistAPI.remove([{ uri: plUri(id) }]);
}

export async function addToPlaylist(id: string, tracks: Track[], position?: number) {
  const P = await ready;
  const uri = plUri(id);
  const have = new Set((await playlistTracks(uri)).map((t) => t.uri));
  const uris = [...new Set(tracks.map((t) => t.uri || (t.remoteId ? 'spotify:track:' + t.remoteId : '')))].filter((u) => u.startsWith('spotify:') && !have.has(u));
  if (uris.length) {
    let loc: any = { after: 'end' };
    if (Number.isInteger(position)) {
      const cur = await playlistTracks(uri);
      const at = cur[position as number];
      if (at?.uid) loc = { before: { uri: at.uri, uid: at.uid } };
    }
    await P.PlaylistAPI.add(uri, uris, loc);
  }
  return getPlaylist(uri);
}

export async function removeFromPlaylist(id: string, trackIds: string[]) {
  const P = await ready;
  const uri = plUri(id);
  const drop = new Set(trackIds.map(String));
  const rows = (await playlistTracks(uri)).filter((t) => drop.has(t.id) && t.uid).map((t) => ({ uri: t.uri, uid: t.uid }));
  if (rows.length) await P.PlaylistAPI.remove(uri, rows);
  return getPlaylist(uri);
}

export async function movePlaylistTrack(id: string, from: number, to: number) {
  const P = await ready;
  const uri = plUri(id);
  const rows = await playlistTracks(uri);
  const item = rows[from];
  if (!item?.uid || from === to) return getPlaylist(uri);
  const target = to > from ? rows[to + 1] : rows[to];
  await P.PlaylistAPI.move(uri, [{ uri: item.uri, uid: item.uid }], target?.uid ? { before: { uri: target.uri, uid: target.uid } } : { after: 'end' });
  return getPlaylist(uri);
}

// ── Liked Songs ─────────────────────────────────────────────────────────────
export async function likedUri(): Promise<string> {
  const P = await ready;
  const u = P.LibraryAPI?._likedSongsUri;
  if (typeof u === 'string' && u) return u;
  return `spotify:user:${P.username || P.initialUser?.username || ''}:collection`;
}

export async function likedPage(offset = 0, limit = 50): Promise<{ tracks: SpTrack[]; total: number }> {
  const P = await ready;
  const ctx = await likedUri();
  const r = await P.LibraryAPI.getTracks({ offset, limit });
  const tracks = compact(list(r?.items).map((t: any, i: number) => fromPlatformTrack(t, { ctx, ctxIndex: offset + i })));
  return { tracks, total: Number(r?.totalLength) || tracks.length };
}

export async function allLiked(): Promise<SpTrack[]> {
  const out: SpTrack[] = [];
  for (let off = 0; off < 20000; off += 500) {
    const { tracks, total } = await likedPage(off, 500);
    out.push(...tracks);
    if (!tracks.length || out.length >= total) break;
  }
  ctxSizes.set(await likedUri(), out.length);
  return out;
}

export async function setLiked(t: Track, liked: boolean) {
  const P = await ready;
  const uri = t.uri || 'spotify:track:' + t.remoteId;
  if (liked) await P.LibraryAPI.add({ uris: [uri] });
  else await P.LibraryAPI.remove({ uris: [uri] });
}

export async function areLiked(ids: string[]): Promise<boolean[]> {
  const P = await ready;
  const uris = ids.map((id) => 'spotify:track:' + idOf(id));
  const r = await P.LibraryAPI.contains(...uris);
  return Array.isArray(r) ? r.map(Boolean) : uris.map(() => false);
}

// ── lyrics: Spotify's own (the same ones its lyrics view shows), LRCLIB as a backup ──
const lyricCache = new Map<string, RawLyrics>();
const lrcTime = (ms: number) => {
  const s = Math.max(0, ms) / 1000;
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${(s - m * 60).toFixed(2).padStart(5, '0')}`;
};

async function spotifyLyrics(track: Track): Promise<RawLyrics | null> {
  const P = await ready;
  const id = track.remoteId || idOf(track.uri);
  if (!id) return null;
  try {
    const img = track.artworkUrl || '';
    const res = await P.RequestBuilder.build()
      .withHost('https://spclient.wg.spotify.com/color-lyrics/v2')
      .withPath(`/track/${encodeURIComponent(id)}/image/${encodeURIComponent(img)}`)
      .withQueryParameters({ format: 'json', vocalRemoval: false })
      .withEndpointIdentifier('/track/{trackId}')
      .send();
    const L = res?.body?.lyrics;
    if (!L || !Array.isArray(L.lines) || !L.lines.length) return null;
    const synced = L.syncType === 'LINE_SYNCED' || L.syncType === 'SYLLABLE_SYNCED';
    if (synced) {
      const lrc = L.lines.map((l: any) => `[${lrcTime(Number(l.startTimeMs) || 0)}]${String(l.words || '').replace(/♪/g, '').trim()}`).join('\n');
      return { trackId: track.id, source: 'cache', synced: lrc };
    }
    return { trackId: track.id, source: 'cache', plain: L.lines.map((l: any) => String(l.words || '')).join('\n') };
  } catch {
    return null; // 404 = Spotify has no lyrics for this song
  }
}

async function lrclib(track: Track): Promise<RawLyrics | null> {
  const artist = String(track.artist || '').split(/,| & | x | feat\.? | ft\.? /i)[0].trim();
  const title = String(track.title || '').replace(/\s*[([].*?(feat|ft|with|remaster|version|edit).*?[)\]]/gi, '').trim();
  if (!artist || !title) return null;
  const q = new URLSearchParams({ artist_name: artist, track_name: title });
  if (track.album) q.set('album_name', track.album);
  if (track.duration) q.set('duration', String(Math.round(track.duration)));
  const get = async (url: string) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    try { const r = await fetch(url, { signal: ctl.signal }); return r.ok ? r.json() : null; } catch { return null; } finally { clearTimeout(timer); }
  };
  let hit: any = await get('https://lrclib.net/api/get?' + q.toString());
  if (!hit?.syncedLyrics && !hit?.plainLyrics) {
    const list: any = await get('https://lrclib.net/api/search?' + new URLSearchParams({ track_name: title, artist_name: artist }).toString());
    const dur = Number(track.duration) || 0;
    hit = (Array.isArray(list) ? list : []).find((h: any) => (h.syncedLyrics || h.plainLyrics) && (!dur || Math.abs(Number(h.duration || 0) - dur) <= 3)) || null;
  }
  if (!hit) return null;
  if (hit.instrumental) return { trackId: track.id, source: 'lrclib', instrumental: true };
  return { trackId: track.id, source: 'lrclib', ...(hit.syncedLyrics ? { synced: hit.syncedLyrics } : {}), ...(hit.plainLyrics ? { plain: hit.plainLyrics } : {}) };
}

export async function getLyrics(track: Track, opts?: { online?: boolean; refresh?: boolean }): Promise<RawLyrics> {
  const key = track.uri || track.id;
  if (!opts?.refresh && lyricCache.has(key)) return lyricCache.get(key)!;
  let raw = await spotifyLyrics(track);
  if (!raw?.synced && opts?.online !== false) raw = (await lrclib(track)) || raw;
  const out: RawLyrics = raw || { trackId: track.id, source: 'none' };
  lyricCache.set(key, out);
  if (lyricCache.size > 300) lyricCache.delete(lyricCache.keys().next().value as string);
  return out;
}

export { imageUrl };

/** The playlist behind Spotify's "Go to song radio". */
export async function songRadio(uri: string): Promise<string> {
  const P = await ready;
  const r = await P.RequestBuilder.build()
    .withHost('https://spclient.wg.spotify.com/inspiredby-mix/v2').withPath(`/seed_to_playlist/${uri}`)
    .withQueryParameters({ 'response-format': 'json' }).withoutMarket().send();
  const list = r?.body?.mediaItems?.[0]?.uri;
  if (!/^spotify:playlist:/.test(String(list))) throw new Error('no radio');
  return list;
}
