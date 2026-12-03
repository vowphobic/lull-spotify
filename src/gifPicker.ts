// "Add GIFs or images…" inside Spotify. Spotify's window can't open the Windows file picker, so
// this shows Lull's own one instead:
//   • your GIFs: the Lull app's widget GIFs + Pictures\Lull GIFs (put in by "lull apply")
//   • drop files on it, or paste with Ctrl+V (a file copied in File Explorer, a picture, or a link)
// Resolves with the chosen media paths ([] when closed).
import { bundledGifs, bundledUrl, isWebMedia, localInfo, mediaUrlOf, saveFiles } from './media';
import { gifFolderName, key } from './os';

const VIDEO = /\.(mp4|webm|m4v|mov)(\?.*)?$/i;
const LINK = /^https:\/\/\S+\.(gif|png|jpe?g|webp|mp4|webm)(\?\S*)?$/i;
let open: Promise<string[]> | null = null;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

export interface PickerOptions { title?: string; single?: boolean; addLabel?: string }

export function openGifPicker(opts: PickerOptions = {}): Promise<string[]> {
  if (open) return open;
  open = new Promise<string[]>((resolve) => {
    const chosen = new Set<string>();
    const back = el('div', 'lgp-back');
    const box = el('div', 'lgp glass');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', opts.title || 'Add GIFs or images');
    back.appendChild(box);

    const head = el('div', 'lgp-head');
    head.append(el('div', 'lgp-title', opts.title || 'Add GIFs, pictures or clips'));
    const x = el('button', 'lgp-x', '✕');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close');
    head.append(x);
    box.append(head);

    const grid = el('div', 'lgp-grid');
    const empty = el('div', 'lgp-empty', 'No GIFs yet. Drop some here, paste them, or use your GIF folder (below).');
    box.append(grid);

    const drop = el('div', 'lgp-drop');
    drop.append(el('b', '', 'Drop files here'), el('span', '', ` or press ${key('V')} to paste a copied file, a picture or a link`));
    const linkRow = el('form', 'lgp-link');
    const link = el('input', 'lgp-input');
    link.placeholder = 'https://…/your.gif';
    link.setAttribute('aria-label', 'Link to a GIF, picture or clip');
    const linkBtn = el('button', 'lgp-btn', 'Add link');
    linkBtn.type = 'submit';
    linkRow.append(link, linkBtn);
    box.append(drop, linkRow);

    const folder = localInfo().gifFolder;
    const foot = el('div', 'lgp-foot');
    const tip = el('div', 'lgp-tip');
    tip.append(el('span', '', 'More GIFs: put them in '), el('code', '', folder || gifFolderName), el('span', '', ' and run '), el('code', '', 'lull apply'), el('span', '', '.'));
    const status = el('span', 'lgp-status');
    const cancel = el('button', 'lgp-btn lgp-ghost', 'Cancel');
    cancel.type = 'button';
    const add = el('button', 'lgp-btn lgp-primary', 'Add');
    add.type = 'button';
    foot.append(tip, status, cancel, add);
    box.append(foot);

    const say = (t: string) => { status.textContent = t; window.setTimeout(() => { if (status.textContent === t) status.textContent = ''; }, 3000); };
    const label = opts.addLabel || 'Add';
    const refreshAdd = () => { add.disabled = chosen.size === 0; add.textContent = chosen.size && !opts.single ? `${label} ${chosen.size}` : label; };
    const tiles = new Map<string, HTMLElement>();

    const urlOf = (p: string) => (p.startsWith('lullgif:') ? bundledUrl(p) : p.startsWith('lullmedia:') ? mediaUrlOf(p) : p);
    function tile(p: string, selected = false) {
      const t = el('button', 'lgp-tile');
      t.type = 'button';
      t.title = decodeURIComponent(p.split('/').pop() || p).replace(/^lullgif:/, '');
      const url = urlOf(p);
      if (VIDEO.test(p)) { const v = el('video'); v.src = url; v.muted = true; v.loop = true; v.autoplay = true; v.playsInline = true; t.append(v); }
      else { const i = el('img'); i.src = url; i.alt = ''; i.loading = 'lazy'; i.decoding = 'async'; t.append(i); }
      t.append(el('span', 'lgp-check', '✓'));
      tiles.set(p, t);
      const set = (on: boolean) => {
        if (on && opts.single) for (const q of [...chosen]) { chosen.delete(q); tiles.get(q)?.classList.remove('is-on'); }
        if (on) chosen.add(p); else chosen.delete(p);
        t.classList.toggle('is-on', on);
        refreshAdd();
      };
      t.onclick = () => set(!chosen.has(p));
      if (selected) set(true);
      grid.prepend(t);
      empty.remove();
    }
    const gifs = bundledGifs();
    if (gifs.length) gifs.slice().reverse().forEach((p) => tile(p)); else grid.append(empty);

    async function addFiles(files: File[]) {
      if (!files.length) return;
      const saved = await saveFiles(files);
      saved.forEach((p) => tile(p, true));
      say(saved.length ? `Added ${saved.length} to the list` : 'Only GIF, PNG, JPG, WEBP, MP4 and WEBM files (up to 60 MB) work here');
    }
    function addLink(u: string) {
      const s = u.trim();
      if (!isWebMedia(s) || !LINK.test(s)) { say('That link isn’t a picture or clip (it should end in .gif, .png, .jpg, .webp, .mp4 or .webm)'); return false; }
      tile(s, true);
      return true;
    }

    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files || [])];
      if (files.length) { e.preventDefault(); addFiles(files).catch(() => say('Couldn’t add that')); return; }
      if (e.target === link) return; // typing a link in the box: normal paste
      const text = e.clipboardData?.getData('text') || '';
      if (text) { e.preventDefault(); addLink(text); }
    };
    const stop = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
    box.addEventListener('dragenter', (e) => { stop(e); drop.classList.add('is-over'); });
    box.addEventListener('dragover', (e) => { stop(e); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; drop.classList.add('is-over'); });
    box.addEventListener('dragleave', (e) => { if (e.target === box) drop.classList.remove('is-over'); });
    box.addEventListener('drop', (e) => {
      stop(e);
      drop.classList.remove('is-over');
      const files = [...(e.dataTransfer?.files || [])];
      if (files.length) { addFiles(files).catch(() => say('Couldn’t add that')); return; }
      const text = e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text') || '';
      if (text) addLink(text.split('\n')[0]);
    });
    linkRow.onsubmit = (e) => { e.preventDefault(); if (addLink(link.value)) link.value = ''; };

    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish([]); } };
    function finish(result: string[]) {
      document.removeEventListener('paste', onPaste, true);
      window.removeEventListener('keydown', onKey, true);
      back.remove();
      open = null;
      resolve(result);
    }
    x.onclick = () => finish([]);
    cancel.onclick = () => finish([]);
    back.onclick = (e) => { if (e.target === back) finish([]); };
    add.onclick = () => finish([...chosen]);
    document.addEventListener('paste', onPaste, true);
    window.addEventListener('keydown', onKey, true);
    refreshAdd();
    (document.getElementById('lull-root') || document.body).appendChild(back);
    add.focus();
  });
  return open;
}
