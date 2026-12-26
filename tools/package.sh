#!/bin/sh
# Packs the plugin and its built file into quartz-player-count.zip. Run "npm run build" first.
cd "$(dirname "$0")/.." || exit 1
name=quartz-player-count
git archive --format=zip --prefix="$name/.millennium/Dist/" --add-file=.millennium/Dist/index.js \
  --prefix="$name/" -o "${1:-$name.zip}" HEAD LICENSE README.md plugin.json backend
