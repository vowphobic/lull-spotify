// Spotify's shapes → Lull's shapes (src/types.ts in Lull). Every song becomes a Lull Track with
// source 'spotify'. Two extra fields ride along so a song can be played *inside its playlist or
// album* (Spotify then knows the context: "Playing from <playlist>", history, autoplay…):
//   ctx       the context uri (playlist / album / liked songs / artist)
//   uid       Spotify's id for this row inside that context (same song can appear twice)
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { AlbumKind, CatalogAlbum, CatalogArtist, Track } from '@lull/types';
import { idOf, imageUrl } from './platform';

export type SpTrack = Track & { ctx?: string; uid?: string; ctxIndex?: number; canvasUrl?: string };

type Img = { url?: string; label?: string; width?: number | null; height?: number | null };

const LABEL_SIZE: Record<string, number> = { small: 64, standard: 300, large: 640, xlarge: 640 };
/** Largest + a list-sized (~300px) picture from any of Spotify's image lists. */
export function pickImages(list: Img[] | null | undefined): { large?: string; thumb?: string } {
  const imgs = (Array.isArray(list) ? list : []).filter((i) => i && i.url).map((i) => ({
    url: imageUrl(i.url!), size: Number(i.width) || LABEL_SIZE[i.label || ''] || 300,
  }));
  if (!imgs.length) return {};
  imgs.sort((a, b) => a.size - b.size);
  const large = imgs[imgs.length - 1].url;
  const thumb = (imgs.find((i) => i.size >= 250) || imgs[imgs.length - 1]).url;
  return { large, thumb };
}

const names = (arr: any[] | undefined) => (arr || []).map((a) => a?.name || a?.profile?.name).filter(Boolean);
const toSeconds = (d: any) => {
  const ms = typeof d === 'number' ? d : Number(d?.milliseconds ?? d?.totalMilliseconds ?? 0);
  return Math.max(0, ms) / 1000;
};

/** A track from the player / queue / library / playlist APIs (all share this shape). */
export function fromPlatformTrack(t: any, extra: Partial<SpTrack> = {}): SpTrack | null {
  if (!t?.uri || !/^spotify:(track|episode|local):/.test(t.uri)) return null;
  const id = idOf(t.uri);
  const artists = Array.isArray(t.artists) && t.artists.length ? t.artists : t.album?.artist ? [t.album.artist] : [];
  const md = t.metadata || {};
  const pics = pickImages(t.album?.images?.length ? t.album.images : t.images);
  const firstArtist = artists[0]?.uri || md.artist_uri;
  const albumUri = t.album?.uri || md.album_uri;
  const track: SpTrack = {
    id: 'sp:' + id,
    path: '',
    source: 'spotify',
    remoteId: id,
    uri: t.uri,
    title: t.name || md.title || 'Unknown',
    artist: names(artists).join(', ') || md.artist_name || 'Unknown Artist',
    album: t.album?.name || md.album_title || '',
    albumArtist: t.album?.artist?.name || md.album_artist_name || undefined,
    duration: toSeconds(t.duration ?? Number(md.duration || 0)),
    addedAt: t.addedAt ? Date.parse(t.addedAt) || 0 : 0,
    explicit: !!(t.isExplicit ?? md.is_explicit === 'true'),
    ...(t.trackNumber ? { trackNo: Number(t.trackNumber) } : md.album_track_number ? { trackNo: Number(md.album_track_number) } : {}),
    ...(firstArtist ? { artistId: idOf(firstArtist) } : {}),
    ...(albumUri ? { albumId: idOf(albumUri) } : {}),
    ...(pics.large ? { artworkUrl: pics.large, artworkThumbUrl: pics.thumb } : {}),
    ...(t.uid ? { uid: t.uid } : {}),
    ...extra,
  };
  if (t.release?.isoString) { const y = Number(String(t.release.isoString).slice(0, 4)); if (y > 1000) track.year = y; }
  return track;
}

/** A track from GraphQL (search, artist top tracks, album pages). */
export function fromGqlTrack(t: any, album?: { name?: string; uri?: string; pics?: { large?: string; thumb?: string } }, extra: Partial<SpTrack> = {}): SpTrack | null {
  if (!t?.uri || !t.uri.startsWith('spotify:track:')) return null;
  const id = idOf(t.uri);
  const artists = t.artists?.items || [];
  const alb = t.albumOfTrack || {};
  const pics = album?.pics || pickImages(alb.coverArt?.sources);
  const albumUri = album?.uri || alb.uri;
  const firstArtist = artists[0]?.uri;
  return {
    id: 'sp:' + id,
    path: '',
    source: 'spotify',
    remoteId: id,
    uri: t.uri,
    title: t.name || 'Unknown',
    artist: names(artists).join(', ') || 'Unknown Artist',
    album: album?.name || alb.name || '',
    duration: toSeconds(t.duration),
    addedAt: 0,
    explicit: t.contentRating?.label === 'EXPLICIT',
    ...(t.trackNumber ? { trackNo: Number(t.trackNumber) } : {}),
    ...(firstArtist ? { artistId: idOf(firstArtist) } : {}),
    ...(albumUri ? { albumId: idOf(albumUri) } : {}),
    ...(pics.large ? { artworkUrl: pics.large, artworkThumbUrl: pics.thumb } : {}),
    ...extra,
  };
}

export function fromGqlArtist(a: any): CatalogArtist | null {
  const d = a?.data ?? a;
  if (!d?.uri || !d.uri.startsWith('spotify:artist:')) return null;
  const pics = pickImages(d.visuals?.avatarImage?.sources);
  const out: CatalogArtist = { id: idOf(d.uri), name: d.profile?.name || 'Unknown Artist' };
  if (pics.large) { out.pictureUrl = pics.large; out.pictureThumbUrl = pics.thumb; }
  if (d.stats?.followers) out.fans = Number(d.stats.followers);
  out.link = 'https://open.spotify.com/artist/' + out.id;
  return out;
}

const KIND: Record<string, AlbumKind> = { ALBUM: 'album', SINGLE: 'single', EP: 'ep', COMPILATION: 'compilation' };

export function fromGqlAlbum(a: any, fallbackArtist?: { name: string; id: string }): CatalogAlbum | null {
  const d = a?.data ?? a;
  if (!d?.uri || !d.uri.startsWith('spotify:album:')) return null;
  const pics = pickImages(d.coverArt?.sources);
  const art = d.artists?.items?.[0];
  const iso = d.date?.isoString ? String(d.date.isoString).slice(0, 10) : d.date?.year ? `${d.date.year}-${String(d.date.month || 1).padStart(2, '0')}-${String(d.date.day || 1).padStart(2, '0')}` : '';
  const out: CatalogAlbum = {
    id: idOf(d.uri),
    title: d.name || 'Untitled',
    artist: art?.profile?.name || fallbackArtist?.name || '',
    kind: KIND[String(d.type || '').toUpperCase()] || 'album',
    link: 'https://open.spotify.com/album/' + idOf(d.uri),
  };
  const artistId = art?.uri ? idOf(art.uri) : fallbackArtist?.id;
  if (artistId) out.artistId = artistId;
  const year = Number(d.date?.year || iso.slice(0, 4));
  if (year > 1000) out.year = year;
  if (iso && d.date?.precision !== 'YEAR') out.releaseDate = iso;
  if (pics.large) { out.coverUrl = pics.large; out.coverThumbUrl = pics.thumb; }
  if (d.tracks?.totalCount) out.trackCount = Number(d.tracks.totalCount);
  return out;
}
