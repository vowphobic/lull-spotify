// Builds Lull's own interface (straight from Lull's source folder, which is never changed)
// into one script + one stylesheet that run inside Spotify's window.
//
//   LULL_SRC   Lull's src folder (default: ../../Lull/src)
//
// Three ways this project adapts Lull, smallest first:
//   1. src/shim.ts        window.lull (Lull's bridge to "the computer") answered by Spotify
//   2. OVERRIDES          a few Lull files swapped for our own (src/overrides/…)
//   3. PATCHES            small text edits applied to Lull files while building; each one must
//                         match exactly once, or the build stops (so a Lull update can't
//                         silently break them)
import { resolve, normalize } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const LULL_SRC = resolve(process.env.LULL_SRC || resolve(__dirname, '../../Lull/src'));
if (!existsSync(resolve(LULL_SRC, 'App.tsx'))) throw new Error(`Lull's source wasn't found at ${LULL_SRC} (set LULL_SRC)`);
const HERE = resolve(__dirname, 'src');
const PKG_VERSION: string = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')).version;

/** Lull file (relative to LULL_SRC) → our replacement (relative to src/). */
const OVERRIDES: Record<string, string> = {
  // the Connections page (connect Spotify / Apple Music / SoundCloud…) → a small "Spotify" page
  'components/settings/AccountsSection.tsx': 'overrides/SpotifySection.tsx',
  // Lull's own EQ only shapes audio Lull plays itself; Spotify's sound settings are Spotify's
  'components/settings/EqualizerSection.tsx': 'overrides/SoundSection.tsx',
  // Lull's own Spotify player (Web Playback SDK) — not needed, Spotify itself plays
  'audio/spotifyDevice.ts': 'overrides/spotifyDevice.ts',
};

