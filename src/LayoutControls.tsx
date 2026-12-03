// "Size & layout": the controls, used in Settings → Appearance and in the floating
// "Edit layout" panel over Now Playing (opened from the player's ··· menu).
import { useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Button, Card, Row, Segmented, Slider, Toggle } from '@lull/components/settings/controls';
import { useUI } from '@lull/store';
import { DEFAULT_LAYOUT, SCALE_MAX, SCALE_MIN, updateSp, useSp, type CardId } from './spSettings';
import { zoomKeys } from './os';

const NAMES: Record<CardId, string> = { npc: 'Now Playing card', pc: 'Player', wdg: 'Widgets' };
const pct = (v: number) => `${Math.round(v * 100)}%`;

function SizeRow() {
  const sp = useSp();
  return (
    <Row label="Interface size" hint={`How big Lull is inside Spotify. ${zoomKeys} change it too. Spotify’s normal look keeps its own zoom.`} keywords="scale hud zoom bigger smaller size">
      <Slider label="Interface size" value={sp.uiScale} min={SCALE_MIN} max={SCALE_MAX} step={0.05} format={pct} onChange={(v) => updateSp({ uiScale: Math.round(v * 100) / 100 })} />
    </Row>
  );
}

function OrderRow() {
  const { layout } = useSp();
  const move = (i: number, d: -1 | 1) => {
    const o = [...layout.order];
    const j = i + d;
    if (j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]];
    updateSp({ layout: { order: o } });
  };
  return (
    <Row label="Card order" hint="Top to bottom." stack keywords="order arrange move cards">
      <div className="lsp-order">
        {layout.order.map((id, i) => (
          <div className="lsp-order-row" key={id}>
            <span className="lsp-order-n">{i + 1}</span>
            <span className="lsp-order-name">{NAMES[id]}</span>
            <button type="button" className="lsp-mini" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${NAMES[id]} up`}>↑</button>
            <button type="button" className="lsp-mini" onClick={() => move(i, 1)} disabled={i === layout.order.length - 1} aria-label={`Move ${NAMES[id]} down`}>↓</button>
          </div>
        ))}
      </div>
    </Row>
  );
}

function LayoutRows() {
  const { layout } = useSp();
  return (
    <>
      <Row label="Cards side" hint="Lyrics take the other side." keywords="position left right swap">
        <Segmented label="Cards side" value={layout.side} options={[{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }]} onChange={(v) => updateSp({ layout: { side: v } })} />
      </Row>
      <Row label="Card column width" keywords="wide narrow size">
        <Slider label="Card column width" value={layout.width} min={0.7} max={1.4} step={0.05} format={pct} onChange={(v) => updateSp({ layout: { width: Math.round(v * 100) / 100 } })} />
      </Row>
      <Row label="Cards position" hint="Where the cards sit, top to bottom." keywords="vertical align center bottom top">
        <Segmented label="Cards position" value={layout.align} options={[{ value: 'top', label: 'Top' }, { value: 'center', label: 'Middle' }, { value: 'bottom', label: 'Bottom' }]} onChange={(v) => updateSp({ layout: { align: v } })} />
      </Row>
      <Row label="Space between cards" keywords="gap spacing">
        <Slider label="Space between cards" value={layout.gap} min={4} max={40} step={1} format={(v) => `${Math.round(v)} px`} onChange={(v) => updateSp({ layout: { gap: Math.round(v) } })} />
      </Row>
      <OrderRow />
      <Row label="Now Playing card" hint="The big cover / GIF card." keywords="show hide cover">
        <Toggle label="Now Playing card" checked={layout.showCard} onChange={(v) => updateSp({ layout: { showCard: v } })} />
      </Row>
      <Row label="Widgets" hint="The GIF and scene widgets under the player." keywords="show hide widget gif">
        <Toggle label="Widgets" checked={layout.showWidgets} onChange={(v) => updateSp({ layout: { showWidgets: v } })} />
      </Row>
    </>
  );
}

const reset = () => updateSp({ uiScale: 1, layout: DEFAULT_LAYOUT });

/** Settings → Appearance card. */
export default function LayoutCard() {
  return (
    <Card title="Size & layout" icon="📐" keywords="scale hud zoom size layout position arrange cards side">
      <SizeRow />
      <LayoutRows />
      <Row label="Try it on Now Playing" hint="Opens these controls over Now Playing, so you can see each change.">
        <div style={{ display: 'flex', gap: 8 }}>
          <Button small onClick={reset}>Reset</Button>
          <Button small variant="primary" onClick={openLayoutEditor}>Edit layout</Button>
        </div>
      </Row>
    </Card>
  );
}

// ── floating panel over Now Playing ──
function Panel({ onClose }: { onClose(): void }) {
  const [mini, setMini] = useState(false);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [onClose]);
  return (
    <div className={`lsp-panel glass ${mini ? 'is-mini' : ''}`} role="dialog" aria-label="Edit layout">
      <div className="lsp-panel-head">
        <b>Edit layout</b>
        <span className="lsp-panel-sub">Changes show right away</span>
        <button type="button" className="lsp-mini" onClick={() => setMini((m) => !m)} aria-label={mini ? 'Expand' : 'Collapse'}>{mini ? '▴' : '▾'}</button>
        <button type="button" className="lsp-mini" onClick={onClose} aria-label="Done">✕</button>
      </div>
      {!mini && (
        <div className="lsp-panel-body">
          <SizeRow />
          <LayoutRows />
          <div className="lsp-panel-foot">
            <Button small onClick={reset}>Reset</Button>
            <Button small variant="primary" onClick={onClose}>Done</Button>
          </div>
        </div>
      )}
    </div>
  );
}

let root: Root | null = null;
let host: HTMLElement | null = null;
export function closeLayoutEditor() {
  root?.unmount();
  host?.remove();
  root = null; host = null;
}
export function openLayoutEditor() {
  useUI.getState().setView('nowplaying');
  if (root) return;
  host = document.createElement('div');
  host.id = 'lsp-editor';
  (document.getElementById('lull-root') || document.body).appendChild(host);
  root = createRoot(host);
  root.render(<Panel onClose={closeLayoutEditor} />);
}
