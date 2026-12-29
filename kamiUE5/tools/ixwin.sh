#!/bin/bash
# The plugin on ixwin (Windows, ssh ixwin-tb), in C:\Users\jesus\kami-unreal.
#   tools/ixwin.sh push                     this tree (sources only) -> kami-unreal\KamiTest (project) and its plugin
#   tools/ixwin.sh packages id [id…]        flexo packages (usda, layers, textures; no usdz, no renders) -> kami-unreal\packages
#   tools/ixwin.sh build [5.8|5.9]          builds KamiTestEditor for that engine (project copy KamiTest<ver>)
#   tools/ixwin.sh examples ver [ids]       runs -run=KamiExamples there, fetches out/examples_<ver>.json
#   tools/ixwin.sh ps "powershell"          runs a line of PowerShell there
set -euo pipefail
HOST=${KAMI_UE_HOST:-ixwin-tb}
ROOT='C:\Users\jesus\kami-unreal'
HERE=$(cd "$(dirname "$0")/.." && pwd)
FLEXO=${KAMI_FLEXO:-/Volumes/extern/luc/flexo}

engine() {
  case "$1" in
    5.8) echo 'C:\Program Files\Epic Games\UE_5.8' ;;
    5.9) echo 'C:\Users\jesus\Epic Games\UE_5.9' ;;
    5.3) echo "${KAMI_UE53:-C:\\Program Files\\Epic Games\\UE_5.3}" ;;
    *) echo "unknown engine $1" >&2; exit 2 ;;
  esac
}
ps() { ssh -o BatchMode=yes "$HOST" "powershell -NoProfile -ExecutionPolicy Bypass -Command -" <<<"\$ProgressPreference='SilentlyContinue'; $1" | LC_ALL=C tr -d '\r'; }
send() {   # local tgz -> remote folder, unpacked
  local tgz=$1 dest=$2
  scp -q -o BatchMode=yes "$tgz" "$HOST:kami-push.tgz"
  ps "New-Item -ItemType Directory -Force -Path '$dest' | Out-Null; tar -xzf \"\$env:USERPROFILE\\kami-push.tgz\" -C '$dest'; Remove-Item \"\$env:USERPROFILE\\kami-push.tgz\""
}

cmd=${1:-}; shift || true
case "$cmd" in
  push)
    T=$(mktemp -t kamiue).tgz
    (cd "$HERE" && COPYFILE_DISABLE=1 tar --no-xattrs -czf "$T" KamiTest.uproject Source Plugins/KamiTwins/KamiTwins.uplugin \
      Plugins/KamiTwins/Source Plugins/KamiTwins/Resources $( [ -d Config ] && echo Config ) $( [ -d Content ] && echo Content ))
    for v in 5.8 5.9 5.3; do
      ps "Remove-Item -Recurse -Force -ErrorAction SilentlyContinue '$ROOT\\KamiTest${v/./}\\Plugins\\KamiTwins\\Source','$ROOT\\KamiTest${v/./}\\Plugins\\KamiTwins\\Resources','$ROOT\\KamiTest${v/./}\\Source'"
      send "$T" "$ROOT\\KamiTest${v/./}"
    done
    rm -f "$T"; echo pushed ;;
  packages)
    T=$(mktemp -t kamipk).tgz
    (cd "$FLEXO/package" && COPYFILE_DISABLE=1 tar --no-xattrs --exclude '*.usdz' --exclude 'renders' --exclude 'data' -czf "$T" "$@")
    ls -la "$T"; send "$T" "$ROOT\\packages"; rm -f "$T"; echo "packages: $*" ;;
  build)
    v=${1:-5.8}; E=$(engine "$v"); P="$ROOT\\KamiTest${v/./}\\KamiTest.uproject"
    ps "& '$E\\Engine\\Build\\BatchFiles\\Build.bat' KamiTestEditor Win64 Development -Project='$P' -WaitMutex -NoHotReloadFromIDE 2>&1 | Select-Object -Last 60; \"exit \$LASTEXITCODE\"" ;;
  examples)
    v=${1:-5.8}; shift || true; E=$(engine "$v"); P="$ROOT\\KamiTest${v/./}\\KamiTest.uproject"
    ids=${1:+"-ids='$1'"}; out="$ROOT\\examples_${v/./}.json"
    ps "& '$E\\Engine\\Binaries\\Win64\\UnrealEditor-Cmd.exe' '$P' -run=KamiExamples -packages='$ROOT\\packages' $ids -out='$out' -unattended -nullrhi -nosplash -nosound -stdout -FullStdOutLogOutput 2>&1 | Select-String -Pattern 'LogKamiTwin|Error|error|Fatal' | Select-Object -Last 80; \"exit \$LASTEXITCODE\""
    mkdir -p "$HERE/out"; scp -q -o BatchMode=yes "$HOST:kami-unreal/examples_${v/./}.json" "$HERE/out/" && echo "-> out/examples_${v/./}.json" ;;
  scenes)   # kami web's flows/scenes (scene + .kami.json) -> kami-unreal\scenes, then runs them
    v=${1:-5.8}; E=$(engine "$v"); P="$ROOT\\KamiTest${v/./}\\KamiTest.uproject"; out="$ROOT\\scenes_${v/./}.json"
    T=$(mktemp -t kamisc).tgz; (cd "${KAMI_WEB:-/Volumes/extern/spe/kami}/flows/scenes" && COPYFILE_DISABLE=1 tar --no-xattrs -czf "$T" *.json)
    send "$T" "$ROOT\\scenes"; rm -f "$T"
    ps "& '$E\\Engine\\Binaries\\Win64\\UnrealEditor-Cmd.exe' '$P' -run=KamiScene -packages='$ROOT\\packages' -scenes='$ROOT\\scenes' -out='$out' -unattended -nullrhi -nosplash -nosound -stdout -FullStdOutLogOutput 2>&1 | Select-String -Pattern 'LogKamiTwin' | Select-Object -Last 120; \"exit \$LASTEXITCODE\""
    mkdir -p "$HERE/out"; scp -q -o BatchMode=yes "$HOST:kami-unreal/scenes_${v/./}.json" "$HERE/out/" && echo "-> out/scenes_${v/./}.json" ;;
  ps) ps "$1" ;;
  *) sed -n 2,8p "$0"; exit 2 ;;
esac
