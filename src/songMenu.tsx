// The song menu's Spotify extras (Lull's own menu has play, queue, playlist and like): song radio,
// go to artist / album, copy link. Plus the ⋯ button that opens the menu from a song's row.
import type { CSSProperties, MouseEvent } from 'react';
import type { Track } from '@lull/types';
import { usePlayer, useUI } from '@lull/store';
import type { MenuItem } from '@lull/components/library/ContextMenu';
import { copyText } from '@lull/lib/clipboard';
import { trackTitle } from '@lull/components/nowplaying/format';
import { notify } from '@lull/components/notifications/notify';
import { IconMore, IconMusic, IconQueue } from '@lull/components/shell/icons';
import { songRadio } from './spotify/data';

const S = { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;
const IconRadio = () => <svg {...S}><circle cx="12" cy="12" r="2" /><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2" /></svg>;
const IconArtist = () => <svg {...S}><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" /></svg>;
const IconLink = () => <svg {...S}><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3A4.5 4.5 0 0 0 13 4.6l-1.2 1.2M14 10a4.5 4.5 0 0 0-6.4 0l-3 3A4.5 4.5 0 0 0 11 19.4l1.2-1.2" /></svg>;

async function openRadio(t: Track) {
  try {
    const uri = await songRadio(t.uri || '');
    useUI.getState().openPlaylist(uri.split(':').pop()!, `${trackTitle(t)} Radio`);
  } catch (e) {
    console.warn('[lull] radio', e);
    notify({ app: 'SPOTIFY', icon: '⚠️', title: 'No radio for this song', body: trackTitle(t), durationMs: 3000 });
  }
}

async function copyLink(t: Track) {
  const [, kind, id] = String(t.uri).split(':');
  const ok = await copyText(`https://open.spotify.com/${kind}/${id}`).catch(() => false);
  notify(ok ? { app: 'SPOTIFY', icon: '🔗', title: 'Link copied', body: trackTitle(t), durationMs: 2200 }
    : { app: 'SPOTIFY', icon: '⚠️', title: 'Couldn’t copy the link', durationMs: 3000 });
}

/** Radio, artist, album, link: what a song has (a local file has none of them). */
export function songLinks(t: Track): MenuItem[] {
  const track = /^spotify:track:/.test(t.uri || '');
  const items: MenuItem[] = [];
  if (track) items.push({ label: 'Go to song radio', icon: <IconRadio />, onSelect: () => { openRadio(t); } });
  if (t.artistId) items.push({ label: 'Go to artist', icon: <IconArtist />, onSelect: () => useUI.getState().openArtist(t.artistId!) });
  if (t.albumId) items.push({ label: 'Go to album', icon: <IconMusic size={14} />, onSelect: () => useUI.getState().openAlbum(t.albumId!, t.album) });
  if (track || /^spotify:episode:/.test(t.uri || '')) items.push({ label: 'Copy song link', icon: <IconLink />, divider: items.length > 0, onSelect: () => { copyLink(t); } });
  if (items[0]) items[0] = { ...items[0], divider: true };
  return items;
}

/** The queue panel's menu has no "Add to queue" of its own. */
export const queueLinks = (t: Track): MenuItem[] => [
  { label: 'Add to queue', icon: <IconQueue size={14} />, onSelect: () => {
    usePlayer.getState().enqueue(t, false);
    notify({ app: 'QUEUE', title: 'Added to queue', body: trackTitle(t), icon: '➕', durationMs: 2200 });
  } },
  ...songLinks(t),
];

/** The same extras as rows of the player card's ⋯ menu. */
export function PlayerSongLinks({ run }: { run: (fn: () => void) => () => void }) {
  const t = usePlayer((s) => s.current);
  if (!t) return null;
  return <>{songLinks(t).map((it) => <button key={it.label} className="pc-menu-item" role="menuitem" onClick={run(it.onSelect)}>{it.icon} {it.label}</button>)}</>;
}

/** ⋯ on a song's row: opens the same menu as a right-click, right at the button. */
export function SongDots({ title, onOpen, size = 16, style }: { title: string; onOpen: (e: MouseEvent) => void; size?: number; style?: CSSProperties }) {
  return (
    <button
      type="button"
      className="sp-dots"
      style={style}
      tabIndex={-1}
      onClick={(e) => { e.stopPropagation(); onOpen(e); }}
      onDoubleClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      aria-haspopup="menu"
      aria-label={`More options for ${title}`}
      title="More options"
    >
      <IconMore size={size} />
    </button>
  );
}
