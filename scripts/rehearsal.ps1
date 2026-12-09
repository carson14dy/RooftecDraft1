# The rehearsal on a desktop (plan A53b; docs/runbooks/local-rehearsal.md): a thin mirror of scripts/rehearsal.sh for
# Windows PowerShell 5.1 and 7. Same commands, steps and messages. It never changes the firewall.
#
#   scripts\rehearsal.ps1 up [-Tag NAME] [-Ip ADDRESS] [-NoBuild]
#   scripts\rehearsal.ps1 rollback [-Ip ADDRESS]
#   scripts\rehearsal.ps1 check | seed | backup | ca | down | help
#
# It mirrors deploy/remote-deploy.sh's state-file and tag rules (current=, good=, previous=) instead of calling it:
# that script needs root, apt and systemd on the server.
param(
  [Parameter(Position = 0)][string]$Command = 'help',
  [string]$Tag = '',
  [string]$Ip = '',
  [switch]$NoBuild
)
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

$EnvFile = 'deploy/.env.rehearsal'
$Work = 'deploy/.rehearsal'
$StateFile = "$Work/state"
$LimitMb = 2048

function Dc {
  & docker compose --env-file $EnvFile -f deploy/docker-compose.yml -f deploy/docker-compose.rehearsal.yml -p rooftec-rehearsal @args
  if ($LASTEXITCODE -ne 0) { throw "docker compose $($args -join ' ') failed" }
}
# A native command whose failure is expected: run it with errors not stopping the script, then check $LASTEXITCODE.
# (Under $ErrorActionPreference = 'Stop', Windows PowerShell 5.1 turns a native command's stderr into a terminating error.)
function Invoke-Native([scriptblock]$Block) {
  $ErrorActionPreference = 'Continue'
  & $Block 2>$null
}
function Say($m) { Write-Host "== $m" }
function Die($m) { Write-Host "rehearsal: $m" -ForegroundColor Red; exit 1 }

function Show-Usage {
  @'
usage: scripts/rehearsal.ps1 <command>
  up [-Tag NAME] [-Ip ADDRESS] [-NoBuild]  build (timed), start, wait for /healthz, record the tag
  check      /healthz, postgis_full_version(), the app's peak memory against the 2 GB limit
  seed       make the synthetic company and print the one-time set-password address
  backup     the real backup and restore drill, into a local folder (runs in WSL; skipped without a distribution)
  rollback [-Ip ADDRESS]  start the previous image tag from the state file (no build)
  ca         copy Caddy's local root certificate out, for the phone
  down       stop, delete the volumes, the rehearsal images, the secrets and the state
Settings come from deploy/.env.rehearsal, made on the first "up" (git-ignored).
'@
}

# ---- the state file
function Get-State($key) {
  if (-not (Test-Path $StateFile)) { return '' }
  $line = Get-Content $StateFile | Where-Object { $_ -like "$key=*" } | Select-Object -Last 1
  if ($line) { return $line.Substring($key.Length + 1) }
  return ''
}
function Set-State($cur, $good, $prev) {
  New-Item -ItemType Directory -Force $Work | Out-Null
  [IO.File]::WriteAllText((Join-Path (Get-Location) $StateFile), "current=$cur`ngood=$good`nprevious=$prev`n")
}
function Test-Tag($t) { return ($t -match '^[0-9a-zA-Z._-]+$') }

