# Runs the Lua tests with plain Lua 5.1 from the repo root.
$ErrorActionPreference = 'Stop'
$lua = 'C:/ProgramData/chocolatey/lib/lua51/tools/lua5.1.exe'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
Push-Location $repo
try {
    $failed = $false
    foreach ($t in 'tests/lua/store_test.lua', 'tests/lua/main_test.lua') {
        if (-not (Test-Path $t)) { continue }
        Write-Host "== $t"
        & $lua $t
        if ($LASTEXITCODE -ne 0) { $failed = $true }
    }
    if ($failed) { exit 1 }
} finally {
    Pop-Location
}
