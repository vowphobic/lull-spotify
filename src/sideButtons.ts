// Mouse side buttons (and Spotify's own back / forward) move through Lull's pages while
// Lull is showing. Spotify reacts to the same buttons by stepping its own hidden history,
// which would wake up its hidden Home page, so that's stopped too. On Spotify's normal look
// (Ctrl+Shift+L) the buttons are Spotify's again.
import { useUI } from '@lull/store';
import { ready } from './spotify/platform';

const lullOn = () => document.documentElement.classList.contains('lull-on');
let last = 0;
function step(dir: -1 | 1) {
  const now = performance.now();
  if (now - last < 350) return; // one press can arrive by more than one route
  last = now;
  const ui = useUI.getState();
  if (dir < 0) ui.goBack(); else ui.goForward();
}

export function startSideButtons() {
  const onButton = (e: Event) => {
    const b = (e as MouseEvent).button;
    if ((b !== 3 && b !== 4) || !lullOn()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    // cancelling pointerdown stops the browser sending mousedown/mouseup, so act on pointerup
    // (mouseup / auxclick too, in case pointer events are off; step() ignores the repeats)
    if (e.type === 'pointerup' || e.type === 'mouseup' || e.type === 'auxclick') step(b === 3 ? -1 : 1);
  };
  for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'auxclick']) window.addEventListener(t, onButton, true);

  // the routes that don't come through the page (Spotify's app handling the buttons itself)
  ready.then((P) => {
    const H = P.History;
    if (!H) return;
    const go = H.go?.bind(H), back = H.goBack?.bind(H), fwd = H.goForward?.bind(H);
    if (go) H.go = (n: number) => { if (lullOn() && typeof n === 'number' && n !== 0) { step(n < 0 ? -1 : 1); return; } return go(n); };
    if (back) H.goBack = () => { if (lullOn()) { step(-1); return; } return back(); };
    if (fwd) H.goForward = () => { if (lullOn()) { step(1); return; } return fwd(); };
  }).catch(() => {});
}
