#!/bin/bash
# Lull on Spotify - Lull's interface inside the Spotify desktop app (macOS).
#
#   lull apply      put Lull into Spotify (Spotify restarts showing Lull)
#   lull restore    put Spotify's normal interface back
#   lull status     show what's installed
#   lull gifs       open your GIF folder (Pictures/Lull GIFs); run "lull apply" after adding files
#   lull debug      start Spotify with DevTools on http://localhost:9222
#   lull update     download the newest version from GitHub and apply it
#   lull uninstall  put Spotify back to normal and remove Lull on Spotify
#
# How it works (same as lull.ps1 on Windows):
#   Spotify's interface is a web app zipped into Spotify.app/Contents/Resources/Apps/xpui.spa
#   (most of its code lives, as UTF-16 text, inside the V8 startup snapshot). This script pulls
#   that code out, adds one hook so Lull can reach Spotify's internal "platform" object (its
#   player, library, playlists, search), and writes it with Lull's interface (dist/) into a new
#   xpui.spa. Nothing else of Spotify changes: your login, songs, playlists and history are
#   Spotify's. The original xpui.spa is backed up to ~/.lull-spotify/backup.
# Only tools that come with macOS are used: bash, perl, zip, unzip.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIST="$ROOT/dist"
STATE="${LULL_HOME:-$HOME/.lull-spotify}"
BACKUP_DIR="$STATE/backup"
BACKUP_SPA="$BACKUP_DIR/xpui.spa"
BACKUP_VER="$BACKUP_DIR/version.txt"
ZOOM_FILE="$STATE/spotify-zoom.txt"
SPOTIFY_DATA="$HOME/Library/Application Support/Spotify"
GIF_DIR="$HOME/Pictures/Lull GIFs"
LULL_APP_DIR="$HOME/Library/Application Support/Lull"   # the Lull app: its widget GIFs come along
# What this script sets up for Lull (see APPLY_LEVEL in lull.ps1; keep them in step)
APPLY_LEVEL=1

say()  { printf '\033[90m[lull]\033[0m %s\n' "$*"; }
good() { printf '\033[32m[lull] %s\033[0m\n' "$*"; }
warn() { printf '\033[33m[lull] %s\033[0m\n' "$*"; }
die()  { printf '\033[31m[lull] %s\033[0m\n' "$*" >&2; exit 1; }

need() { command -v "$1" >/dev/null 2>&1 || die "\"$1\" is missing on this Mac. It normally comes with macOS; install Apple's command line tools with:  xcode-select --install"; }

find_app() {
  if [ -n "${LULL_SPOTIFY_APP:-}" ]; then echo "$LULL_SPOTIFY_APP"; return; fi
  for a in "/Applications/Spotify.app" "$HOME/Applications/Spotify.app"; do
    if [ -d "$a" ]; then echo "$a"; return; fi
  done
  if command -v mdfind >/dev/null 2>&1; then
    local f; f="$(mdfind "kMDItemCFBundleIdentifier == 'com.spotify.client'" 2>/dev/null | sed -n 1p || true)"
    if [ -n "$f" ]; then echo "$f"; return; fi
  fi
  echo ""
}

APP="$(find_app)"
SPA="$APP/Contents/Resources/Apps/xpui.spa"

spotify_version() {
  local plist="$APP/Contents/Info.plist"
  if [ -x /usr/libexec/PlistBuddy ]; then /usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$plist" 2>/dev/null && return; fi
  # plain-text plist fallback
  perl -0ne 'print $1 if /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)</' "$plist" 2>/dev/null || echo unknown
}

zip_has() { unzip -Z1 "$1" 2>/dev/null | sed 's#^/##' | grep -x "$2" >/dev/null; }  # (no grep -q: with pipefail its early exit can read as failure)
lull_patched() { zip_has "$1" 'lull/lull.js'; }
zest_patched() { zip_has "$1" 'zest/loader.js'; }

