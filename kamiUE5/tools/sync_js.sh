#!/bin/bash
# Copies the JavaScript the plugin runs, unchanged, from its sources (read only):
#   flexo (kami engine) tools/: twin_runtime.mjs, twin_compat.mjs, twin_sound.mjs, twin_emu.mjs
#   kami web web/core/:         script, expr, readout, session, world, ports, port_registry, encodings, flowscene, emulator, pictures, screen_fonts, plume_sources
#   kami web web/flows/:        the example flows (*.arch, index.json) -> Resources/flows
# and records the commits they came from in Resources/js/SOURCES.txt.
set -euo pipefail
FLEXO=${KAMI_FLEXO:?the folder of the kami engine}
KAMI=${KAMI_WEB:-$(cd "$(dirname "$0")/../../kami" && pwd)}
HERE=$(cd "$(dirname "$0")/.." && pwd)
JS=$HERE/Plugins/KamiTwins/Resources/js
mkdir -p "$JS/flexo" "$JS/kami"
for f in twin_runtime.mjs twin_compat.mjs twin_sound.mjs twin_emu.mjs; do cp "$FLEXO/tools/$f" "$JS/flexo/$f"; done
for f in script.js expr.js readout.js session.js world.js ports.js port_registry.js encodings.js flowscene.js emulator.js pictures.js screen_fonts.js plume_sources.js; do
  cp "$KAMI/web/core/$f" "$JS/kami/$f"
done
mkdir -p "$HERE/Plugins/KamiTwins/Resources/flows"; cp "$KAMI"/web/flows/*.arch "$KAMI/web/flows/index.json" "$HERE/Plugins/KamiTwins/Resources/flows/"
{
  echo "flexo $(git -C "$FLEXO" rev-parse --short HEAD 2>/dev/null || echo '?') tools/{twin_runtime,twin_compat,twin_sound,twin_emu}.mjs"
  echo "kami  $(git -C "$KAMI" rev-parse --short HEAD 2>/dev/null || echo '?') web/core/{script,expr,readout,session,world,ports,port_registry,encodings,flowscene,emulator,pictures,screen_fonts,plume_sources}.js"
  echo "copied $(date '+%Y-%m-%d %H:%M')"
} > "$JS/SOURCES.txt"
cat "$JS/SOURCES.txt"
