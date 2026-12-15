<#
  Lull on Spotify - Lull's interface inside the Spotify desktop app (Windows).

    lull apply      put Lull into Spotify (Spotify restarts showing Lull)
    lull restore    put Spotify's normal interface back
    lull status     show what's installed
    lull gifs       open your GIF folder (Pictures\Lull GIFs); run "lull apply" after adding files
    lull debug      start Spotify with DevTools on http://localhost:9222
    lull update     download the newest version from GitHub and apply it
    lull uninstall  put Spotify back to normal and remove Lull on Spotify

  How it works:
    Spotify's interface is a web app zipped into Apps\xpui.spa (most of its code lives, as
    UTF-16 text, inside v8_context_snapshot.bin). This script pulls that code out, adds one
    hook so Lull can reach Spotify's internal "platform" object (its player, library,
    playlists, search), and writes it with Lull's interface (dist\) into a new xpui.spa.
    Nothing else of Spotify changes: your login, songs, playlists and history are Spotify's.
    The original xpui.spa is backed up to %LOCALAPPDATA%\Lull-Spotify\backup.
#>
param(
  [Parameter(Position = 0)]
  [ValidateSet('apply', 'restore', 'status', 'debug', 'update', 'uninstall', 'gifs')]
  [string]$Command = 'status'
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem

$Root      = $PSScriptRoot
$Dist      = Join-Path $Root 'dist'
$Spotify   = Join-Path $env:APPDATA 'Spotify'
$Exe       = Join-Path $Spotify 'Spotify.exe'
$Apps      = Join-Path $Spotify 'Apps'
$Spa       = Join-Path $Apps 'xpui.spa'
$Snapshot  = Join-Path $Spotify 'v8_context_snapshot.bin'
$StateDir  = Join-Path $env:LOCALAPPDATA 'Lull-Spotify'
$BackupDir = Join-Path $StateDir 'backup'
$BackupSpa = Join-Path $BackupDir 'xpui.spa'
$BackupVer = Join-Path $BackupDir 'version.txt'
$ZestNote  = Join-Path $StateDir 'zest-was-applied.txt'
$ZestBackupSpa = Join-Path $env:LOCALAPPDATA 'Zest\backup\xpui.spa'
$ZestBackupVer = Join-Path $env:LOCALAPPDATA 'Zest\backup\version.txt'
$Utf8      = New-Object System.Text.UTF8Encoding($false)
# What this script sets up for Lull (the hook, local.js, gql.js). The Update button inside Spotify can
# only swap Lull's interface, so a version that needs a higher level asks for "lull update" instead.
# Keep in step with APPLY_LEVEL in lull.sh and applyLevel in package.json.
$ApplyLevel = 1
# Spotify can't open file pickers, so GIFs for Lull's widget come from these folders (added at apply)
$GifDir    = Join-Path ([Environment]::GetFolderPath('MyPictures')) 'Lull GIFs'
$LullAppDir = Join-Path $env:APPDATA 'Lull'                 # the Lull app: its widget GIFs come along
$MediaRx   = '\.(gif|png|jpe?g|webp|mp4|webm)$'
# Lull sets Spotify's zoom to its own size while it shows; your Spotify zoom is kept here for "lull restore"
$ZoomFile  = Join-Path $StateDir 'spotify-zoom.txt'
$ZoomRx    = '(?m)^app\.browser\.zoom-level=(-?\d+)\r?$'

function Say($msg, $color = 'Gray') { Write-Host "[lull] $msg" -ForegroundColor $color }

function Get-SpotifyPrefs { Get-ChildItem (Join-Path $Spotify 'Users') -Directory -ErrorAction SilentlyContinue | ForEach-Object { Join-Path $_.FullName 'prefs' } | Where-Object { Test-Path $_ } }
function Get-SavedZoom { if (Test-Path $ZoomFile) { $t = ([IO.File]::ReadAllText($ZoomFile)).Trim(); if ($t -match '^-?\d+$') { return [int]$t } }; return $null }
function Save-SpotifyZoom {
  if (Test-Path $ZoomFile) { return }   # only your own zoom, from before Lull ever changed it
  $z = 0
  foreach ($p in Get-SpotifyPrefs) { $m = [regex]::Match([IO.File]::ReadAllText($p), $ZoomRx); if ($m.Success) { $z = [int]$m.Groups[1].Value; break } }
  New-Item -ItemType Directory -Force $StateDir | Out-Null
  [IO.File]::WriteAllText($ZoomFile, [string]$z)
}
function Restore-SpotifyZoom {     # Spotify must be closed
  $z = Get-SavedZoom
  if ($null -eq $z) { return }
  foreach ($p in Get-SpotifyPrefs) {
    $t = [IO.File]::ReadAllText($p)
    $nl = if ($t -match "`r`n") { "`r`n" } else { "`n" }
    $t = [regex]::Replace($t, '(?m)^app\.browser\.zoom-level=-?\d+\r?\n?', '')
    if ($z -ne 0) { if ($t.Length -and -not $t.EndsWith("`n")) { $t += $nl }; $t += "app.browser.zoom-level=$z$nl" }
    [IO.File]::WriteAllText($p, $t, $Utf8)
  }
  Remove-Item $ZoomFile -Force -ErrorAction SilentlyContinue
}

function Get-SpotifyVersion { (Get-Item $Exe).VersionInfo.ProductVersion }

function Test-ZipHas([string]$path, [string]$entry) {
  $zip = [IO.Compression.ZipFile]::OpenRead($path)
  try { return [bool]($zip.Entries | Where-Object { $_.FullName.TrimStart('/') -eq $entry }) }
  finally { $zip.Dispose() }
}
function Test-LullPatched([string]$path) { Test-ZipHas $path 'lull/lull.js' }
function Test-ZestPatched([string]$path) { Test-ZipHas $path 'zest/loader.js' }

function Stop-Spotify {
  $procs = Get-Process Spotify -ErrorAction SilentlyContinue
  if ($procs) {
    Say 'closing Spotify...'
    $procs | Stop-Process -Force
    $procs | Wait-Process -Timeout 15 -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 500
  }
}

function Read-ZipText($zip, [string]$name) {
  $entry = $zip.Entries | Where-Object { $_.FullName.TrimStart('/') -eq $name } | Select-Object -First 1
  if (-not $entry) { throw "$name not found in xpui.spa" }
  $reader = New-Object IO.StreamReader($entry.Open(), $Utf8)
  try { return $reader.ReadToEnd() } finally { $reader.Dispose() }
}

function Add-ZipText($zip, [string]$name, [string]$text) {
  $entry = $zip.CreateEntry($name, [IO.Compression.CompressionLevel]::Optimal)
  $writer = New-Object IO.StreamWriter($entry.Open(), $Utf8)
  try { $writer.Write($text) } finally { $writer.Dispose() }
}

# Spotify's main module bundle, out of the V8 startup snapshot (newer Spotify versions).
function Get-ModulesFromSnapshot {
  if (-not (Test-Path $Snapshot)) { return $null }
  $bytes = [IO.File]::ReadAllBytes($Snapshot)
  foreach ($offset in 0, 1) {
    $text = [Text.Encoding]::Unicode.GetString($bytes, $offset, $bytes.Length - $offset)
    $start = $text.IndexOf('var __webpack_modules__={', [StringComparison]::Ordinal)
    if ($start -lt 0) { continue }
    $endMarker = '//# sourceMappingURL=xpui-modules.js.map'
    $end = $text.IndexOf($endMarker, $start, [StringComparison]::Ordinal)
    if ($end -lt 0) { continue }
    return $text.Substring($start, $end + $endMarker.Length - $start)
  }
  return $null
}

Add-Type -Language CSharp -TypeDefinition @'
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;
public static class LullText {
  // new X.Y("name","query","<sha256>" ...  -> also kept in globalThis.__lull_gql.name
  static readonly Regex Gql = new Regex(@"(?<![\w$.])new ([\w$]+\.[\w$]+)\(""(\w+)"",""(query|mutation)"",""([0-9a-f]{64})""", RegexOptions.Compiled);
  public static string CaptureGraphQL(string s) {
    return Gql.Replace(s, m => "(globalThis.__lull_gql||(globalThis.__lull_gql={}))[\"" + m.Groups[2].Value + "\"]=" + m.Value);
  }
  // every GraphQL operation this Spotify version knows: "name","query","<sha256>"
  static readonly Regex Hash = new Regex(@"""(\w+)"",""(query|mutation)"",""([0-9a-f]{64})""", RegexOptions.Compiled);
  public static void CollectHashes(string s, Dictionary<string, string> into) {
    foreach (Match m in Hash.Matches(s)) {
      string name = m.Groups[1].Value;
      if (!into.ContainsKey(name)) into[name] = "[\"" + m.Groups[2].Value + "\",\"" + m.Groups[3].Value + "\"]";
    }
  }
  public static string HashesJs(Dictionary<string, string> h) {
    var sb = new StringBuilder("window.__lull_gql_hashes={");
    bool first = true;
    foreach (var kv in h) { if (!first) sb.Append(','); first = false; sb.Append('"').Append(kv.Key).Append("\":").Append(kv.Value); }
    return sb.Append("};").ToString();
  }
}
'@

# The untouched xpui.spa to build from. Returns its path (copied into our backup folder).
function Get-CleanSpa([string]$version) {
  New-Item -ItemType Directory -Force $BackupDir | Out-Null
  $lull = Test-LullPatched $Spa
  $zest = Test-ZestPatched $Spa
  if (-not $lull -and -not $zest) {
    Copy-Item $Spa $BackupSpa -Force
    Set-Content $BackupVer $version
    Say "backed up the clean Spotify interface (Spotify $version)"
    return $BackupSpa
  }
  if (-not $lull -and $zest) {
    # Zest is on: Lull takes its place (Zest's own clean backup is the starting point)
    $zv = if (Test-Path $ZestBackupVer) { (Get-Content $ZestBackupVer -Raw).Trim() } else { '' }
    if ((Test-Path $ZestBackupSpa) -and $zv -eq $version) {
      Copy-Item $ZestBackupSpa $BackupSpa -Force
      Set-Content $BackupVer $version
      Set-Content $ZestNote 'Zest was applied before Lull on Spotify.'
      Say 'Zest is applied right now: Lull on Spotify replaces it (run "zest apply" later to switch back)' 'Yellow'
      return $BackupSpa
    }
    throw 'Zest is applied and its backup doesn''t match this Spotify version. Run "zest restore" first, then "lull apply".'
  }
  # already Lull: rebuild from our backup
  if (-not (Test-Path $BackupSpa)) { throw 'Spotify already has Lull but no backup was found. Reinstall Spotify, then run "lull apply".' }
  $bv = if (Test-Path $BackupVer) { (Get-Content $BackupVer -Raw).Trim() } else { '' }
  if ($bv -and $bv -ne $version) { throw "The backup is from Spotify $bv but Spotify $version is installed. Reinstall Spotify, then run ""lull apply""." }
  return $BackupSpa
}

# GIFs / pictures / clips for Lull's custom widget, plus the Lull app's widget setup (if it's installed).
# Returns @{ files = @(FileInfo...); js = "window.__lull_local=..." }
function Get-LocalMedia {
  New-Item -ItemType Directory -Force $GifDir | Out-Null
  $files = @(); $names = @{}; $total = 0
  foreach ($dir in (Join-Path $LullAppDir 'widget-media'), $GifDir) {
    if (-not (Test-Path $dir)) { continue }
    foreach ($f in Get-ChildItem $dir -File | Where-Object { $_.Name -match $MediaRx } | Sort-Object Name) {
      if ($f.Length -gt 60MB -or $names.ContainsKey($f.Name.ToLower())) { continue }
      if ($total + $f.Length -gt 400MB) { Say "skipping $($f.Name): the GIF folders are over 400 MB" 'Yellow'; continue }
      $names[$f.Name.ToLower()] = $true; $total += $f.Length; $files += $f
    }
  }
  # the Lull app's custom widget (which GIFs, title, caption...), used the first time Lull on Spotify starts
  $app = $null
  $settingsPath = Join-Path $LullAppDir 'settings.json'
  if (Test-Path $settingsPath) {
    try {
      $cw = (Get-Content $settingsPath -Raw -Encoding UTF8 | ConvertFrom-Json).customWidget
      if ($cw) {
        $media = @(@($cw.media) | ForEach-Object { Split-Path ([string]$_) -Leaf } | Where-Object { $_ -and $names.ContainsKey($_.ToLower()) })
        $app = [ordered]@{ enabled = [bool]$cw.enabled; title = [string]$cw.title; caption = [string]$cw.caption; shuffle = [bool]$cw.shuffle; pinned = ($cw.pinned -ne $false); media = $media }
      }
    } catch { Say "couldn't read the Lull app's widget settings ($($_.Exception.Message))" 'Yellow' }
  }
  $inst = $null
  $instPath = Join-Path $Root 'installed.json'
  if (Test-Path $instPath) { try { $i = Get-Content $instPath -Raw | ConvertFrom-Json; if ($i.repo -and $i.sha) { $inst = [ordered]@{ repo = [string]$i.repo; branch = [string]$i.branch; sha = [string]$i.sha } } } catch { } }
  $local = [ordered]@{ gifs = @($files | ForEach-Object { $_.Name }); gifFolder = $GifDir; appWidget = $app; install = $inst; spotifyZoom = (Get-SavedZoom); applyLevel = $ApplyLevel }
  return @{ files = $files; js = 'window.__lull_local=' + (ConvertTo-Json $local -Depth 5 -Compress) + ';' }
}

function Invoke-Apply {
  if (-not (Test-Path $Spa)) {
    if (Get-AppxPackage *Spotify* -ErrorAction SilentlyContinue) {
      throw 'This is the Microsoft Store version of Spotify, which can''t be changed. Uninstall it, install Spotify from spotify.com/download, log in once, then run "lull apply" again.'
    }
    throw "Couldn't find Spotify at $Spotify. Install it from spotify.com/download, log in once, then run ""lull apply"" again."
  }
  if (-not (Test-Path (Join-Path $Dist 'lull.js'))) { throw "Lull's interface (dist\lull.js) is missing next to lull.ps1." }
  Stop-Spotify
  $version = Get-SpotifyVersion
  $clean = Get-CleanSpa $version

  # An Apps\xpui folder (from an old Spicetify install) would be used instead of xpui.spa
  $folder = Join-Path $Apps 'xpui'
  if (Test-Path $folder) {
    $dest = Join-Path $StateDir ('old-xpui-folder-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
    Move-Item $folder $dest
    Say "moved a leftover Apps\xpui folder to $dest"
  }

  # Spotify's main code, with the hook that hands Lull the platform object
  $modules = Get-ModulesFromSnapshot
  $modulesFrom = 'snapshot'
  if (-not $modules) {
    $probe = [IO.Compression.ZipFile]::OpenRead($clean)
    try {
      foreach ($cand in 'xpui-modules.js', 'xpui.js') {
        if ($probe.Entries | Where-Object { $_.FullName.TrimStart('/') -eq $cand }) { $modules = Read-ZipText $probe $cand; $modulesFrom = $cand; break }
      }
    } finally { $probe.Dispose() }
  }
  $hooked = $false
  if ($modules) {
    foreach ($pattern in '\{version:[\w$]+,container:[\w$]+,operatingSystem:', '\{version:[\w$.]+,container:[\w$.]+,') {
      $rx = [regex]$pattern
      if ($rx.Matches($modules).Count -eq 1) {
        $modules = $rx.Replace($modules, { param($m) 'globalThis.__lull_platform=' + $m.Value }, 1)
        $hooked = $true
        break
      }
    }
  }
  if (-not $hooked) { throw "This Spotify version ($version) isn't supported yet: Lull couldn't find its player. Nothing was changed." }
  Say "hooked into Spotify $version ($modulesFrom)"

  $hashes = New-Object 'System.Collections.Generic.Dictionary[string,string]'
  [LullText]::CollectHashes($modules, $hashes)
  $modules = [LullText]::CaptureGraphQL($modules)

  # Build the new xpui.spa from the clean one
  $tmp = Join-Path $StateDir 'xpui.spa.new'
  if (Test-Path $tmp) { Remove-Item $tmp -Force }
  $src = [IO.Compression.ZipFile]::OpenRead($clean)
  $dst = [IO.Compression.ZipFile]::Open($tmp, [IO.Compression.ZipArchiveMode]::Create)
  try {
    foreach ($e in $src.Entries) {
      $name = $e.FullName.TrimStart('/')
      if (-not $name -or $name.EndsWith('/') -or $name -eq 'index.html') { continue }
      if ($name -eq $modulesFrom) { continue }
      if ($modulesFrom -eq 'snapshot' -and $name -eq 'xpui-modules.js') { continue }
      if ($name -match '\.js$') {
        $text = Read-ZipText $src $name
        [LullText]::CollectHashes($text, $hashes)
        if ($name -notmatch '/') { $text = [LullText]::CaptureGraphQL($text) }
        Add-ZipText $dst $name $text
        continue
      }
      $ne = $dst.CreateEntry($name, [IO.Compression.CompressionLevel]::Optimal)
      $in = $e.Open(); $out = $ne.Open()
      try { $in.CopyTo($out) } finally { $in.Dispose(); $out.Dispose() }
    }

    # Lull loads before Spotify's own scripts (it needs to be first to keep Spotify's
    # keyboard shortcuts quiet while Lull is on screen)
    $html = Read-ZipText $src 'index.html'
    $tags = [regex]::Matches($html, '<script[^>]*src="/xpui[^"]*\.js"[^>]*></script>')
    if ($tags.Count -eq 0) { throw "Spotify $version has a layout Lull doesn't recognise (no xpui script tags). Nothing was changed." }
    $before = '<link rel="stylesheet" href="/lull/lull.css"><script src="/lull/gql.js"></script><script src="/lull/local.js"></script><script defer="defer" src="/lull/loader.js"></script><script defer="defer" src="/lull/lull.js"></script>'
    if ($modulesFrom -eq 'snapshot') { $before += '<script defer="defer" src="/xpui-modules.js"></script>' }
    $html = $html.Insert($tags[0].Index, $before)
    Add-ZipText $dst 'index.html' $html
    Add-ZipText $dst $(if ($modulesFrom -eq 'snapshot') { 'xpui-modules.js' } else { $modulesFrom }) $modules
    Add-ZipText $dst 'lull/gql.js' ([LullText]::HashesJs($hashes))
    Save-SpotifyZoom
    $local = Get-LocalMedia
    Add-ZipText $dst 'lull/local.js' $local.js
    foreach ($f in $local.files) {
      [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($dst, $f.FullName, "lull/gifs/$($f.Name)", [IO.Compression.CompressionLevel]::NoCompression) | Out-Null
    }
    $gifCount = $local.files.Count
    foreach ($f in Get-ChildItem $Dist -Recurse -File) {
      $rel = $f.FullName.Substring($Dist.Length + 1).Replace('\', '/')
      [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($dst, $f.FullName, "lull/$rel", [IO.Compression.CompressionLevel]::Optimal) | Out-Null
    }
  } finally { $src.Dispose(); $dst.Dispose() }

  Move-Item $tmp $Spa -Force
  Say "Lull is in Spotify $version ($($hashes.Count) Spotify queries found, $gifCount GIFs for your widget)" 'Green'
  Say "  more GIFs: put them in $GifDir and run ""lull apply"" again" 'Gray'
  $pending = Join-Path $env:LOCALAPPDATA 'Spotify\Update'
  if ((Test-Path $pending) -and (Get-ChildItem $pending -Recurse -File -ErrorAction SilentlyContinue)) {
    Say 'NOTE: Spotify has an update waiting. When it installs, Spotify goes back to its normal look;' 'Yellow'
    Say '      run "lull apply" again then.' 'Yellow'
  }
  Say 'starting Spotify...' 'Green'
  Start-Process $Exe
}

function Invoke-Restore {
  if (-not (Test-Path $BackupSpa)) { throw 'No backup found - nothing to restore.' }
  if ((Test-Path $Spa) -and -not (Test-LullPatched $Spa)) { Say 'Spotify doesn''t have Lull right now; nothing to restore.'; return }
  Stop-Spotify
  Copy-Item $BackupSpa $Spa -Force
  Restore-SpotifyZoom
  Say 'Spotify''s normal interface is back' 'Green'
  if (Test-Path $ZestNote) { Say 'You had Zest before: run "zest apply" to bring it back.' 'Yellow' }
}

function Show-Status {
  Say "Spotify:  $(if (Test-Path $Exe) { Get-SpotifyVersion } else { 'not found' })"
  if (Test-Path $Spa) {
    $state = if (Test-LullPatched $Spa) { 'Lull' } elseif (Test-ZestPatched $Spa) { 'Zest' } else { 'normal Spotify' }
    Say "Showing:  $state"
  }
  if (Test-Path $BackupVer) { Say "Backup:   Spotify $((Get-Content $BackupVer -Raw).Trim()) at $BackupSpa" } else { Say 'Backup:   none' }
  $inst = Join-Path $Root 'installed.json'
  if (Test-Path $inst) { try { $i = Get-Content $inst -Raw | ConvertFrom-Json; Say "Version:  $($i.repo) @ $($i.sha.Substring(0, 7))" } catch { } }
}

function Get-Repo {
  $inst = Join-Path $Root 'installed.json'
  if (Test-Path $inst) { try { $i = Get-Content $inst -Raw | ConvertFrom-Json; if ($i.repo) { return [string]$i.repo } } catch { } }
  return 'vowphobic/lull-spotify'
}

function Invoke-Update {
  $repo = Get-Repo
  Say "updating from github.com/$repo ..."
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $env:LULL_REPO = $repo
  $script = (Invoke-WebRequest -UseBasicParsing "https://raw.githubusercontent.com/$repo/main/install.ps1").Content
  Invoke-Expression $script
}

function Invoke-Uninstall {
  if ((Test-Path $BackupSpa) -and (Test-Path $Spa) -and (Test-LullPatched $Spa)) { Invoke-Restore }
  else { Say 'Spotify doesn''t have Lull right now, so it was left as it is' }
  $bin = Join-Path $StateDir 'bin'
  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  if ($userPath) {
    $keep = ($userPath -split ';') | Where-Object { $_ -and $_ -ne $bin }
    [Environment]::SetEnvironmentVariable('Path', ($keep -join ';'), 'User')
  }
  $zestBefore = Test-Path $ZestNote
  if (Test-Path $StateDir) { Remove-Item $StateDir -Recurse -Force -ErrorAction SilentlyContinue }
  Say 'Lull on Spotify is uninstalled. Spotify is back to normal.' 'Green'
  if ($zestBefore) { Say 'You had Zest before: run "zest apply" to bring it back.' 'Yellow' }
}

switch ($Command) {
  'apply'     { Invoke-Apply }
  'restore'   { Invoke-Restore }
  'status'    { Show-Status }
  'update'    { Invoke-Update }
  'uninstall' { Invoke-Uninstall }
  'gifs'      { New-Item -ItemType Directory -Force $GifDir | Out-Null; Start-Process explorer.exe $GifDir; Say "Put GIFs, pictures or short clips in $GifDir, then run ""lull apply""." 'Green' }
  'debug'     { Stop-Spotify; Start-Process $Exe '--remote-debugging-port=9222'; Say 'Spotify started with DevTools at http://localhost:9222' }
}
