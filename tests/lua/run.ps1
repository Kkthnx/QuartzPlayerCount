# Runs the Lua tests with Lua 5.1 or LuaJIT, whichever is installed.
$ErrorActionPreference = 'Stop'
$lua = Get-Command 'lua5.1', 'luajit', 'C:/ProgramData/chocolatey/lib/lua51/tools/lua5.1.exe' -ErrorAction SilentlyContinue |
    Select-Object -First 1 -ExpandProperty Source
if (-not $lua) { throw 'Lua 5.1 or LuaJIT was not found on the PATH.' }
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
