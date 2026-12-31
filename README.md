# Lull on Spotify

Lull's look inside the Spotify desktop app on Windows and Mac. Open Spotify and you see Lull: Now Playing with live lyrics, the backdrop, GIF widgets, Library, Search, playlists, artists, albums and Lull's settings and fonts.

Underneath it is still Spotify. Your login, your songs, Liked Songs, playlists, queue, history, devices and audio are Spotify's own. Lull only changes how it looks.

## Install

**Windows**: open PowerShell and run:

```powershell
iwr -useb https://raw.githubusercontent.com/vowphobic/lull-spotify/main/install.ps1 | iex
```

You need the normal Spotify app from spotify.com/download (not the Microsoft Store version), logged in once.

**Mac**: open Terminal and run:

```bash
curl -fsSL https://raw.githubusercontent.com/vowphobic/lull-spotify/main/install.sh | bash
```

You need Spotify from spotify.com/download in your Applications folder, logged in once. Open a new Terminal window afterwards to use the `lull` command.

- If it says macOS didn't let Terminal change Spotify: open System Settings → Privacy & Security → App Management, turn on Terminal, and run `lull apply`.
- If Spotify won't open after applying, run `lull restore` and let us know your macOS and Spotify versions (`lull status`).
- Inside Spotify on a Mac, ⌘ takes the place of Ctrl: ⌘⇧L switches looks, ⌘V pastes, ⌘ + and ⌘ − change the size.

## Commands

| Command | What it does |
| --- | --- |
| `lull apply` | Put Lull into Spotify. Run it again after a Spotify update. |
| `lull restore` | Bring back Spotify's normal look. |
| `lull status` | Show what's installed. |
| `lull update` | Download the newest version and apply it. |
| `lull gifs` | Open your GIF folder (`Pictures\Lull GIFs`, on a Mac `~/Pictures/Lull GIFs`). |
| `lull uninstall` | Bring back normal Spotify and remove Lull on Spotify. |
| `lull debug` | Start Spotify with DevTools on http://localhost:9222. |

Inside Spotify, **Ctrl+Shift+L** (⌘⇧L on a Mac) switches between Lull and Spotify's normal look. Settings → Spotify has buttons for Spotify's own settings (audio quality, equalizer, logging out) and for the normal look.

## What works