spotify_running() { pgrep -x Spotify >/dev/null 2>&1; }
stop_spotify() {
  spotify_running || return 0
  say 'closing Spotify...'
  # a normal quit first, so Spotify (and Lull) save where you were
  osascript -e 'quit app "Spotify"' >/dev/null 2>&1 || true
  for _ in $(seq 1 30); do spotify_running || break; sleep 0.5; done
  if spotify_running; then pkill -x Spotify 2>/dev/null || true; sleep 1; fi
}
start_spotify() {
  [ -n "${LULL_NO_LAUNCH:-}" ] && return 0
  if [ $# -gt 0 ]; then open -a "$APP" --args "$@"; else open -a "$APP"; fi
}

# ── your Spotify zoom (Lull sets its own size while it shows; "lull restore" puts yours back) ──
spotify_prefs() { find "$SPOTIFY_DATA/Users" -maxdepth 2 -name prefs -type f 2>/dev/null || true; }
saved_zoom() { if [ -f "$ZOOM_FILE" ]; then grep -E '^-?[0-9]+$' "$ZOOM_FILE" | sed -n 1p || true; fi; }
save_zoom() {
  [ -f "$ZOOM_FILE" ] && return 0   # only your own zoom, from before Lull ever changed it
  local z=0 p v
  while IFS= read -r p; do
    [ -n "$p" ] || continue
    v="$(grep -E '^app\.browser\.zoom-level=-?[0-9]+' "$p" | sed -n '1s/.*=//p' | tr -d '\r' || true)"
    if [ -n "$v" ]; then z="$v"; break; fi
  done < <(spotify_prefs)
  mkdir -p "$STATE"; echo "$z" > "$ZOOM_FILE"
}
restore_zoom() {   # Spotify must be closed
  local z p; z="$(saved_zoom)"
  [ -n "$z" ] || return 0
  while IFS= read -r p; do
    [ -n "$p" ] || continue
    Z="$z" perl -0pi -e 's/^app\.browser\.zoom-level=-?\d+\r?\n?//mg; $_ .= "\n" if length && !/\n\z/; $_ .= "app.browser.zoom-level=$ENV{Z}\n" if $ENV{Z} ne "0";' "$p"
  done < <(spotify_prefs)
  rm -f "$ZOOM_FILE"
}

# The untouched xpui.spa to build from (copied into our backup folder).
clean_spa() {
  local version="$1"
  mkdir -p "$BACKUP_DIR"
  if zest_patched "$SPA"; then die 'Spotify has another mod (Zest) applied. Remove it first, then run "lull apply".'; fi
  if ! lull_patched "$SPA"; then
    cp -f "$SPA" "$BACKUP_SPA"
    echo "$version" > "$BACKUP_VER"
    say "backed up the clean Spotify interface (Spotify $version)"
    return 0
  fi
  [ -f "$BACKUP_SPA" ] || die 'Spotify already has Lull but no backup was found. Reinstall Spotify, then run "lull apply".'
  local bv=""; [ -f "$BACKUP_VER" ] && bv="$(tr -d '\r\n' < "$BACKUP_VER")"
  if [ -n "$bv" ] && [ "$bv" != "$version" ]; then die "The backup is from Spotify $bv but Spotify $version is installed. Reinstall Spotify, then run \"lull apply\"."; fi
}

# Spotify's main code (from the snapshot or the spa), with the hook that hands Lull the platform
# object, every GraphQL query Spotify knows, and the GIFs / widget setup. Works in an unpacked
# copy of the spa ($1).
build_dir() {
  local dir="$1" snap="" arch
  arch="$(uname -m)"
  if [ -d "$APP/Contents/Frameworks" ]; then
    snap="$(find "$APP/Contents/Frameworks" -name "v8_context_snapshot*${arch}*.bin" 2>/dev/null | sed -n 1p || true)"
    [ -n "$snap" ] || snap="$(find "$APP/Contents/Frameworks" -name 'v8_context_snapshot*.bin' 2>/dev/null | sed -n 1p || true)"
  fi
  mkdir -p "$GIF_DIR"
  local installed="$ROOT/installed.json"
  SNAP="$snap" DIR="$dir" DIST="$DIST" GIF_DIR="$GIF_DIR" LULL_APP_DIR="$LULL_APP_DIR" \
  INSTALLED="$installed" APPLY_LEVEL="$APPLY_LEVEL" ZOOM="$(saved_zoom)" VERSION="$2" perl -CSD -Mstrict -Mwarnings -e '
    use Encode qw(encode decode);
    use JSON::PP;
    use File::Find;
    use File::Copy;
    use File::Path qw(make_path);
    my $dir = $ENV{DIR};
    sub slurp { my ($p) = @_; open(my $f, "<:raw", $p) or die "read $p: $!"; local $/; my $t = <$f>; close $f; return $t; }   # raw bytes: the code of Spotify has characters strict UTF-8 would replace
    sub spit  { my ($p, $t) = @_; my ($d) = $p =~ m{^(.*)/}; make_path($d) if $d; open(my $f, ">:raw", $p) or die "write $p: $!"; print $f $t; close $f; }

    # 1. the modules
    my ($mods, $from) = (undef, "snapshot");
    if ($ENV{SNAP} && -f $ENV{SNAP}) {
      open(my $f, "<:raw", $ENV{SNAP}) or die $!; local $/; my $b = <$f>; close $f;
      my $s = encode("UTF-16LE", "var __webpack_modules__={");
      my $em = "//# sourceMappingURL=xpui-modules.js.map";
      my $e = encode("UTF-16LE", $em);
      my $i = index($b, $s);
      if ($i >= 0) { my $j = index($b, $e, $i); $mods = encode("utf8", decode("UTF-16LE", substr($b, $i, $j + length($e) - $i))) if $j > $i; }
    }
    if (!defined $mods) {
      for my $c ("xpui-modules.js", "xpui.js") { if (-f "$dir/$c") { $mods = slurp("$dir/$c"); $from = $c; last; } }
    }
    my $hooked = 0;
    if (defined $mods) {
      for my $rx (qr/\{version:[\w\$]+,container:[\w\$]+,operatingSystem:/, qr/\{version:[\w\$.]+,container:[\w\$.]+,/) {
        my @m = ($mods =~ /$rx/g);
        if (@m == 1) { $mods =~ s/($rx)/globalThis.__lull_platform=$1/; $hooked = 1; last; }
      }
    }
    if (!$hooked) { print STDERR "NOHOOK\n"; exit 3; }
    print "FROM $from\n";

    # 2. GraphQL: remember every query hash; keep the definitions Spotify creates
    my %h; my @order;
    my $hash = qr/"(\w+)","(query|mutation)","([0-9a-f]{64})"/;
    my $collect = sub { my ($t) = @_; while ($t =~ /$hash/g) { next if exists $h{$1}; $h{$1} = "[\"$2\",\"$3\"]"; push @order, $1; } };
    my $capture = sub { my ($t) = @_; $t =~ s/(?<![\w\$.])(new [\w\$]+\.[\w\$]+\("(\w+)","(?:query|mutation)","[0-9a-f]{64}")/(globalThis.__lull_gql||(globalThis.__lull_gql={}))["$2"]=$1/g; return $t; };
    $collect->($mods);
    $mods = $capture->($mods);
    my @js;
    find({ no_chdir => 1, wanted => sub { push @js, $File::Find::name if -f $_ && /\.js\z/ } }, $dir);
    for my $p (sort @js) {
      my $rel = substr($p, length($dir) + 1);
      next if $rel eq $from || ($from eq "snapshot" && $rel eq "xpui-modules.js");
      my $t = slurp($p);
      $collect->($t);
      spit($p, $capture->($t)) if $rel !~ m{/};
    }

    # 3. index.html: Lull loads before Spotify (to keep its keyboard shortcuts quiet while Lull shows)
    my $html = slurp("$dir/index.html");
    if ($html !~ m{<script[^>]*src="/xpui[^"]*\.js"[^>]*></script>}) { print STDERR "NOTAGS\n"; exit 4; }
    my $before = q{<link rel="stylesheet" href="/lull/lull.css"><script src="/lull/gql.js"></script><script src="/lull/local.js"></script><script defer="defer" src="/lull/loader.js"></script><script defer="defer" src="/lull/lull.js"></script>};
    $before .= q{<script defer="defer" src="/xpui-modules.js"></script>} if $from eq "snapshot";
    $html =~ s{(<script[^>]*src="/xpui[^"]*\.js"[^>]*></script>)}{$before$1};
    spit("$dir/index.html", $html);
    spit("$dir/" . ($from eq "snapshot" ? "xpui-modules.js" : $from), $mods);
    spit("$dir/lull/gql.js", "window.__lull_gql_hashes={" . join(",", map { "\"$_\":$h{$_}" } @order) . "};");

    # 4. GIFs / pictures / clips for the custom widget, and the Lull app widget setup
    my (@files, %names); my $total = 0;
    for my $d ("$ENV{LULL_APP_DIR}/widget-media", $ENV{GIF_DIR}) {
      next unless -d $d;
      opendir(my $dh, $d) or next;
      for my $n (sort grep { -f "$d/$_" && /\.(gif|png|jpe?g|webp|mp4|webm)\z/i } readdir $dh) {
        my $sz = -s "$d/$n";
        next if $sz > 60 * 1024 * 1024 || $names{lc $n};
        if ($total + $sz > 400 * 1024 * 1024) { print STDERR "skipping $n: the GIF folders are over 400 MB\n"; next; }
        $names{lc $n} = 1; $total += $sz; push @files, ["$d/$n", $n, decode("UTF-8", $n)];
      }
      closedir $dh;
    }
    make_path("$dir/lull/gifs") if @files;
    copy($_->[0], "$dir/lull/gifs/$_->[1]") or die "copy $_->[1]: $!" for @files;
    my $app;
    my $sp = "$ENV{LULL_APP_DIR}/settings.json";
    if (-f $sp) {
      my $cw = eval { decode_json(do { open(my $f, "<:raw", $sp) or die; local $/; <$f> })->{customWidget} };
      if (ref $cw eq "HASH") {
        my %have = map { (lc($_->[2]) => 1) } @files;
        my @media = grep { $_ ne "" && $have{lc $_} } map { my $x = "$_"; $x =~ s{.*[/\\]}{}; $x } @{ $cw->{media} || [] };
        $app = { enabled => $cw->{enabled} ? JSON::PP::true : JSON::PP::false, title => "" . ($cw->{title} // ""), caption => "" . ($cw->{caption} // ""),
                 shuffle => $cw->{shuffle} ? JSON::PP::true : JSON::PP::false, pinned => (defined $cw->{pinned} && !$cw->{pinned}) ? JSON::PP::false : JSON::PP::true, media => \@media };
      }
    }
    my $inst;
    if (-f $ENV{INSTALLED}) {
      my $i = eval { decode_json(do { open(my $f, "<:raw", $ENV{INSTALLED}) or die; local $/; <$f> }) };
      $inst = { repo => "$i->{repo}", branch => "" . ($i->{branch} // "main"), sha => "$i->{sha}" } if ref $i eq "HASH" && $i->{repo} && $i->{sha};
    }
    my $local = { gifs => [map { $_->[2] } @files], gifFolder => decode("UTF-8", $ENV{GIF_DIR}), appWidget => $app, install => $inst,
                  spotifyZoom => ($ENV{ZOOM} ne "" ? 0 + $ENV{ZOOM} : undef), platform => "mac", applyLevel => 0 + $ENV{APPLY_LEVEL} };
    spit("$dir/lull/local.js", encode("UTF-8", "window.__lull_local=" . JSON::PP->new->canonical->encode($local) . ";"));

    # 5. Lull itself
    find({ no_chdir => 1, wanted => sub {
      return unless -f $_;
      my $rel = substr($File::Find::name, length($ENV{DIST}) + 1);
      my $to = "$dir/lull/$rel"; my ($d) = $to =~ m{^(.*)/}; make_path($d);
      copy($File::Find::name, $to) or die "copy $rel: $!";
    } }, $ENV{DIST});
    print "QUERIES " . scalar(@order) . "\nGIFS " . scalar(@files) . "\n";
  '
}

cmd_apply() {
  need perl; need zip; need unzip
  [ -n "$APP" ] && [ -d "$APP" ] || die "Couldn't find Spotify. Install it from spotify.com/download (into Applications), log in once, then run \"lull apply\" again."
  if [ ! -f "$SPA" ]; then
    if [ -d "$APP/Contents/Resources/Apps/xpui" ]; then die 'Spotify has an unpacked interface folder (from Spicetify). Run "spicetify restore" first, then "lull apply".'; fi
    die "Couldn't find Spotify's interface at $SPA. Reinstall Spotify from spotify.com/download, then run \"lull apply\" again."
  fi
  [ -f "$DIST/lull.js" ] || die "Lull's interface (dist/lull.js) is missing next to lull.sh."
  if [ ! -w "$SPA" ] || [ ! -w "$(dirname "$SPA")" ]; then
    die "Spotify's files can't be changed by your user. If Spotify was installed by another account, reinstall it from spotify.com/download as you, then run \"lull apply\" again."
  fi
  stop_spotify
  local version; version="$(spotify_version)"
  clean_spa "$version"

  WORK="$(mktemp -d "${TMPDIR:-/tmp}/lull.XXXXXX")"
  trap 'rm -rf "$WORK"' EXIT
  local work="$WORK"
  mkdir -p "$work/spa"
  unzip -q "$BACKUP_SPA" -x / -d "$work/spa"   # (Spotify's zip has a "/" entry of its own)
  save_zoom
  local out rc=0
  out="$(build_dir "$work/spa" "$version")" || rc=$?
  case "$rc" in
    0) ;;
    3) die "This Spotify version ($version) isn't supported yet: Lull couldn't find its player. Nothing was changed." ;;
    4) die "Spotify $version has a layout Lull doesn't recognise (no xpui script tags). Nothing was changed." ;;
    *) die "Building Lull into Spotify failed (see above). Nothing was changed." ;;
  esac
  local from queries gifs
  from="$(echo "$out" | sed -n 's/^FROM //p')"
  queries="$(echo "$out" | sed -n 's/^QUERIES //p')"
  gifs="$(echo "$out" | sed -n 's/^GIFS //p')"
  say "hooked into Spotify $version ($from)"

  local new="$work/xpui.spa"
  ( cd "$work/spa" && zip -q -r -D -X -n .gif:.png:.jpg:.jpeg:.webp:.mp4:.webm "$new" . )
  if ! cp -f "$new" "$SPA" 2>/dev/null; then
    die "macOS didn't let Terminal change Spotify. Open System Settings > Privacy & Security > App Management, turn on Terminal, then run \"lull apply\" again."
  fi
  good "Lull is in Spotify $version ($queries Spotify queries found, $gifs GIFs for your widget)"
  say "  more GIFs: put them in \"$GIF_DIR\" and run \"lull apply\" again"
  good 'starting Spotify...'
  start_spotify
}

cmd_restore() {
  [ -f "$BACKUP_SPA" ] || die 'No backup found - nothing to restore.'
  if [ -f "$SPA" ] && ! lull_patched "$SPA"; then say "Spotify doesn't have Lull right now; nothing to restore."; return 0; fi
  stop_spotify
  cp -f "$BACKUP_SPA" "$SPA" || die "macOS didn't let Terminal change Spotify. Open System Settings > Privacy & Security > App Management, turn on Terminal, then try again."
  restore_zoom
  good "Spotify's normal interface is back"
}

cmd_status() {
  if [ -n "$APP" ] && [ -d "$APP" ]; then say "Spotify:  $(spotify_version) ($APP)"; else say 'Spotify:  not found'; fi
  if [ -f "$SPA" ]; then
    if lull_patched "$SPA"; then say 'Showing:  Lull'; elif zest_patched "$SPA"; then say 'Showing:  Zest'; else say 'Showing:  normal Spotify'; fi
  fi
  if [ -f "$BACKUP_VER" ]; then say "Backup:   Spotify $(tr -d '\r\n' < "$BACKUP_VER") at $BACKUP_SPA"; else say 'Backup:   none'; fi
  if [ -f "$ROOT/installed.json" ]; then
    local repo sha
    repo="$(perl -MJSON::PP -e 'local $/; my $j = decode_json(<STDIN>); print $j->{repo} // ""' < "$ROOT/installed.json" 2>/dev/null || true)"
    sha="$(perl -MJSON::PP -e 'local $/; my $j = decode_json(<STDIN>); print substr($j->{sha} // "", 0, 7)' < "$ROOT/installed.json" 2>/dev/null || true)"
    [ -n "$repo" ] && say "Version:  $repo @ $sha"
  fi
  return 0
}

repo() {
  if [ -f "$ROOT/installed.json" ]; then
    local r; r="$(perl -MJSON::PP -e 'local $/; print decode_json(<STDIN>)->{repo} // ""' < "$ROOT/installed.json" 2>/dev/null || true)"
    if [ -n "$r" ]; then echo "$r"; return; fi
  fi
  echo 'vowphobic/lull-spotify'
}

cmd_update() {
  local r; r="$(repo)"
  say "updating from github.com/$r ..."
  curl -fsSL "https://raw.githubusercontent.com/$r/main/install.sh" | LULL_REPO="$r" bash
}

cmd_uninstall() {
  if [ -f "$BACKUP_SPA" ] && [ -f "$SPA" ] && lull_patched "$SPA"; then cmd_restore
  else say "Spotify doesn't have Lull right now, so it was left as it is"; fi
  local f
  for f in "$HOME/.zshrc" "$HOME/.bash_profile" "$HOME/.profile"; do
    if [ -f "$f" ] && grep '# lull-spotify' "$f" >/dev/null; then perl -ni -e 'print unless /# lull-spotify/' "$f"; fi
  done
  rm -rf "$STATE"
  good 'Lull on Spotify is uninstalled. Spotify is back to normal.'
}

case "${1:-status}" in
  apply)     cmd_apply ;;
  restore)   cmd_restore ;;
  status)    cmd_status ;;
  update)    cmd_update ;;
  uninstall) cmd_uninstall ;;
  gifs)      mkdir -p "$GIF_DIR"; open "$GIF_DIR" 2>/dev/null || true; good "Put GIFs, pictures or short clips in \"$GIF_DIR\", then run \"lull apply\"." ;;
  debug)     stop_spotify; start_spotify --remote-debugging-port=9222; say 'Spotify started with DevTools at http://localhost:9222' ;;
  *)         die "Unknown command \"$1\". Commands: apply, restore, status, update, gifs, debug, uninstall" ;;
esac
