# Archetype flows -> kami scenes with KamiFlow, then played with KamiScene against any <name>.kami.json found in
# $Refs (kami web's records). Out: kami-unreal\fs<tag>\*.json and flows_<tag>.json.
param([string]$Ver = "5.8", [string]$Refs = "C:\Users\jesus\kami-unreal\flowrefs")
$engines = @{ "5.8" = "C:\Program Files\Epic Games\UE_5.8"; "5.9" = "C:\Users\jesus\Epic Games\UE_5.9" }
$E = $engines[$Ver]; $t = $Ver.Replace(".", ""); $root = "C:\Users\jesus\kami-unreal"; $d = "$root\fs$t"
$cmd = "$E\Engine\Binaries\Win64\UnrealEditor-Cmd.exe"; $p = "$root\KamiTest$t\KamiTest.uproject"
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $d
& $cmd $p -run=KamiFlow -packages="$root\packages" -flows="$root\flows" -out="$d" -unattended -nullrhi -nosplash -stdout 2>&1 | Select-String 'KamiFlow:' | Select -Last 1
Get-ChildItem "$Refs\*.kami.json" -ErrorAction SilentlyContinue | % { Copy-Item $_.FullName $d }
& $cmd $p -run=KamiScene -packages="$root\packages" -scenes="$d" -out="$root\flows_$t.json" -unattended -nullrhi -nosplash -stdout 2>&1 | Select-String 'KamiScene:' | Select -Last 1
exit 0