# ---- the env file (written without a byte-order mark, with LF line ends)
function Get-EnvValue($key) {
  $line = Get-Content $EnvFile | Where-Object { $_ -like "$key=*" } | Select-Object -Last 1
  if ($line) { return $line.Substring($key.Length + 1) }
  return ''
}
function Set-EnvValue($key, $value) {
  $lines = @(Get-Content $EnvFile | Where-Object { $_ -notlike "$key=*" }) + "$key=$value"
  [IO.File]::WriteAllText((Join-Path (Get-Location) $EnvFile), (($lines -join "`n") + "`n"))
}
function New-Secret {
  $b = New-Object byte[] 32
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($b)
  return (($b | ForEach-Object { $_.ToString('x2') }) -join '')
}
function Require-Env { if (-not (Test-Path $EnvFile)) { Die "no $EnvFile yet: run `"scripts/rehearsal.ps1 up`" first" } }
function Get-Site { Require-Env; return (Get-EnvValue 'SITE_ADDRESS') }

function Get-LanIp {
  # The interface whose default route has the lowest RouteMetric + InterfaceMetric is the one Windows prefers.
  $routes = @(Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Sort-Object { $_.RouteMetric + $_.InterfaceMetric })
  $pick = $null
  foreach ($r in $routes) {
    $pick = Get-NetIPAddress -AddressFamily IPv4 -InterfaceIndex $r.InterfaceIndex -ErrorAction SilentlyContinue |
      Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1
    if ($pick) { break }
  }
  if (-not $pick) { Die "could not find this computer's LAN address (no default route with an IPv4 address): pass it with -Ip ADDRESS" }
  Say "chosen LAN address: $($pick.IPAddress) on adapter '$($pick.InterfaceAlias)' (wrong one, for example with a VPN on? pass -Ip ADDRESS)"
  return $pick.IPAddress
}

function Wait-Healthy($addr) {
  Say "waiting for https://$addr/healthz (up to 120 s)"
  # Caddy's certificate is signed by its own local CA, so the check skips verification (PowerShell 7 has -SkipCertificateCheck).
  for ($n = 0; $n -lt 24; $n++) {
    $out = Invoke-Native { & curl.exe -ksf --max-time 5 "https://$addr/healthz" }
    if ($LASTEXITCODE -eq 0) { Write-Host $out; return $true }
    Start-Sleep -Seconds 5
  }
  Write-Host "no answer from https://$addr/healthz" -ForegroundColor Red
  return $false
}

function Set-StateTag { if (-not $env:ROOFTEC_IMAGE_TAG) { $env:ROOFTEC_IMAGE_TAG = (Get-State 'current') } }

function Invoke-Up($upTag, $upIp, $skipBuild) {
  if (-not $upTag) { $upTag = (& git rev-parse --short HEAD) }
  if (-not (Test-Tag $upTag)) { Die "the tag '$upTag' is not usable as an image tag" }
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Die 'docker is not installed or not on the PATH' }
  Invoke-Native { & docker info } | Out-Null
  if ($LASTEXITCODE -ne 0) { Die 'the Docker daemon is not running: start Docker Desktop first' }
  New-Item -ItemType Directory -Force $Work | Out-Null
  if (-not (Test-Path $EnvFile)) {
    Say "first run: making $EnvFile with random secrets (git-ignored)"
    $text = "POSTGRES_PASSWORD=$(New-Secret)`nBETTER_AUTH_SECRET=$(New-Secret)`nROOFTEC_DB_LOGIN_SECRET=$(New-Secret)`nBETTER_AUTH_URL=https://pending`nSITE_ADDRESS=pending`n"
    [IO.File]::WriteAllText((Join-Path (Get-Location) $EnvFile), $text)
  }
  if (-not $upIp) { $upIp = Get-LanIp }
  Say "this computer's address: $upIp (written to SITE_ADDRESS and BETTER_AUTH_URL)"
  Set-EnvValue 'SITE_ADDRESS' $upIp
  Set-EnvValue 'BETTER_AUTH_URL' "https://$upIp"
  $env:ROOFTEC_IMAGE_TAG = $upTag
  $prevGood = Get-State 'good'
  $prevPrevious = Get-State 'previous'
  Set-State $upTag $prevGood $prevPrevious
  if (-not $skipBuild) {
    Say "building the images, tagged $upTag"
    $sw = [Diagnostics.Stopwatch]::StartNew()
    try { Dc build } catch { Die 'the build failed; the running stack was not touched' }
    Write-Host "build time: $([int]$sw.Elapsed.TotalSeconds) seconds"
  }
  Say 'starting the stack'
  try { Dc up -d --no-build --remove-orphans } catch { Die 'the stack did not start' }
  if (-not (Wait-Healthy $upIp)) { Die "the stack did not become healthy on $upTag" }
  # Passed: this tag is the good one; the good one before it is kept for the rollback.
  if ($prevGood -eq $upTag) { $newPrevious = $prevPrevious } else { $newPrevious = $prevGood }
  Set-State $upTag $upTag $newPrevious
  if (-not $newPrevious) { $newPrevious = 'none' }
  Say "running $upTag; previous image: $newPrevious"
}

function Invoke-Check {
  $addr = Get-Site
  Set-StateTag
  Say 'healthz'
  if (-not (Wait-Healthy $addr)) { Die 'healthz did not answer' }
  Say 'postgis_full_version()'
  Dc exec -T db psql -U rooftec -d rooftec -tAc 'select postgis_full_version()'
  Say "the app's peak memory"
  $bytes = $null
  foreach ($f in '/sys/fs/cgroup/memory.peak', '/sys/fs/cgroup/memory/memory.max_usage_in_bytes') {
    $bytes = Invoke-Native { & docker compose --env-file $EnvFile -f deploy/docker-compose.yml -f deploy/docker-compose.rehearsal.yml -p rooftec-rehearsal exec -T app cat $f }
    if ($LASTEXITCODE -eq 0 -and $bytes) { break }
    $bytes = $null
  }
  if (-not $bytes) { Die "could not read the app's peak memory from its cgroup" }
  Write-Host ('app peak memory: {0:N0} MB of the {1} MB limit' -f ([double]$bytes / 1MB), $LimitMb)
}

