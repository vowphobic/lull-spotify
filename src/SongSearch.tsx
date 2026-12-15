// The "search in this playlist" box (Liked Songs and every playlist page).
import { useRef } from 'react';
import type { Track } from '@lull/types';

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Every word of the query appears in the song's title, artist or album. */
export function matchSong(t: Track, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold(`${t.title || ''} ${t.artist || ''} ${t.album || ''}`);
  return words.every((w) => hay.includes(w));
}

export default function SongSearch({ value, onChange, label }: { value: string; onChange(v: string): void; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <label className={`sp-songsearch ${value ? 'has-text' : ''}`} onMouseDown={(e) => { if (e.target !== ref.current) { e.preventDefault(); ref.current?.focus(); } }}>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden focusable={false}>
        <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M16 16l4.5 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <input
        ref={ref}
        type="text"
        spellCheck={false}
        value={value}
        placeholder={label}
        aria-label={label}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape' && value) { e.preventDefault(); e.stopPropagation(); onChange(''); } }}
      />
      {value && (
        <button type="button" className="sp-songsearch-x" aria-label="Clear search" title="Clear" onClick={() => { onChange(''); ref.current?.focus(); }}>
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" /></svg>
        </button>
      )}
    </label>
  );
}
