// Your own GIFs / pictures / clips for Lull's custom widget, kept in Spotify's browser storage
// (IndexedDB). Lull stores them as "paths"; here a path is "lullmedia:<id>/<file name>" and
// mediaUrl() turns it into a blob: URL. Everything is loaded once at start (mediaUrl must
// answer instantly).
const DB = 'lull-media';
const STORE = 'files';
const PREFIX = 'lullmedia:';
const MAX_BYTES = 60 * 1024 * 1024; // one file
const urls = new Map<string, string>();

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally { db.close(); }
}

/** Load every saved file into a blob: URL (call before the app renders). */
export async function loadMedia(): Promise<void> {
  try {
    const keys = (await tx('readonly', (s) => s.getAllKeys())) as string[];
    for (const k of keys) {
      const blob = (await tx('readonly', (s) => s.get(k))) as Blob | undefined;
      if (blob) urls.set(String(k), URL.createObjectURL(blob));
    }
  } catch (e) { console.warn('[lull] media load', e); }
}

export const isMediaPath = (p: string) => String(p || '').startsWith(PREFIX);
export const mediaUrlOf = (p: string) => urls.get(String(p)) || '';

const OK = /\.(gif|png|jpe?g|webp|mp4|webm)$/i;
const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export async function saveFiles(files: File[]): Promise<string[]> {
  const out: string[] = [];
  for (const f of files) {
    if (!f || !OK.test(f.name) || f.size > MAX_BYTES) continue;
    const key = `${PREFIX}${rid()}/${f.name.replace(/[\\/]/g, '_')}`;
    try {
      await tx('readwrite', (s) => s.put(f, key));
      urls.set(key, URL.createObjectURL(f));
      out.push(key);
    } catch (e) { console.warn('[lull] media save', e); }
  }
  return out;
}

export async function removeFile(path: string) {
  if (!isMediaPath(path)) return;
  try { await tx('readwrite', (s) => s.delete(path)); } catch { /* ignore */ }
  const u = urls.get(path);
  if (u) URL.revokeObjectURL(u);
  urls.delete(path);
}

/** A file picker for pictures and short clips. Resolves with the chosen files ([] if cancelled). */
export function pickFiles(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = '.gif,.png,.jpg,.jpeg,.webp,.mp4,.webm,image/*,video/mp4,video/webm';
    input.style.display = 'none';
    let done = false;
    const finish = (f: File[]) => { if (done) return; done = true; input.remove(); resolve(f); };
    input.onchange = () => finish([...(input.files || [])]);
    // no 'cancel' event in older Chromium: when focus comes back without a change, it was cancelled
    window.addEventListener('focus', () => setTimeout(() => finish([...(input.files || [])]), 800), { once: true });
    document.body.appendChild(input);
    input.click();
  });
}

// Drag & drop: Lull asks for a File's "path"; we hand out a temporary one that remembers the File.
const dropped = new Map<string, File>();
let dropN = 0;
export function pathForDropped(f: File): string {
  const p = `drop:${++dropN}/${f.name}`;
  dropped.set(p, f);
  if (dropped.size > 50) dropped.delete(dropped.keys().next().value as string);
  return p;
}
export async function importDropped(paths: string[]): Promise<string[]> {
  const files = paths.map((p) => dropped.get(p)).filter((f): f is File => !!f);
  return saveFiles(files);
}
