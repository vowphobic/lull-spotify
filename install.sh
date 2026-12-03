#!/bin/bash
# Lull on Spotify installer for macOS.  Run this in Terminal:
#   curl -fsSL https://raw.githubusercontent.com/vowphobic/lull-spotify/main/install.sh | bash
#
# It downloads Lull on Spotify from GitHub into ~/.lull-spotify/app, adds a "lull" command
# (lull apply / restore / status / update / uninstall) and puts Lull into Spotify.
# Options: LULL_REPO=owner/repo, LULL_BRANCH=main, LULL_ZIP=/path/to/lull-spotify.zip
# (install from a local zip instead of GitHub).

set -euo pipefail

REPO="${LULL_REPO:-vowphobic/lull-spotify}"
BRANCH="${LULL_BRANCH:-main}"
HOME_DIR="${LULL_HOME:-$HOME/.lull-spotify}"
APP_DIR="$HOME_DIR/app"
BIN="$HOME_DIR/bin"

say()  { printf '\033[90m[lull]\033[0m %s\n' "$*"; }
good() { printf '\033[32m[lull] %s\033[0m\n' "$*"; }
die()  { printf '\033[31m[lull] %s\033[0m\n' "$*" >&2; exit 1; }

echo ''
printf '\033[35m  L U L L   on Spotify  -  Lull'"'"'s look, lyrics and widgets, playing your Spotify\033[0m\n'
echo ''

[ "$(uname -s)" = "Darwin" ] || [ -n "${LULL_SPOTIFY_APP:-}" ] || die 'This installer is for macOS. On Windows, use the PowerShell one in the README.'

# 1. Spotify has to be the normal desktop app
if [ -z "${LULL_SPOTIFY_APP:-}" ] && [ ! -d /Applications/Spotify.app ] && [ ! -d "$HOME/Applications/Spotify.app" ]; then
  die 'Spotify is not installed. Get it from https://www.spotify.com/download, put it in Applications, log in once, then run this again.'
fi

# 2. download + unpack
TMP="$(mktemp -d "${TMPDIR:-/tmp}/lull-install.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
SHA=""
if [ -n "${LULL_ZIP:-}" ]; then
  say "using local package $LULL_ZIP"
  cp "$LULL_ZIP" "$TMP/lull.zip"
else
  # the newest commit, downloaded by its id (the plain branch zip can be a cached older copy)
  SHA="$(curl -fsSL -H 'User-Agent: lull-spotify-installer' "https://api.github.com/repos/$REPO/commits/$BRANCH" 2>/dev/null \
    | perl -0ne 'print $1 if /"sha"\s*:\s*"([0-9a-f]{40})"/' || true)"
  if [ -n "$SHA" ]; then URL="https://codeload.github.com/$REPO/zip/$SHA"; say "downloading from github.com/$REPO (version ${SHA:0:7}) ..."
  else URL="https://github.com/$REPO/archive/refs/heads/$BRANCH.zip"; say "downloading from github.com/$REPO ..."; fi
  curl -fsSL "$URL" -o "$TMP/lull.zip" || die "Couldn't download Lull on Spotify. Check your internet connection and try again."
fi
mkdir -p "$TMP/x"
unzip -q "$TMP/lull.zip" -d "$TMP/x"
SRC="$(dirname "$(find "$TMP/x" -name lull.sh -type f | sed -n 1p)")"
[ -f "$SRC/lull.sh" ] || die 'The download does not contain lull.sh.'
[ -f "$SRC/dist/lull.js" ] || die "The download does not contain Lull's interface (dist/lull.js)."

# 3. install to ~/.lull-spotify/app (the Spotify backup next to it is kept)
rm -rf "$APP_DIR"
mkdir -p "$APP_DIR"
for item in lull.sh dist README.md LICENSE; do
  [ -e "$SRC/$item" ] && cp -R "$SRC/$item" "$APP_DIR/"
done
chmod +x "$APP_DIR/lull.sh"
if [ -n "$SHA" ]; then
  printf '{"repo":"%s","branch":"%s","sha":"%s","installedAt":"%s"}\n' "$REPO" "$BRANCH" "$SHA" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$APP_DIR/installed.json"
fi
say "installed to $APP_DIR"

# 4. the "lull" command
mkdir -p "$BIN"
printf '#!/bin/bash\nexec "%s/lull.sh" "$@"\n' "$APP_DIR" > "$BIN/lull"
chmod +x "$BIN/lull"
LINE="export PATH=\"$BIN:\$PATH\" # lull-spotify"
added=""
for rc in "$HOME/.zshrc" "$HOME/.bash_profile"; do
  # zsh is the Mac default; .bash_profile only if it's already there
  if [ "$rc" = "$HOME/.bash_profile" ] && [ ! -f "$rc" ]; then continue; fi
  if [ ! -f "$rc" ] || ! grep '# lull-spotify' "$rc" >/dev/null; then echo "$LINE" >> "$rc"; added=1; fi
done
[ -n "$added" ] && say 'added the "lull" command (open a new Terminal window to use it)'

# 5. apply
say 'putting Lull into Spotify...'
if ! "$APP_DIR/lull.sh" apply; then die "Something went wrong (see above). Spotify wasn't changed."; fi

echo ''
good "Done! Spotify now opens in Lull. Ctrl+Shift+L (or Cmd+Shift+L) switches to Spotify's normal look and back."
good 'Commands:  lull apply | lull restore | lull status | lull update | lull uninstall'
good 'After a Spotify update, just run:  lull apply'
