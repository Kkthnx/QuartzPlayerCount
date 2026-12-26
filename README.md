<img src="assets/logo.svg" alt="Quartz Player Count logo" width="96" height="96">

# Quartz Player Count

A Millennium plugin that shows how many people are playing a game right now, on the game's page in your Steam library.

## What it does

The count appears in the row of stats next to the Play button. When the count moved at least 1 percent in the last hour, a small arrow shows which way. Hover the count, or focus it with the keyboard, and a panel opens with the 24 hour peak and a small chart of the last day. If Steam is offline or the request fails, the count turns into a dash and the panel shows when the last good count arrived. Non-Steam shortcuts show nothing.

## Install

Quartz Player Count is tested on Millennium 3.10.0.

1. Download [quartz-player-count.zip](https://github.com/Kkthnx/QuartzPlayerCount/releases/latest/download/quartz-player-count.zip) from the latest release. The green Code button gives you the source instead.
2. Unpack it into `Steam/millennium/plugins`, so that you get `plugins/quartz-player-count/plugin.json`.
3. Restart Steam. Then open the Millennium settings, go to Plugins and enable Quartz Player Count.

To update, delete the `quartz-player-count` folder and unpack the new release. To remove it, delete the folder and restart Steam.

### With the script

[install.ps1](https://github.com/Kkthnx/QuartzPlayerCount/releases/latest/download/install.ps1) does the same steps for you. Download it, open PowerShell and run this.

```powershell
powershell -ExecutionPolicy Bypass -File "$HOME\Downloads\install.ps1"
```

Windows blocks downloaded scripts by default, and this allows just this one, for one run. Run it again to update, or add `-Uninstall` to remove it. Copies installed from GitHub do not update by themselves.

## Settings

Open the plugin's Configure page in the Millennium plugin list.

- Refresh interval can be 30 seconds, 1 minute, 2 minutes or 5 minutes. The default is 1 minute and it never goes under 30 seconds.
- Show trend arrow turns the arrow on or off.
- Show 24 hour panel turns the hover panel on or off.

After a failed request the plugin waits longer before it tries again, up to 10 minutes, or the refresh interval if that is longer. It pauses while the Steam window is hidden.

## Privacy

The plugin only calls Steam's own public player count endpoint on `api.steampowered.com`. It needs no key and talks to no other site. It keeps the counts of the last 24 hours for each game on your computer, for the last 50 games you viewed, in the Millennium config. Nothing is sent anywhere else.

## Development

Run `npm install` and `npm run build` first, because the built file is not kept in the repository. `tools/link.ps1` then links the folder into Millennium and assumes the default Steam path.

`npm test` runs the frontend tests and `tests/lua/run.ps1` runs the backend tests. `sh tools/package.sh` packs `quartz-player-count.zip`. Pushing a tag such as `v0.1.1` does the same on GitHub and publishes the release.

## License

MIT. See LICENSE.
