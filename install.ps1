<#
Installs Quartz Player Count from its latest GitHub release. Run it again to update, or with -Uninstall to remove it.
It only writes to Steam\millennium\plugins\quartz-player-count.
#>
param(
  [switch]$Uninstall,
  [string]$Steam = (Get-ItemProperty 'HKCU:\Software\Valve\Steam' -ErrorAction SilentlyContinue).SteamPath,
  [string]$Package = 'https://github.com/Kkthnx/QuartzPlayerCount/releases/latest/download/quartz-player-count.zip'
)

$failed = $false
try {
  & {
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'
    $name = 'quartz-player-count'

    if (-not $Steam) { throw 'Steam was not found. Pass its folder with -Steam.' }
    $root = Join-Path $Steam 'millennium'
    $plugins = Join-Path $root 'plugins'
    if (-not (Test-Path -LiteralPath $plugins)) { throw "Quartz Player Count needs Millennium, which was not found in $Steam. Get it from https://steambrew.app and start Steam once." }

    $target = Join-Path $plugins $name
    $old = Get-Item -LiteralPath $target -Force -ErrorAction SilentlyContinue
    if ($old -and ($old.LinkType -or (Test-Path -LiteralPath (Join-Path $target '.git')))) { throw "$target is a link or a git checkout, so it was left alone." }

    if ($Uninstall) {
      if (-not $old) { Write-Host 'Quartz Player Count is not installed.'; return }
      Remove-Item -LiteralPath $target -Recurse -Force
      Write-Host 'Quartz Player Count is removed. Restart Steam to see the change.'
      return
    }
    if (Test-Path -LiteralPath (Join-Path $target 'metadata.json')) { throw 'This copy came from the Millennium store. Update it in the Millennium settings.' }

    $twin = Get-ChildItem -LiteralPath $plugins -Directory | Where-Object {
      $file = Join-Path $_.FullName 'plugin.json'
      $_.Name -ne $name -and (Test-Path -LiteralPath $file) -and (Get-Content -LiteralPath $file -Raw -Encoding UTF8 | ConvertFrom-Json).name -eq $name
    } | Select-Object -First 1
    if ($twin) { throw "The plugin is already in $($twin.FullName). Remove that copy first." }

    # Unpacked beside the plugins folder, so the last step is a rename on the same drive.
    $work = Join-Path $root ("quartz-install-" + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $work | Out-Null
    try {
      $zip = Join-Path $work 'package.zip'
      if (Test-Path -LiteralPath $Package) { Copy-Item -LiteralPath $Package $zip }
      else {
        Write-Host 'Downloading Quartz Player Count...'
        [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
        Invoke-WebRequest $Package -OutFile $zip -UseBasicParsing
      }
      Expand-Archive -LiteralPath $zip -DestinationPath $work
      $new = Join-Path $work $name
      $manifest = Join-Path $new 'plugin.json'
      if (-not (Test-Path -LiteralPath $manifest)) { throw 'The download is not a Quartz Player Count package. Nothing was changed.' }
      $version = (Get-Content -LiteralPath $manifest -Raw -Encoding UTF8 | ConvertFrom-Json).version

      $previous = Join-Path $work 'previous'
      if ($old) { Move-Item -LiteralPath $target $previous }
      try { Move-Item -LiteralPath $new $target }
      catch {
        if (Test-Path -LiteralPath $previous) { Move-Item -LiteralPath $previous $target }
        throw
      }
    }
    finally { Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue }

    if ($old) { Write-Host "Quartz Player Count is updated to $version. Restart Steam to see it." }
    else { Write-Host "Quartz Player Count $version is installed. Restart Steam, open the Millennium settings, go to Plugins and enable Quartz Player Count." }
  }
}
catch {
  $failed = $true
  Write-Host $_.Exception.Message -ForegroundColor Red
}
# Started from Explorer, the window would close before anyone could read the result.
if (-not $PSBoundParameters.Count) { [void](Read-Host 'Press Enter to close') }
if ($failed) { exit 1 }
