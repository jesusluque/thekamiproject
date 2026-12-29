#!/bin/bash
# Every twin's twin:examples in the plugin, in batches (root layers and their own layers only: no textures, renders,
# usdz), on ixwin: push a batch to kami-unreal\cat, run KamiExamples on it, fetch the result, delete the batch.
#   tools/catalogue.sh [5.8|5.9] [batch size]   -> out/catalogue_<ver>/batch_<n>.json, out/catalogue_<ver>.json
set -euo pipefail
v=${1:-5.8}; N=${2:-40}
HERE=$(cd "$(dirname "$0")/.." && pwd); FLEXO=${KAMI_FLEXO:-/Volumes/extern/luc/flexo}
HOST=${KAMI_UE_HOST:-ixwin-tb}; ROOT='C:\Users\jesus\kami-unreal'
case $v in 5.8) E='C:\Program Files\Epic Games\UE_5.8';; 5.9) E='C:\Users\jesus\Epic Games\UE_5.9';; esac
P="$ROOT\\KamiTest${v/./}\\KamiTest.uproject"; OUT=$HERE/out/catalogue_${v/./}; mkdir -p "$OUT"
ps() { ssh -o BatchMode=yes "$HOST" "powershell -NoProfile -Command -" <<<"\$ProgressPreference='SilentlyContinue'; $1" | tr -d '\r'; }
ids=($(cd "$FLEXO/package" && for d in */; do d=${d%/}; [ -f "$d/$d.usda" ] && echo "$d"; done))
b=0
for ((i = 0; i < ${#ids[@]}; i += N)); do
  batch=("${ids[@]:i:N}"); b=$((b + 1))
  [ -f "$OUT/batch_$b.json" ] && continue
  T=$(mktemp -t kcat).tgz
  (cd "$FLEXO/package" && COPYFILE_DISABLE=1 tar --no-xattrs --exclude '*.usdz' --exclude renders --exclude data --exclude textures --exclude '*.png' --exclude '*.jpg' --exclude '*.exr' -czf "$T" "${batch[@]}")
  scp -q -o BatchMode=yes "$T" "$HOST:kami-cat.tgz"; rm -f "$T"
  ps "Remove-Item -Recurse -Force -ErrorAction SilentlyContinue '$ROOT\\cat'; New-Item -ItemType Directory -Force '$ROOT\\cat' | Out-Null; tar -xzf \"\$env:USERPROFILE\\kami-cat.tgz\" -C '$ROOT\\cat'; Remove-Item \"\$env:USERPROFILE\\kami-cat.tgz\""
  ps "& '$E\\Engine\\Binaries\\Win64\\UnrealEditor-Cmd.exe' '$P' -run=KamiExamples -packages='$ROOT\\cat' -out='$ROOT\\cat_result.json' -unattended -nullrhi -nosplash -nosound -stdout 2>&1 | Select-String -Pattern 'KamiExamples:' | Select-Object -Last 1; exit 0"
  scp -q -o BatchMode=yes "$HOST:kami-unreal/cat_result.json" "$OUT/batch_$b.json"
done
ps "Remove-Item -Recurse -Force -ErrorAction SilentlyContinue '$ROOT\\cat'"
python3 - "$OUT" <<'PY'
import json, glob, sys
res = []
for f in sorted(glob.glob(sys.argv[1] + "/batch_*.json"), key=lambda s: int(s.rsplit("_", 1)[1].split(".")[0])):
    res += json.load(open(f))["results"]
ok = sum(r.get("passed", 0) for r in res); n = sum(r.get("examples", 0) for r in res)
bad = [r for r in res if r.get("error") or r.get("fails")]
json.dump({"passed": ok, "examples": n, "twins": len(res), "not_passing": bad, "results": res}, open(sys.argv[1] + ".json", "w"), indent=1)
print(f"{ok}/{n} examples over {len(res)} twins; {len(bad)} twins not all passing")
for r in bad: print(" ", r["id"], r.get("error", "")[:200], [f["fails"] for f in r.get("fails", [])][:2])
PY
