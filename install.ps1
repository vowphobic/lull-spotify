# Lull on Spotify installer.  Run this in PowerShell:
#   iwr -useb https://raw.githubusercontent.com/vowphobic/lull-spotify/main/install.ps1 | iex
#
# It downloads Lull on Spotify from GitHub into %LOCALAPPDATA%\Lull-Spotify\app, adds a "lull"
# command (lull apply / restore / status / update / uninstall) and puts Lull into Spotify.
# Options (set before running): $env:LULL_REPO = "owner/repo", $env:LULL_BRANCH = "main",
# $env:LULL_ZIP = "C:\path\to\lull-spotify.zip" (install from a local zip instead of GitHub).

& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'   # makes downloads much faster in Windows PowerShell
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  $repo   = if ($env:LULL_REPO)   { $env:LULL_REPO }   else { 'vowphobic/lull-spotify' }
  $branch = if ($env:LULL_BRANCH) { $env:LULL_BRANCH } else { 'main' }
  $home_  = Join-Path $env:LOCALAPPDATA 'Lull-Spotify'
  $app    = Join-Path $home_ 'app'
  $bin    = Join-Path $home_ 'bin'

  function Say($m, $c = 'Gray') { Write-Host "[lull] $m" -ForegroundColor $c }
  Write-Host ''
  Write-Host '  L U L L   on Spotify  -  Lull''s look, lyrics and widgets, playing your Spotify' -ForegroundColor Magenta
  Write-Host ''

  # 1. Spotify has to be the normal desktop app
  $spotify = Join-Path $env:APPDATA 'Spotify\Spotify.exe'
  if (-not (Test-Path $spotify)) {
    if (Get-AppxPackage *Spotify* -ErrorAction SilentlyContinue) {
      Say 'You have the Microsoft Store version of Spotify, which can''t be changed.' 'Red'
      Say 'Uninstall it, install Spotify from https://www.spotify.com/download, log in once, then run this again.' 'Red'
    } else {
      Say 'Spotify is not installed. Get it from https://www.spotify.com/download, log in once, then run this again.' 'Red'
    }
    return
  }

  # 2. download + unpack
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ('lull-' + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force $tmp | Out-Null
  try {
    $zip = Join-Path $tmp 'lull.zip'
    $commit = $null
    if ($env:LULL_ZIP) { Say "using local package $env:LULL_ZIP"; Copy-Item $env:LULL_ZIP $zip }
    else {
      # the newest commit, downloaded by its id (the plain branch zip can be a cached older copy)
      try { $commit = Invoke-RestMethod -UseBasicParsing "https://api.github.com/repos/$repo/commits/$branch" -Headers @{ 'User-Agent' = 'lull-spotify-installer' } } catch { $commit = $null }
      $url = if ($commit -and $commit.sha) { "https://codeload.github.com/$repo/zip/$($commit.sha)" } else { "https://github.com/$repo/archive/refs/heads/$branch.zip" }
      Say ("downloading from github.com/$repo" + $(if ($commit) { " (version $($commit.sha.Substring(0, 7)))" } else { '' }) + ' ...')
      Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $zip
    }
    Expand-Archive -Path $zip -DestinationPath (Join-Path $tmp 'x') -Force
    $src = Get-ChildItem (Join-Path $tmp 'x') -Recurse -Filter 'lull.ps1' | Select-Object -First 1
    if (-not $src) { throw 'The download does not contain lull.ps1.' }
    if (-not (Test-Path (Join-Path $src.DirectoryName 'dist\lull.js'))) { throw 'The download does not contain Lull''s interface (dist\lull.js).' }

    # 3. install to %LOCALAPPDATA%\Lull-Spotify\app (the Spotify backup next to it is kept)
    if (Test-Path $app) { Remove-Item $app -Recurse -Force }
    New-Item -ItemType Directory -Force $app | Out-Null
    foreach ($item in 'lull.ps1', 'dist', 'README.md', 'LICENSE') {
      $p = Join-Path $src.DirectoryName $item
      if (Test-Path $p) { Copy-Item $p $app -Recurse -Force }
    }
    Get-ChildItem $app -Recurse -File | Unblock-File -ErrorAction SilentlyContinue
    if ($commit -and $commit.sha) {
      [ordered]@{ repo = $repo; branch = $branch; sha = $commit.sha; installedAt = (Get-Date).ToString('o') } |
        ConvertTo-Json | Set-Content (Join-Path $app 'installed.json') -Encoding UTF8
    }
    Say "installed to $app"
  } finally { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }

  # 4. the "lull" command
  New-Item -ItemType Directory -Force $bin | Out-Null
  Set-Content (Join-Path $bin 'lull.cmd') "@echo off`r`npowershell -NoProfile -ExecutionPolicy Bypass -File `"%LOCALAPPDATA%\Lull-Spotify\app\lull.ps1`" %*" -Encoding ASCII
  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  if (($userPath -split ';') -notcontains $bin) {
    [Environment]::SetEnvironmentVariable('Path', ($(if ($userPath) { $userPath.TrimEnd(';') + ';' } else { '' }) + $bin), 'User')
    Say 'added the "lull" command (open a new terminal to use it)'
  }
  $env:Path = "$env:Path;$bin"

  # 5. apply
  Say 'putting Lull into Spotify...'
  & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $app 'lull.ps1') apply
  if ($LASTEXITCODE -ne 0) { Say 'Something went wrong (see above). Spotify wasn''t changed.' 'Red'; return }

  Write-Host ''
  Say 'Done! Spotify now opens in Lull. Ctrl+Shift+L switches to Spotify''s normal look and back.' 'Green'
  Say 'Commands:  lull apply | lull restore | lull status | lull update | lull uninstall' 'Green'
  Say 'After a Spotify update, just run:  lull apply' 'Green'
}