- Play, pause, skip, seek, volume, shuffle, repeat, queue (add, play next, remove). Every button controls Spotify's own player.
- Right-click any song (or press ⋯ on it) for play next, add to queue, add to playlist, like, song radio, go to artist / album and copy link.
- Crossfade from 1 to 12 seconds (Settings → Sound). It's Spotify's own crossfade, so changing it in either look changes both. **Smooth endings** (on by default) starts each fade where the song winds down, up to the length you picked, so the next song doesn't come in over a song that's still going.
- Songs from a playlist, an album or Liked Songs play inside that playlist or album, so Spotify shows "Playing from…" and keeps your history.
- Liked Songs fills the window like Spotify's own page. Play and shuffle play all of your liked songs, not just the ones on screen.
- A search box on Liked Songs and on every playlist finds songs by title, artist or album.
- Library: Liked Songs as Lull's Songs, Albums and Artists tabs, plus your Spotify playlists. Creating, renaming, deleting and editing playlists changes them in Spotify. Drag a playlist onto another to change their order (Spotify's sidebar shows the new order too).
- Search, artist pages, album pages and charts come from Spotify.
- Lyrics come from Spotify, timed by Spotify. LRCLIB is a backup when Spotify has none (you can turn that off in Settings → Lyrics).
- An ad blocker for free Spotify accounts: it switches off Spotify's ad slots (audio, video, banners, home page). If an audio ad gets through anyway, it's turned down until you can't hear it, and your volume comes back with the next song. On Premium there are no ads to block.
- Lull's backdrop, themes, fonts, scenes and the Chat widget, plus your own GIFs and clips. They're kept in Spotify's storage on this PC.
- Your mouse's side buttons go back and forward through Lull's pages (Spotify's normal look keeps them for Spotify).
- Spotify opens where you left it: same volume, same song, paused at the second you closed it.
- Animations follow your screen: up to about 144 fps on fast screens in Settings → Performance → Quality (Balanced is 60, Battery 30).

## Size & layout

Settings → Appearance → **Size & layout**, or the player's **···** → **Edit layout** (a panel over Now Playing, so you see every change):

- **Interface size**: how big Lull is. Ctrl + and Ctrl − change it too. Spotify's normal look keeps its own zoom, and `lull restore` puts your Spotify zoom back.
- **Cards side** (left or right), **card column width**, **cards position** (top, middle, bottom), **space between cards**, **card order**, and whether the Now Playing card and the widgets show.

**Liked Songs cover**: hover the heart on Liked Songs and pick **Change cover** (any picture, GIF or clip). It's shown in Lull only; Spotify's own Liked Songs picture can't be changed.

## Your fonts

Settings → Lyrics → **Add your own** (the last font tile) opens Lull's font window. Any of these work:

- drop a font file (.ttf, .otf, .woff, .woff2) or the .zip a font site gave you, or copy it in File Explorer and press Ctrl+V
- type a Google Fonts name (like `Playfair Display`) or paste its fonts.google.com link
- paste a link to a font file or zip (some sites only allow downloading in the browser; then download it and drop the file in)

Fonts installed on Windows are in `C:\Windows\Fonts`: drag one in. Imported fonts are kept in Spotify's storage on this PC.

## Your GIFs

Spotify can't open the Windows file picker, so **Add** in the GIF widget opens Lull's own one. It shows:

- the GIFs from your Lull app's custom widget, and everything in `Pictures\Lull GIFs` (run `lull gifs` to open it). Put new ones there and run `lull apply` again.
- anything you drop on it, or paste with Ctrl+V: a file copied in File Explorer, a copied picture, or a link to a .gif, .png, .jpg, .webp, .mp4 or .webm.

The first time Lull on Spotify starts, the custom widget is set up the way you had it in the Lull app.

## Updates

Lull on Spotify checks GitHub every few hours. When there's a new version, a popup and a small notice appear (also in Settings → About). Press **Update now**: Lull downloads the new version from GitHub and reloads with it a few seconds later, no PowerShell or Terminal needed. It's kept in Spotify's storage until your next `lull update`, and if it ever fails to start, the installed version comes back by itself. (Copies installed before version 1.3.0 need one `lull update` by hand first. A version that changes what `lull apply` sets up also asks for `lull update` once.) A Spotify update can undo Lull; run `lull apply` again after one.

Left out on purpose: Lull's accounts page (Apple Music, SoundCloud, free music sources), local music folders, and AI lyric timing.

## How it works

Spotify's interface is a web app in `%APPDATA%\Spotify\Apps\xpui.spa`. `lull.ps1` adds Lull's interface (`dist/`) to it, plus one small hook so Lull can talk to Spotify's player, library and search from inside the app. The original file is backed up to `%LOCALAPPDATA%\Lull-Spotify\backup` and `lull restore` puts it back.

On a Mac, `lull.sh` does the same to `Spotify.app/Contents/Resources/Apps/xpui.spa`, with only what comes with macOS (bash, perl, zip, unzip). Its backup and the `lull` command live in `~/.lull-spotify`.

If [Zest](https://github.com/vowphobic/zest) is applied, Lull on Spotify takes its place. Run `zest apply` afterwards to switch back to Zest. Don't run both on top of each other: run `lull restore` before `zest apply`.

## Building

`dist/` is built from Lull's own source folder (Lull's files are never changed):

```powershell
npm install
$env:LULL_SRC = "C:\path\to\Lull\src"   # default: ..\..\Lull\src
npm run build
```

`vite.config.ts` lists the few Lull files that are swapped (`src/overrides/`) and the small text patches. Each patch must match exactly once, so a Lull update can't silently break them. `src/shim.ts` answers Lull's `window.lull` calls with Spotify, and `src/player.ts` connects Lull's player to Spotify's.
