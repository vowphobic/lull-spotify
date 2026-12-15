// Liked Songs inside Spotify: only your liked songs (your playlists have their own tab), the whole
// window wide like Spotify's own page, Play / shuffle play the real Liked Songs (not just the songs
// loaded so far), and a search box that looks through every liked song.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Track } from '@lull/types';
import { useUI } from '@lull/store';
import { plural } from '@lull/components/library/data';
import TrackList from '@lull/components/common/TrackList';
import { useCollapse } from '@lull/components/common/useCollapse';
import { initLikes, markSpotifyLiked, onLikeChange, useLikes } from '@lull/components/common/likes';
import { ensureSpotifyStatus, noteSpotifyError, useSpotifyStore } from '@lull/components/common/spotify';
import { friendlyError } from '@lull/components/common/errors';
import { playList } from '@lull/components/common/trackMenu';
import { ShuffleToggle } from '@lull/components/common/ShuffleToggle';
import { IconAlert, IconPlayFill, IconSearch } from '@lull/components/shell/icons';
import '@lull/components/common/common.css';
import '@lull/components/liked/LikedView.css';
import LikedArt from '../LikedArt';
import SongSearch, { matchSong } from '../SongSearch';
import { playContext } from '../player';
import { likedUri } from '../spotify/data';

const PAGE = 50;
interface SpState { tracks: Track[]; total: number; loading: boolean; done: boolean; error?: string; loadedOnce: boolean }
const SP_EMPTY: SpState = { tracks: [], total: 0, loading: false, done: true, loadedOnce: false };

