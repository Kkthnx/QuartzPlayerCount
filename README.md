<img src="assets/logo.svg" alt="Quartz Player Count logo" width="96" height="96">

# Quartz Player Count

A Millennium plugin that shows how many people are playing a game right now, on the game's page in your Steam library.

## What it does

The count appears in the row of stats next to the Play button. When the count moved at least 1 percent in the last hour, a small arrow shows which way. Hover the count, or focus it with the keyboard, and a panel opens with the 24 hour peak and a small chart of the last day. If Steam is offline or the request fails, the count turns into a dash and the panel shows when the last good count arrived. Non-Steam shortcuts show nothing.

## Install

Quartz Player Count is tested on Millennium 3.10.0.

1. In the plugin folder run `npm install` and then `npm run build`. The built files are not kept in the repository.
2. Copy the folder into `Steam/millennium/plugins` under the name `quartz-player-count`, or link it there. On Windows, `tools/link.ps1` makes a junction and assumes the default Steam path.
3. Open the Millennium settings in Steam, go to Plugins and enable Quartz Player Count.
4. Steam reloads its interface when you enable the plugin.

It works with or without the Quartz skin. With the skin it takes the skin's colors. Without it the plugin uses default colors.

## Settings

Open the plugin's Configure page in the Millennium plugin list.

- Refresh interval can be 30 seconds, 1 minute, 2 minutes or 5 minutes. The default is 1 minute and it never goes under 30 seconds.
- Show trend arrow turns the arrow on or off.
- Show 24 hour panel turns the hover panel on or off.

After a failed request the plugin waits longer before it tries again, up to 10 minutes, or the refresh interval if that is longer. It pauses while the Steam window is hidden.

## Privacy

The plugin only calls Steam's own public player count endpoint on `api.steampowered.com`. It needs no key and talks to no other site. It keeps the counts of the last 24 hours for each game on your computer, for the last 50 games you viewed, in the Millennium config. Nothing is sent anywhere else.

## Development

`npm test` runs the frontend tests and `tests/lua/run.ps1` runs the backend tests.

## License

Free to use. All rights reserved. You may not sell Quartz Player Count, bundle it with something you sell, publish copies of it or reuse its code in another project without written permission. See LICENSE.
