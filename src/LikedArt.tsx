// Liked Songs cover: Lull's heart, or your own picture / GIF / clip. Hover it for
// "Change cover" and "Use the heart". Kept in Lull's settings on this PC (Spotify's own
// Liked Songs picture can't be changed).
import type { ReactNode } from 'react';
import { openGifPicker } from './gifPicker';
import { bundledUrl, isBundled, isMediaPath, mediaUrlOf } from './media';
import { updateSp, useSp } from './spSettings';

const VIDEO = /\.(mp4|webm|m4v|mov)(\?.*)?$/i;
export const coverUrlOf = (p: string) => (isBundled(p) ? bundledUrl(p) : isMediaPath(p) ? mediaUrlOf(p) : /^https:\/\//i.test(p) ? p : '');

export async function pickLikedCover() {
  const [p] = await openGifPicker({ title: 'Liked Songs cover', single: true, addLabel: 'Use as cover' });
  if (p) updateSp({ likedCover: p });
}

export default function LikedArt({ heart }: { heart: ReactNode }) {
  const { likedCover } = useSp();
  const url = likedCover ? coverUrlOf(likedCover) : '';
  return (
    <div className={`lk-art lsp-cover ${url ? 'has-media' : ''}`}>
      {url
        ? (VIDEO.test(likedCover || '')
          ? <video src={url} muted loop autoPlay playsInline aria-hidden />
          : <img src={url} alt="" decoding="async" draggable={false} />)
        : heart}
      <div className="lsp-cover-acts">
        <button type="button" onClick={() => { pickLikedCover().catch(() => {}); }}>Change cover</button>
        {url && <button type="button" onClick={() => updateSp({ likedCover: null })}>Use the heart</button>}
      </div>
    </div>
  );
}