interface Patch { file: string; find: string | RegExp; replace: string; why: string }
const PATCHES: Patch[] = [
  {
    file: 'components/settings/SettingsView.tsx',
    why: 'no local speech model inside Spotify: the "match timing" and "AI lyrics" rows go',
    find: /<Row label="Match timing to the song"[\s\S]*?<\/Row>\s*/,
    replace: '',
  },
  {
    file: 'components/settings/SettingsView.tsx',
    why: 'no local speech model inside Spotify: the "match timing" and "AI lyrics" rows go',
    find: /<Row label="AI lyrics when none are found"[\s\S]*?<\/Row>\s*/,
    replace: '',
  },
  {
    file: 'components/settings/SettingsView.tsx',
    why: 'Spotify decides fades (crossfade lives in Spotify’s settings)',
    find: /<Card title="Playback" icon="🎚️">[\s\S]*?<\/Card>\s*/,
    replace: '',
  },
  {
    file: 'components/settings/SettingsView.tsx',
    why: 'lyrics come from Spotify first; LRCLIB is only the backup',
    find: 'hint="Looks up synced lyrics on LRCLIB when no .lrc file exists."',
    replace: 'hint="When Spotify has no lyrics for a song, look on LRCLIB (a free lyrics site)."',
  },
  {
    file: 'components/settings/SettingsView.tsx',
    why: 'scenes live in Spotify’s storage, there is no folder to open',
    find: /\s*<Button onClick=\{\(\) => run\('scenes', \(\) => window\.lull\.scenes\.openFolder\(\)\)\}>Open scenes folder<\/Button>/,
    replace: '',
  },
  {
    file: 'components/settings/SettingsView.tsx',
    why: 'no data folder inside Spotify',
    find: /\s*<Button onClick=\{\(\) => run\('data', \(\) => window\.lull\.app\.openUserData\(\)\)\}>Open data folder<\/Button>/,
    replace: '',
  },
  {
    file: 'store/index.ts',
    why: 'no "Music apps" or "Library folders" pages inside Spotify (songs come from Spotify)',
    find: "export const SETTINGS_TABS = ['appearance', 'lyrics', 'sound', 'connections', 'music-apps', 'widgets', 'library', 'performance', 'about'] as const;",
    replace: "const ALL_SETTINGS_TABS = ['appearance', 'lyrics', 'sound', 'connections', 'music-apps', 'widgets', 'library', 'performance', 'about'] as const;\nexport const SETTINGS_TABS = ALL_SETTINGS_TABS.filter((t) => t !== 'music-apps' && t !== 'library') as unknown as typeof ALL_SETTINGS_TABS;",
  },
  {
    file: 'components/settings/tabs.ts',
    why: 'the Connections page becomes the Spotify page',
    find: "connections: { label: 'Connections', title: 'Connections', desc: 'Streaming accounts and free music sources.' },",
    replace: "connections: { label: 'Spotify', title: 'Spotify', desc: 'Your account, Spotify’s own settings, and how to take Lull off.' },",
  },
  {
    file: 'components/settings/tabs.ts',
    why: 'Spotify makes the sound',
    find: "desc: 'Equalizer and how songs fade in and out.'",
    replace: "desc: 'Spotify plays the music: its equalizer and crossfade are in Spotify’s settings.'",
  },
  {
    file: 'components/search/SearchView.tsx',
    why: 'every song plays in full through Spotify',
    find: "'The most played songs right now · plays in full when available from free sources or your library.'",
    replace: "'The most played songs on Spotify right now.'",
  },
  {
    file: 'components/shell/UpdatePill.tsx',
    why: 'updates come from GitHub through "lull update", not a background download',
    find: '<span className="upd-text">Lull {s.version} is ready</span>',
    replace: "<span className=\"upd-text\">{s.version ? `Lull on Spotify ${s.version} is out` : 'A new Lull on Spotify is out'}</span>",
  },
  {
    file: 'components/shell/UpdatePill.tsx',
    why: 'the button copies "lull update" (Spotify can’t run PowerShell)',
    find: '>Restart</button>',
    replace: '>Copy “lull update”</button>',
  },
  {
    file: 'components/settings/SettingsView.tsx',
    why: 'update texts for Lull on Spotify',
    find: "ready: 'An update is ready — restart to use it.',",
    replace: "ready: 'A new version is out: run “lull update” in PowerShell.',",
  },
  {
    file: 'components/settings/SettingsView.tsx',
    why: 'update texts for Lull on Spotify',
    find: "dev: 'Updates are off in development builds.',",
    replace: "dev: 'Update checks are off (this copy was applied from a local folder).',",
  },
  {
    file: 'components/settings/SettingsView.tsx',
    why: 'the button copies "lull update"',
    find: "Restart{upd.version ? ` to ${upd.version}` : ''}</Button>",
    replace: 'Copy “lull update”</Button>',
  },
  {
    file: 'components/settings/SettingsView.tsx',
    why: 'Size & layout card (Lull on Spotify)',
    find: "import CustomWidgetSettings from './CustomWidgetSettings';",
    replace: "import CustomWidgetSettings from './CustomWidgetSettings';\nimport LayoutCard from '@sp/LayoutControls';",
  },
  {
    file: 'components/settings/SettingsView.tsx',
    why: 'Size & layout card in Appearance, after Colours',
    find: '      <Card title="Background" icon="🌌"',
    replace: '      <LayoutCard />\n      <Card title="Background" icon="🌌"',
  },
  {
    file: 'components/nowplaying/PlayerMenu.tsx',
    why: '"Edit layout" in the player menu',
    find: "import PlayerAddToPlaylist from '../playlist/PlayerAddToPlaylist';",
    replace: "import PlayerAddToPlaylist from '../playlist/PlayerAddToPlaylist';\nimport { openLayoutEditor } from '@sp/LayoutControls';",
  },
  {
    file: 'components/nowplaying/PlayerMenu.tsx',
    why: '"Edit layout" in the player menu',
    find: '        <IconEdit size={15} /> Edit scene\n      </button>',
    replace: '        <IconEdit size={15} /> Edit scene\n      </button>\n      <button className="pc-menu-item" role="menuitem" onClick={run(openLayoutEditor)}>\n        <IconEdit size={15} /> Edit layout\n      </button>',
  },
  {
    file: 'components/liked/LikedView.tsx',
    why: 'your own Liked Songs cover',
    find: '<div className="lk-art" aria-hidden><Heart size={64} /></div>',
    replace: '<LikedArt heart={<Heart size={64} />} />',
  },
  {
    file: 'components/liked/LikedView.tsx',
    why: 'your own Liked Songs cover',
    find: "import type { Track, TrackSource } from '../../types';",
    replace: "import type { Track, TrackSource } from '../../types';\nimport LikedArt from '@sp/LikedArt';",
  },
  {
    file: 'components/playlist/PlaylistCard.tsx',
    why: 'drag playlists to reorder them',
    find: "import './PlaylistCard.css';",
    replace: "import './PlaylistCard.css';\nimport { dragProps } from '@sp/playlistDrag';",
  },
  {
    file: 'components/playlist/PlaylistCard.tsx',
    why: 'drag playlists to reorder them',
    find: '<div className="cr-card plc-card" role="button" tabIndex={0} onClick={open}',
    replace: '<div className="cr-card plc-card" {...dragProps(p.id)} role="button" tabIndex={0} onClick={open}',
  },
  {
    file: 'App.tsx',
    why: 'Spotify always knows what was playing, so open where the owner chose (Now Playing by default)',
    find: "s.startView === 'nowplaying' && !restored ? 'search' : s.startView",
    replace: "(void restored, s.startView)",
  },
  {
    file: 'audio/clock.ts',
    why: 'smoother lyrics, progress bar and visualizer on 120 Hz+ screens (the work per frame is tiny)',
    find: "targetFps = mode === 'battery' ? 30 : mode === 'balanced' ? 45 : 60;",
    replace: "targetFps = mode === 'battery' ? 30 : mode === 'balanced' ? 60 : 144;",
  },
  {
    file: 'components/settings/SettingsView.tsx',
    why: 'say what the Performance modes do here',
    find: "quality: 'Animations at ≈ 60 fps",
    replace: "quality: 'Animations at your screen’s rate (up to ≈ 144 fps)",
  },
  {
    file: 'components/settings/SettingsView.tsx',
    why: 'say what the Performance modes do here',
    find: "balanced: 'Animations at ≈ 45 fps",
    replace: "balanced: 'Animations at ≈ 60 fps",
  },
];