function Invoke-Seed {
  $addr = Get-Site
  Set-StateTag
  $out = & docker compose --env-file $EnvFile -f deploy/docker-compose.yml -f deploy/docker-compose.rehearsal.yml -p rooftec-rehearsal exec -T app node server/cli.js bootstrap --company 'Rehearsal Roofing Co' --email owner@rehearsal.test --name 'Rehearsal Owner'
  if ($LASTEXITCODE -ne 0) { Die 'the bootstrap failed (is the stack up?)' }
  $out | ForEach-Object { Write-Host $_ }
  $token = @($out)[-1]
  Say "open this on the phone to set the password (once, within 24 hours): https://$addr/set-password?token=$token"
}

function Invoke-Backup {
  $dist = @()
  if (Get-Command wsl.exe -ErrorAction SilentlyContinue) {
    # `wsl -l -q` can print UTF-16, which arrives with NUL characters; Docker Desktop's own distributions are not usable.
    $dist = @(Invoke-Native { & wsl.exe -l -q } | ForEach-Object { ($_ -replace "`0", '').Trim() } |
      Where-Object { $_ -and $_ -notmatch '^docker-desktop' })
    # With no distribution installed, wsl prints a message and exits non-zero; that message is not a distribution.
    if ($LASTEXITCODE -ne 0) { $dist = @() }
  }
  if ($dist.Count -eq 0) {
    Say 'backup skipped: it needs age, rclone, flock and sh, which Windows lacks (no WSL distribution here besides Docker Desktop''s own). It is checked at the first deploy on AWS (plan A54).'
    return
  }
  Say "running the backup in WSL distribution $($dist[0])"
  & wsl.exe -d $dist[0] bash scripts/rehearsal.sh backup
  if ($LASTEXITCODE -ne 0) { Die 'the backup step failed' }
}

function Invoke-Rollback($rbIp) {
  $cur = Get-State 'current'; $good = Get-State 'good'; $previous = Get-State 'previous'
  if ($cur -and $cur -ne $good -and $good) { $target = $good } else { $target = $previous }
  if (-not $target) { Die "there is no earlier image yet (state: current='$cur' good='$good' previous='$previous'): run `"up -Tag NAME`" for a second tag first" }
  if (-not (Test-Tag $target)) { Die "the recorded tag '$target' is not usable" }
  foreach ($repo in 'rooftec-app', 'rooftec-db') {
    Invoke-Native { & docker image inspect "${repo}:$target" } | Out-Null
    if ($LASTEXITCODE -ne 0) { Die "the image ${repo}:$target is no longer here" }
  }
  Say "restarting the previous image, $target (no build)"
  # Invoke-Up works the LAN address out again (a -Ip value overrides) and rewrites SITE_ADDRESS and BETTER_AUTH_URL.
  Invoke-Up $target $rbIp $true
  # Invoke-Up recorded current=good=$target and moved the old good to previous; a rollback keeps what it left as previous.
  if ($cur -ne $good) { $left = $previous } else { $left = $cur }
  Set-State $target $target $left
  if (-not $left) { $left = 'none' }
  Say "running $target; previous image: $left"
}

function Invoke-Ca {
  Require-Env
  Set-StateTag
  New-Item -ItemType Directory -Force $Work | Out-Null
  try { Dc cp caddy:/data/caddy/pki/authorities/local/root.crt "$Work/rooftec-rehearsal-root.crt" } catch { Die 'Caddy has no root certificate yet (is the stack up?)' }
  Say "Caddy's root certificate: $(Join-Path (Get-Location) "$Work/rooftec-rehearsal-root.crt")"
}

function Invoke-Down {
  $tags = @((Get-State 'current'), (Get-State 'good'), (Get-State 'previous'))
  if (Test-Path $EnvFile) {
    Set-StateTag
    Dc down -v --remove-orphans
    Write-Host 'removed: the rehearsal containers, network and volumes'
  } else {
    Write-Host "no ${EnvFile}: no containers to stop"
  }
  foreach ($t in $tags) {
    if (-not $t -or -not (Test-Tag $t)) { continue }
    foreach ($repo in 'rooftec-app', 'rooftec-db') {
      Invoke-Native { & docker image rm "${repo}:$t" } | Out-Null
      if ($LASTEXITCODE -eq 0) { Write-Host "removed: image ${repo}:$t" }
    }
  }
  Remove-Item -Recurse -Force $Work, $EnvFile -ErrorAction SilentlyContinue
  Write-Host "removed: $Work and $EnvFile (secrets, state, merged compose file, backups, age key)"
}

switch ($Command) {
  'up' { Invoke-Up $Tag $Ip $NoBuild.IsPresent }
  'check' { Invoke-Check }
  'seed' { Invoke-Seed }
  'backup' { Invoke-Backup }
  'rollback' { Invoke-Rollback $Ip }
  'ca' { Invoke-Ca }
  'down' { Invoke-Down }
  { $_ -in 'help', '-h', '--help' } { Show-Usage }
  default { Show-Usage; exit 2 }
}
