// Drag a playlist card onto another to change the order of your playlists. The new order
// is saved in Spotify (Your Library's custom order), so Spotify's sidebar shows it too.
import type { DragEvent } from 'react';
import { usePlaylists } from '@lull/components/playlist/playlists';
import { notify } from '@lull/components/notifications/notify';

const MIME = 'application/x-lull-playlist';
let dragging: string | null = null;

const placeOf = (e: DragEvent<HTMLElement>): 'before' | 'after' => {
  const r = e.currentTarget.getBoundingClientRect();
  return e.clientX < r.left + r.width / 2 ? 'before' : 'after';
};
const mark = (el: HTMLElement, place: '' | 'before' | 'after') => { if (place) el.dataset.drop = place; else delete el.dataset.drop; };

async function reorder(id: string, targetId: string, place: 'before' | 'after') {
  const { list } = usePlaylists.getState();
  const moving = list.find((p) => p.id === id);
  if (!moving || id === targetId) return;
  // show the new order straight away
  const rest = list.filter((p) => p.id !== id);
  const at = rest.findIndex((p) => p.id === targetId);
  if (at < 0) return;
  rest.splice(place === 'before' ? at : at + 1, 0, moving);
  usePlaylists.setState({ list: rest });
  try {
    const api = window.lull.playlists as unknown as { reorder(id: string, t: string, p: string): Promise<typeof list> };
    const fresh = await api.reorder(id, targetId, place);
    if (Array.isArray(fresh)) usePlaylists.setState({ list: fresh });
  } catch (e) {
    usePlaylists.setState({ list });
    notify({ app: 'PLAYLISTS', icon: '⚠️', title: 'Couldn’t move that playlist', body: e instanceof Error ? e.message : String(e), durationMs: 4000 });
  }
}

/** Props for a playlist card: drag it, or drop another one on it. */
export function dragProps(id: string) {
  return {
    draggable: true,
    onDragStart: (e: DragEvent<HTMLElement>) => {
      dragging = id;
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData(MIME, id); e.dataTransfer.setData('text/plain', ''); } catch { /* ignore */ }
      e.currentTarget.classList.add('lsp-dragging');
    },
    onDragEnd: (e: DragEvent<HTMLElement>) => { dragging = null; e.currentTarget.classList.remove('lsp-dragging'); },
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (!dragging || dragging === id) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      mark(e.currentTarget, placeOf(e));
    },
    onDragLeave: (e: DragEvent<HTMLElement>) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) mark(e.currentTarget, ''); },
    onDrop: (e: DragEvent<HTMLElement>) => {
      const from = dragging;
      mark(e.currentTarget, '');
      if (!from || from === id) return;
      e.preventDefault();
      reorder(from, id, placeOf(e)).catch(() => {});
    },
  };
}
