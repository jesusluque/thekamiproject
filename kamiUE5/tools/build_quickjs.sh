#!/bin/bash
# Builds Plugins/KamiTwins/Source/ThirdParty/KamiQuickJS/lib/Win64/kami_quickjs.lib on ixwin (CMake + MSVC) and
# brings it back. Only needed when src/ changes.
set -euo pipefail
HOST=${KAMI_UE_HOST:-ixwin-tb}
HERE=$(cd "$(dirname "$0")/.." && pwd)
Q=$HERE/Plugins/KamiTwins/Source/ThirdParty/KamiQuickJS
T=$(mktemp -t qjs).tgz
(cd "$Q/src" && COPYFILE_DISABLE=1 tar --no-xattrs -czf "$T" .)
scp -q -o BatchMode=yes "$T" "$HOST:kami-qjs.tgz"; rm -f "$T"
ssh -o BatchMode=yes "$HOST" "powershell -NoProfile -Command -" <<'PS' | tr -d '\r' | tail -15
$ErrorActionPreference = 'Stop'
$d = "$env:USERPROFILE\kami-unreal\quickjs"
if (Test-Path $d) { Remove-Item -Recurse -Force $d }
New-Item -ItemType Directory -Force "$d\src" | Out-Null
tar -xzf "$env:USERPROFILE\kami-qjs.tgz" -C "$d\src"
& "C:\Program Files\CMake\bin\cmake.exe" -S "$d\src" -B "$d\build" -G "Visual Studio 17 2022" -A x64 2>&1 | Select-Object -Last 3
& "C:\Program Files\CMake\bin\cmake.exe" --build "$d\build" --config Release 2>&1 | Select-Object -Last 5
Get-Item "$d\build\Release\kami_quickjs.lib" | Select-Object Length
PS
scp -q -o BatchMode=yes "$HOST:kami-unreal/quickjs/build/Release/kami_quickjs.lib" "$Q/lib/Win64/kami_quickjs.lib"
ls -la "$Q/lib/Win64/kami_quickjs.lib"
