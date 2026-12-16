# Packages the plugin with BuildPlugin for one engine: dist\KamiTwins_<ver> (binaries for Win64 editor and game),
# then a zip without Intermediate and .pdb.
param([string]$Ver = "5.8")
$engines = @{ "5.8" = "C:\Program Files\Epic Games\UE_5.8"; "5.9" = "C:\Users\jesus\Epic Games\UE_5.9"; "5.3" = "C:\Program Files\Epic Games\UE_5.3" }
$E = $engines[$Ver]; $tag = $Ver.Replace(".", "")
$root = "C:\Users\jesus\kami-unreal"; $out = "$root\dist\KamiTwins_$Ver"
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $out
& "$E\Engine\Build\BatchFiles\RunUAT.bat" BuildPlugin -Plugin="$root\KamiTest$tag\Plugins\KamiTwins\KamiTwins.uplugin" -Package="$out" -TargetPlatforms=Win64 -Rocket 2>&1 |
  Select-String "error|warning C|BUILD SUCCESSFUL|AutomationTool exiting" | Select -Last 25
if (Test-Path "$out\KamiTwins.uplugin") {
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue "$out\Intermediate"
  Get-ChildItem -Recurse "$out" -Filter *.pdb | Remove-Item -Force
  $zip = "$root\dist\KamiTwins-0.1.0-UE$Ver-Win64.zip"; Remove-Item -Force -ErrorAction SilentlyContinue $zip
  # Entries named with "/" by hand: Compress-Archive and .NET Framework's ZipFile both write "\", which other systems misread
  Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
  $top = Split-Path $out -Leaf; $z = [IO.Compression.ZipFile]::Open($zip, "Create")
  Get-ChildItem -Recurse -File $out | % {
    $name = "$top/" + $_.FullName.Substring($out.Length + 1).Replace("\", "/")
    [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($z, $_.FullName, $name, "Optimal")
  }
  $z.Dispose()
  Get-Item $zip | Select Name, Length
}
exit 0
