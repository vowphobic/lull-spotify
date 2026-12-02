// Now Playing layout (Settings → Appearance → Size & layout, or ··· → Edit layout):
// which side the cards are on, how wide that column is, where the cards sit, their order,
// and which ones show. Applied as CSS variables / attributes on <html> (see host.css), so
// Lull's own components stay untouched.
import { watchSp, type SpLayout } from './spSettings';

const html = document.documentElement;
const fr = (n: number) => `${Math.round(n * 1000) / 1000}fr`;

function cols(l: SpLayout, minPx: number, cardFr: number) {
  const w = l.width;
  const card = `minmax(${Math.round(minPx * Math.min(1, w))}px, ${fr(cardFr * w)})`;
  const lyr = `minmax(0, ${fr(Math.max(0.6, 2 - cardFr * w))})`;
  return l.side === 'right' ? `${lyr} ${card}` : `${card} ${lyr}`;
}

export function applyLayout(l: SpLayout) {
  const st = html.style;
  const custom = l.side !== 'left' || l.width !== 1;
  html.toggleAttribute('data-lsp', custom);
  html.setAttribute('data-lsp-side', l.side);
  st.setProperty('--lsp-cols', cols(l, 340, 0.82));
  st.setProperty('--lsp-cols-md', cols(l, 280, 0.92));
  st.setProperty('--lsp-w', String(l.width));
  st.setProperty('--lsp-align', l.align === 'center' ? 'center' : l.align === 'bottom' ? 'flex-end' : 'flex-start');
  st.setProperty('--lsp-gap', `${l.gap}px`);
  l.order.forEach((id, i) => st.setProperty(`--lsp-o-${id}`, String(i)));
  html.toggleAttribute('data-lsp-nocard', !l.showCard);
  html.toggleAttribute('data-lsp-nowdg', !l.showWidgets);
}

export function startLayout() {
  return watchSp((s) => applyLayout(s.layout));
}