function lullAdapter(): Plugin {
  const abs = (rel: string) => normalize(resolve(LULL_SRC, rel)).toLowerCase();
  const overrides = new Map(Object.entries(OVERRIDES).map(([from, to]) => [abs(from), resolve(HERE, to)]));
  const patches = new Map<string, Patch[]>();
  for (const p of PATCHES) { const k = abs(p.file); patches.set(k, [...(patches.get(k) ?? []), p]); }
  const used = new Set<Patch>();
  return {
    name: 'lull-adapter',
    enforce: 'pre',
    async resolveId(source, importer, opts) {
      if (!importer || !source.startsWith('.')) return null;
      const r = await this.resolve(source, importer, { ...opts, skipSelf: true });
      if (!r) return null;
      const hit = overrides.get(normalize(r.id.split('?')[0]).toLowerCase());
      return hit ?? null;
    },
    transform(code, id) {
      const list = patches.get(normalize(id.split('?')[0]).toLowerCase());
      if (!list) return null;
      let out = code;
      for (const p of list) {
        const n = typeof p.find === 'string' ? out.split(p.find).length - 1 : (out.match(new RegExp(p.find.source, p.find.flags.replace('g', '') + 'g')) || []).length;
        if (n !== 1) this.error(`Lull patch (${p.why}) matched ${n} times in ${p.file} — Lull changed; update vite.config.ts`);
        out = out.replace(p.find, p.replace);
        used.add(p);
      }
      return { code: out, map: null };
    },
    buildEnd() {
      const missed = PATCHES.filter((p) => !used.has(p));
      if (missed.length) this.error(`Lull patches never applied (file not in the build?): ${missed.map((p) => p.file).join(', ')}`);
    },
  };
}

export default defineConfig({
  base: '/lull/',
  plugins: [lullAdapter(), react()],
  resolve: {
    alias: { '@lull': LULL_SRC, '@sp': HERE },
    // one React / zustand for both Lull's files and ours
    dedupe: ['react', 'react-dom', 'zustand'],
  },
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
    __LULL_SP_VERSION__: JSON.stringify(PKG_VERSION),
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'chrome120',
    sourcemap: false,
    cssCodeSplit: false,
    assetsInlineLimit: 4096,
    rollupOptions: {
      input: resolve(HERE, 'main.tsx'),
      output: {
        format: 'iife',
        inlineDynamicImports: true,
        entryFileNames: 'lull.js',
        assetFileNames: (a) => (a.name?.endsWith('.css') ? 'lull.css' : 'assets/[name]-[hash][extname]'),
      },
    },
  },
  server: { fs: { allow: [LULL_SRC, __dirname] } },
});
