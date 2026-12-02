// "Add your own" lyric font inside Spotify. Spotify can't open the Windows file picker, so
// this is Lull's own window. Any of these work:
//   • drop a font file (.ttf .otf .woff .woff2) or the .zip a font site gave you
//   • Ctrl+V a font / zip you copied in File Explorer
//   • paste a link to a font file or zip (sites that allow downloads from other pages)
//   • type a Google Fonts name ("Playfair Display") or paste its fonts.google.com link
// Fonts are checked (the browser must be able to load them), then kept in Spotify's storage.
import type { CustomLyricFont } from '@lull/types';
import { removeFile, saveBlob } from './media';

const FONT = /\.(ttf|otf|woff2?)$/i;
const ZIP = /\.zip$/i;
const MAX = 30 * 1024 * 1024;
let open: Promise<CustomLyricFont[]> | null = null;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const rid = () => Math.random().toString(36).slice(2, 10);

/** "PlayfairDisplay-BoldItalic.ttf" → "Playfair Display Bold Italic" */
function niceName(file: string) {
  return file.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/-/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim().slice(0, 48) || 'My font';
}

// ── .zip (stored or deflate), enough for font downloads ──
async function unzip(buf: ArrayBuffer): Promise<{ name: string; data: Blob }[]> {
  const v = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('That zip file looks broken.');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out: { name: string; data: Blob }[] = [];
  for (let n = 0; n < count && v.getUint32(p, true) === 0x02014b50; n++) {
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), extra = v.getUint16(p + 30, true), comment = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nameLen));
    p += 46 + nameLen + extra + comment;
    const base = name.split('/').pop() || '';
    if (!FONT.test(base) || name.includes('__MACOSX') || base.startsWith('.')) continue;
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const raw = new Blob([new Uint8Array(buf, start, size)]);
    if (method === 0) out.push({ name: base, data: raw });
    else if (method === 8) out.push({ name: base, data: await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob() });
  }
  return out;
}

/** Font files from dropped / pasted files (zips opened). */
async function fontsFrom(files: File[]): Promise<{ name: string; data: Blob }[]> {
  const out: { name: string; data: Blob }[] = [];
  for (const f of files) {
    if (f.size > MAX * 3) continue;
    if (FONT.test(f.name) && f.size <= MAX) out.push({ name: f.name, data: f });
    else if (ZIP.test(f.name)) out.push(...await unzip(await f.arrayBuffer()));
  }
  return out;
}