export default function LikedView() {
  const connected = useSpotifyStore((s) => !!s.status?.connected);
  const spMap = useLikes((s) => s.sp);
  const [sp, setSp] = useState<SpState>(SP_EMPTY);
  const spRef = useRef(sp);
  spRef.current = sp;
  const gen = useRef(0);
  // ── search: looks through every liked song (fetched once, the first time you type) ──
  const [query, setQuery] = useState('');
  const all = useRef<Track[] | null>(null);
  const [allTick, setAllTick] = useState(0);
  const [searching, setSearching] = useState(false);

  useEffect(() => { initLikes(); ensureSpotifyStatus(); }, []);

  const loadPage = useCallback((offset: number) => {
    const g = gen.current;
    setSp((s) => ({ ...s, loading: true, error: undefined }));
    Promise.resolve().then(() => window.lull.spotify.liked(offset, PAGE))
      .then((res) => {
        if (g !== gen.current) return;
        const page = Array.isArray(res?.tracks) ? res.tracks.filter((t) => t && typeof t.id === 'string') : [];
        markSpotifyLiked(page);
        setSp((s) => {
          const base = offset === 0 ? [] : s.tracks;
          const seen = new Set(base.map((t) => t.id));
          const merged = [...base, ...page.filter((t) => !seen.has(t.id))];
          const total = Math.max(Number(res?.total) || 0, merged.length);
          return { tracks: merged, total, loading: false, done: page.length === 0 || merged.length >= total, loadedOnce: true };
        });
      })
      .catch((e) => {
        if (g !== gen.current) return;
        noteSpotifyError(e);
        setSp((s) => ({ ...s, loading: false, error: friendlyError(e), loadedOnce: true }));
      });
  }, []);

  useEffect(() => {
    gen.current++;
    all.current = null;
    if (!connected) { setSp(SP_EMPTY); return; }
    setSp({ ...SP_EMPTY, done: false, loading: true });
    loadPage(0);
  }, [connected, loadPage]);

  const loadMore = useCallback(() => {
    const s = spRef.current;
    if (!connected || s.loading || s.done || s.error) return;
    loadPage(s.tracks.length);
  }, [connected, loadPage]);

  // songs liked elsewhere while this page is open → on top; unliked → gone (search list too)
  const added = useRef(new Set<string>());
  useEffect(() => onLikeChange((t, liked) => {
    all.current = null;
    if (liked) {
      setSp((s) => {
        if (s.tracks.some((x) => x.id === t.id)) return s;
        added.current.add(t.id);
        return { ...s, tracks: [{ ...t, addedAt: Date.now() }, ...s.tracks], total: s.total + 1 };
      });
    } else if (added.current.has(t.id)) {
      added.current.delete(t.id);
      setSp((s) => ({ ...s, tracks: s.tracks.filter((x) => x.id !== t.id), total: Math.max(0, s.total - 1) }));
    }
  }), []);

  // ── search: fetch every liked song once, the first time you type ──
  useEffect(() => {
    if (!query.trim() || all.current || !connected) return;
    let live = true;
    setSearching(true);
    window.lull.library.get()
      .then((list) => { if (live) { all.current = Array.isArray(list) ? list : []; setAllTick((n) => n + 1); } })
      .catch(() => {})
      .finally(() => { if (live) setSearching(false); });
    return () => { live = false; };
  }, [query, connected]);

  const visible = useMemo(() => sp.tracks.filter((t) => !t.remoteId || spMap.get(t.remoteId) !== false), [sp.tracks, spMap]);
  const { items, leaving } = useCollapse(visible);
  const q = query.trim();
  const found = useMemo(() => {
    if (!q) return null;
    const src = all.current ?? visible;
    return src.filter((t) => (!t.remoteId || spMap.get(t.remoteId) !== false) && matchSong(t, q));
  }, [q, visible, spMap, allTick]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = found ?? items;

  const count = Math.max(0, sp.total - (sp.tracks.length - visible.length));
  const play = () => {
    if (found) { if (found.length) playList(found, 0); return; }
    likedUri().then((uri) => playContext(uri, count)).catch(() => {});
  };

  let body;
  if (connected && !sp.loadedOnce) {
    body = <ListSkeleton />;
  } else if (!visible.length && !sp.error && !q) {
    body = (
      <div className="lk-empty">
        <div className="lk-empty-heart" aria-hidden><Heart size={30} /></div>
        <div className="lk-empty-title">Songs you like will appear here</div>
        <div className="lk-empty-sub">Tap ♥ on any song — in Search or on the player.</div>
        <button className="lib-btn lib-btn-primary lib-btn-big" onClick={() => useUI.getState().setView('search')}><IconSearch size={15} /> Find songs</button>
      </div>
    );
  } else {
    body = (
      <TrackList
        tracks={shown}
        numbered
        leaving={found ? undefined : leaving}
        onEndReached={found ? undefined : loadMore}
        animateMoves={!found}
        ariaLabel="Liked Songs"
        empty={
          q ? <span>{searching ? 'Looking through your liked songs…' : `No liked songs match “${q}”.`}</span>
            : sp.error ? <span>Couldn’t load your Liked Songs.</span>
            : <span>No liked songs yet.</span>
        }
      />
    );
  }

  return (
    <div className="lk-root sp-liked">
      <header className="lk-header">
        <LikedArt heart={<Heart size={64} />} />
        <div className="lk-meta">
          <div className="lk-kicker">Playlist</div>
          <h1 className="lk-title">Liked Songs</h1>
          <div className="lk-count">{sp.loadedOnce || !connected ? plural(count, 'song') : 'Loading…'}</div>
        </div>
      </header>

      <div className="lk-toolbar">
        <div className="lk-actions">
          <button className="cmn-bigplay" onClick={play} disabled={!count || (!!found && !found.length)} aria-label="Play Liked Songs" title="Play">
            <IconPlayFill size={22} />
          </button>
          <ShuffleToggle className="lk-shuffle" size={20} />
        </div>
        {sp.error && (
          <div className="cmn-note is-error lk-err">
            <IconAlert size={14} /> <span><b>Spotify:</b> {sp.error}</span>
            <button className="cmn-link" onClick={() => loadPage(sp.loadedOnce && sp.tracks.length ? sp.tracks.length : 0)}>Try again</button>
          </div>
        )}
        <SongSearch value={query} onChange={setQuery} label="Search in Liked Songs" />
      </div>

      <div className="lk-list glass">{body}</div>
    </div>
  );
}

function Heart({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden focusable={false}>
      <path d="M12 20.2s-7.4-4.5-9.1-9.2C1.8 7.7 3.9 4.6 7.2 4.6c2 0 3.6 1.1 4.8 2.8 1.2-1.7 2.8-2.8 4.8-2.8 3.3 0 5.4 3.1 4.3 6.4-1.7 4.7-9.1 9.2-9.1 9.2Z" fill="currentColor" />
    </svg>
  );
}

function ListSkeleton() {
  return (
    <div style={{ paddingTop: 44 }} aria-busy="true" aria-label="Loading liked songs">
      {Array.from({ length: 8 }, (_, i) => (
        <div className="cmn-skel-row" key={i} style={{ opacity: 1 - i * 0.1 }}>
          <div className="cmn-skel cmn-skel-cover" />
          <div className="cmn-skel-lines">
            <div className="cmn-skel cmn-skel-line" style={{ width: `${50 - (i % 3) * 8}%` }} />
            <div className="cmn-skel cmn-skel-line" style={{ width: `${28 + (i % 2) * 9}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}
