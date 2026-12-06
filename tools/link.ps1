# Links this repo into Steam's Millennium plugins folder so builds show up
# without copying. It only ever creates a junction and never deletes anything.
$ErrorActionPreference = 'Stop'

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$target = 'C:\Program Files (x86)\Steam\millennium\plugins\quartz-player-count'

$existing = Get-Item -LiteralPath $target -Force -ErrorAction SilentlyContinue
if ($existing) {
    $isJunction = $existing.LinkType -eq 'Junction'
    $points = if ($isJunction) { @($existing.Target)[0] } else { $null }
    if ($isJunction -and $points -and ($points.TrimEnd('\') -ieq $repo.TrimEnd('\'))) {
        Write-Host "Already linked: $target -> $repo"
        exit 0
    }
    Write-Error "Refusing to touch $target because it already exists and is not a junction to $repo. Move or remove it yourself, then run this again."
    exit 1
}

$parent = Split-Path $target -Parent
if (-not (Test-Path -LiteralPath $parent)) {
    Write-Error "Millennium plugins folder not found at $parent. Is Millennium installed?"
    exit 1
}

New-Item -ItemType Junction -Path $target -Target $repo | Out-Null
Write-Host "Created junction: $target -> $repo"