/** A link: Google Fonts (name or page), a font file, or a zip. */
async function fontsFromLink(input: string): Promise<{ name: string; data: Blob }[]> {
  const s = input.trim();
  let family = '';
  const g = s.match(/fonts\.google\.com\/(?:specimen\/([^/?#]+)|.*[?&]family=([^&:#]+))/i);
  if (g) family = decodeURIComponent((g[1] || g[2]).replace(/\+/g, ' '));
  else if (!/^https?:\/\//i.test(s) && /^[a-z0-9 ]{2,40}$/i.test(s)) family = s;
  if (family) {
    const css = await (await fetch(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}:wght@400;700&display=swap`)).text();
    if (!/font-face/.test(css)) throw new Error(`Google Fonts has no font called “${family}”.`);
    // the "latin" part of the regular weight
    const blocks = css.split('/*').map((b) => b.trim());
    const latin = blocks.find((b) => /^latin \*\//.test(b) && /font-weight: 400/.test(b)) || blocks.find((b) => /font-weight: 400/.test(b)) || css;
    const url = latin.match(/url\((https:[^)]+)\)/)?.[1];
    if (!url) throw new Error('Couldn’t find the font file on Google Fonts.');
    const data = await (await fetch(url)).blob();
    return [{ name: `${family}.woff2`, data }];
  }
  if (!/^https:\/\//i.test(s)) throw new Error('Paste a link that starts with https://, or type a Google Fonts name.');
  let r: Response;
  try { r = await fetch(s); } catch { throw new Error('That site doesn’t allow downloads from inside Spotify. Download the font, then drop the file here.'); }
  if (!r.ok) throw new Error(`The site answered ${r.status}.`);
  const file = decodeURIComponent(new URL(r.url || s).pathname.split('/').pop() || 'font');
  const blob = await r.blob();
  const type = r.headers.get('content-type') || '';
  if (ZIP.test(file) || /zip/.test(type)) return unzip(await blob.arrayBuffer());
  if (FONT.test(file) || /font|octet-stream/.test(type)) return [{ name: FONT.test(file) ? file : `${file}.ttf`, data: blob }];
  throw new Error('That link isn’t a font file or a zip. Download the font, then drop the file here.');
}

/** Checks the browser can use it, then saves it. */
async function keep(fonts: { name: string; data: Blob }[]): Promise<CustomLyricFont[]> {
  const out: CustomLyricFont[] = [];
  for (const f of fonts.slice(0, 24)) {
    try {
      const face = new FontFace(`LullCheck-${rid()}`, await f.data.arrayBuffer());
      await face.load();
    } catch { continue; }
    const file = await saveBlob(f.data, f.name);
    out.push({ id: rid(), name: niceName(f.name), file });
  }
  return out;
}

export function removeFont(file: string) { return removeFile(file); }

export function openFontPicker(): Promise<CustomLyricFont[]> {
  if (open) return open;
  open = new Promise<CustomLyricFont[]>((resolve) => {
    const added: CustomLyricFont[] = [];
    const back = el('div', 'lgp-back');
    const box = el('div', 'lgp glass lfp');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Add a font');
    back.appendChild(box);

    const head = el('div', 'lgp-head');
    head.append(el('div', 'lgp-title', 'Add your own font'));
    const x = el('button', 'lgp-x', '✕');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close');
    head.append(x);

    const drop = el('div', 'lgp-drop lfp-drop');
    drop.append(el('b', '', 'Drop a font here'), el('span', '', ' (.ttf, .otf, .woff, .woff2, or the .zip you downloaded), or copy it in File Explorer and press Ctrl+V'));
    const linkRow = el('form', 'lgp-link');
    const link = el('input', 'lgp-input');
    link.placeholder = 'Google Fonts name, or a link to a font / zip';
    link.setAttribute('aria-label', 'Google Fonts name or link');
    const linkBtn = el('button', 'lgp-btn', 'Get it');
    linkBtn.type = 'submit';
    linkRow.append(link, linkBtn);
    const list = el('div', 'lfp-list');
    const foot = el('div', 'lgp-foot');
    const tip = el('div', 'lgp-tip', 'Free fonts: fonts.google.com, dafont.com, fontsquirrel.com. Fonts installed on Windows are in C:\\Windows\\Fonts (drag one in).');
    const status = el('span', 'lgp-status');
    const done = el('button', 'lgp-btn lgp-primary', 'Done');
    done.type = 'button';
    foot.append(tip, status, done);
    box.append(head, drop, linkRow, list, foot);

    let busy = false;
    const say = (t: string, keepIt = false) => { status.textContent = t; if (!keepIt) window.setTimeout(() => { if (status.textContent === t) status.textContent = ''; }, 5000); };
    async function run(get: () => Promise<{ name: string; data: Blob }[]>) {
      if (busy) return;
      busy = true;
      say('Adding…', true);
      try {
        const fonts = await get();
        if (!fonts.length) { say('No font files in there (.ttf, .otf, .woff, .woff2).'); return; }
        const ok = await keep(fonts);
        added.push(...ok);
        for (const f of ok) {
          const row = el('div', 'lfp-row');
          const sample = el('span', 'lfp-sample', 'Aa');
          const url = URL.createObjectURL(fonts.find((x) => niceName(x.name) === f.name)?.data || new Blob());
          const fam = `LullPrev-${f.id}`;
          new FontFace(fam, `url("${url}")`).load().then((face) => { document.fonts.add(face); sample.style.fontFamily = `'${fam}'`; }).catch(() => {});
          row.append(sample, el('span', 'lfp-name', f.name), el('span', 'lfp-ok', 'Added ✓'));
          list.append(row);
        }
        say(ok.length ? `Added ${ok.length} ${ok.length === 1 ? 'font' : 'fonts'}` : 'Those files aren’t fonts Lull can use.');
      } catch (e) {
        say(e instanceof Error ? e.message : 'Couldn’t add that.');
      } finally { busy = false; }
    }

    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files || [])];
      if (files.length) { e.preventDefault(); run(() => fontsFrom(files)); return; }
      if (e.target === link) return;
      const text = e.clipboardData?.getData('text') || '';
      if (text) { e.preventDefault(); link.value = text.trim(); run(() => fontsFromLink(text)); }
    };
    const stop = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
    box.addEventListener('dragenter', (e) => { stop(e); drop.classList.add('is-over'); });
    box.addEventListener('dragover', (e) => { stop(e); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; drop.classList.add('is-over'); });
    box.addEventListener('dragleave', (e) => { if (e.target === box) drop.classList.remove('is-over'); });
    box.addEventListener('drop', (e) => {
      stop(e);
      drop.classList.remove('is-over');
      const files = [...(e.dataTransfer?.files || [])];
      if (files.length) { run(() => fontsFrom(files)); return; }
      const text = e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text') || '';
      if (text) run(() => fontsFromLink(text.split('\n')[0]));
    });
    linkRow.onsubmit = (e) => { e.preventDefault(); if (link.value.trim()) run(() => fontsFromLink(link.value)); };

    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(); } };
    function finish() {
      document.removeEventListener('paste', onPaste, true);
      window.removeEventListener('keydown', onKey, true);
      back.remove();
      open = null;
      resolve(added);
    }
    x.onclick = finish;
    done.onclick = finish;
    back.onclick = (e) => { if (e.target === back) finish(); };
    document.addEventListener('paste', onPaste, true);
    window.addEventListener('keydown', onKey, true);
    (document.getElementById('lull-root') || document.body).appendChild(back);
    link.focus();
  });
  return open;
}
