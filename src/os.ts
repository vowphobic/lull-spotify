// Windows or Mac: the words and keys Lull shows inside Spotify.
const nav = typeof navigator !== 'undefined' ? navigator : null;
export const isMac = /Mac/i.test(String((nav as { userAgentData?: { platform?: string } } | null)?.userAgentData?.platform || nav?.platform || nav?.userAgent || ''));

/** "Ctrl+V" / "⌘V" */
export const key = (k: string) => (isMac ? `⌘${k}` : `Ctrl+${k}`);
/** Ctrl on Windows, Cmd on Mac (either one works for the look switch on Mac) */
export const modKey = (e: KeyboardEvent | MouseEvent) => (isMac ? e.metaKey || e.ctrlKey : e.ctrlKey);
export const fileApp = isMac ? 'Finder' : 'File Explorer';
export const terminal = isMac ? 'Terminal' : 'PowerShell';
export const lookKey = isMac ? '⌘⇧L' : 'Ctrl+Shift+L';
export const zoomKeys = isMac ? '⌘ + and ⌘ −' : 'Ctrl + and Ctrl −';
export const systemFonts = isMac
  ? 'Fonts on your Mac: open Font Book, right-click a font, Show in Finder, and drag it in.'
  : 'Fonts installed on Windows are in C:\\Windows\\Fonts (drag one in).';
export const gifFolderName = isMac ? 'Pictures/Lull GIFs' : 'Pictures\\Lull GIFs';
