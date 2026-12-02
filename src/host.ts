// The page Lull lives on: Spotify's window. Lull's interface covers it completely; Spotify's own
// interface keeps running underneath (hidden), so its player, login and settings stay intact.
//   showSpotify(page?)  show Spotify's normal look (optionally on a page, e.g. '/preferences')
//   showLull()          back to Lull
import { ready } from './spotify/platform';
import './host.css';

const ON = 'lull-on';
const root = document.documentElement;
let backBtn: HTMLButtonElement | null = null;

export const lullShown = () => root.classList.contains(ON);

// ── keyboard / drag & drop: Spotify's page-wide shortcuts sleep while Lull is shown ──────────
// Spotify listens for keys on the whole page (Space = play/pause, Ctrl+L = search…). With Lull on
// top those would fire together with Lull's own shortcuts (Space would pause and resume at once).
// Listeners added to window / document / body by Spotify's scripts are skipped while Lull is
// shown; Lull's own listeners (registered from /lull/lull.js) are left alone.
const GUARDED = new Set(['keydown', 'keyup', 'keypress', 'dragenter', 'dragover', 'dragleave', 'drop', 'paste']);
const wrapped = new WeakMap<object, EventListenerOrEventListenerObject>();
const fromLull = () => /\/lull\/lull\.js/.test(String(new Error().stack || ''));
function guardSpotifyListeners() {
  const proto = EventTarget.prototype;
  const add = proto.addEventListener;
  const remove = proto.removeEventListener;
  proto.addEventListener = function (this: EventTarget, type: string, listener: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) {
    if (listener && GUARDED.has(type) && (this === window || this === document || this === document.body) && !fromLull()) {
      let w = wrapped.get(listener);
      if (!w) {
        const orig = listener;
        w = function (this: unknown, e: Event) {
          if (lullShown()) return;
          return typeof orig === 'function' ? orig.call(this, e) : orig.handleEvent(e);
        };
        wrapped.set(listener, w);
      }
      return add.call(this, type, w, opts);
    }
    return add.call(this, type, listener, opts);
  } as typeof proto.addEventListener;
  proto.removeEventListener = function (this: EventTarget, type: string, listener: EventListenerOrEventListenerObject | null, opts?: boolean | EventListenerOptions) {
    const w = listener ? wrapped.get(listener) : undefined;
    if (w) remove.call(this, type, w, opts);
    return remove.call(this, type, listener, opts);
  } as typeof proto.removeEventListener;
}

// ── showing / hiding ─────────────────────────────────────────────────────────
export function showLull() {
  root.classList.add(ON);
  backBtn?.remove();
  backBtn = null;
}

/** Spotify's normal look, with a "Back to Lull" button. */
export function showSpotify(page?: string) {
  root.classList.remove(ON);
  if (page) ready.then((P) => { try { P.History?.push?.(page); } catch (e) { console.warn('[lull] navigate', e); } }).catch(() => {});
  if (!backBtn) {
    backBtn = document.createElement('button');
    backBtn.id = 'lull-back';
    backBtn.type = 'button';
    backBtn.textContent = '← Back to Lull';
    backBtn.onclick = () => showLull();
    document.body.appendChild(backBtn);
  }
}

/** Open a web page in the computer's browser. */
export function openExternal(url: string) {
  if (!/^https?:\/\//i.test(url)) return;
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Create Lull's root element (on top of Spotify) and hide Spotify's interface. */
export function mountHost(): HTMLElement {
  guardSpotifyListeners();
  root.classList.add(ON);
  let el = document.getElementById('lull-root');
  if (!el) {
    el = document.createElement('div');
    el.id = 'lull-root';
    (document.body || root).appendChild(el);
  }
  // Ctrl+Shift+L: switch between Lull and Spotify's normal look (works in both)
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && !e.altKey && (e.key === 'L' || e.key === 'l')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (lullShown()) showSpotify(); else showLull();
    }
  }, true);
  return el;
}
