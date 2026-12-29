# The neon clock video on a Windows machine with Unreal Engine: build the test project with the KamiTwins plugin,
# play out\neon_video.jsonl through its MCP server with the GPU, and write the frames as PNGs.
#   powershell -ExecutionPolicy Bypass -File run.ps1 [-Engine "C:\Program Files\Epic Games\UE_5.8"]
# Run from the unpacked bundle folder. Out: neon_clock_ue58.mp4 (12 fps) when ffmpeg is on the PATH, else the frames
# (frames\f00000.png ...) to be joined elsewhere; neon_answers.txt keeps the non-picture answers. Installs nothing.
param([string]$Engine = "C:\Program Files\Epic Games\UE_5.8", [int]$Port = 8792)
$ErrorActionPreference = "Stop"; $Here = $PSScriptRoot
$Project = "$Here\KamiTest\KamiTest.uproject"
"== build"
& "$Engine\Engine\Build\BatchFiles\Build.bat" KamiTestEditor Win64 Development -Project="$Project" -WaitMutex -NoHotReloadFromIDE
if ($LASTEXITCODE -ne 0) { throw "build failed ($LASTEXITCODE)" }
"== render"
$env:KAMI_PACKAGES = "$Here\packages"
$a = @("`"$Project`"", "-game", "-nosound", "-unattended", "-log=neon.log", "-windowed", "-resx=640", "-resy=360", "-RenderOffscreen")
$p = Start-Process -PassThru -WindowStyle Hidden "$Engine\Engine\Binaries\Win64\UnrealEditor.exe" -ArgumentList $a
$frames = "$Here\frames"; New-Item -ItemType Directory -Force $frames | Out-Null
$log = "$Here\neon_answers.txt"; Set-Content $log ""
$k = 0
try {
  $up = $false
  for ($i = 0; $i -lt 120; $i++) { Start-Sleep 2; try { $c = New-Object Net.Sockets.TcpClient("127.0.0.1", $Port); $c.Close(); $up = $true; break } catch {} }
  if (-not $up) { throw "the MCP server never came up (see KamiTest\Saved\Logs\neon.log)" }
  foreach ($line in Get-Content "$Here\neon_video.jsonl") {
    if (-not $line.Trim()) { continue }
    $r = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$Port/mcp" -Method Post -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($line)) -TimeoutSec 300
    $text = [Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray())
    $m = $text | ConvertFrom-Json
    $img = @($m.result.content | ? { $_.type -eq "image" })
    if ($img.Count) {
      [IO.File]::WriteAllBytes(("{0}\f{1:d5}.png" -f $frames, $k), [Convert]::FromBase64String($img[0].data)); $k++
      if ($k % 24 -eq 0) { "frame $k" }
    } else { Add-Content $log $text.Substring(0, [Math]::Min(600, $text.Length)) }
  }
} finally { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
"== $k frames in $frames"
$ff = Get-Command ffmpeg -ErrorAction SilentlyContinue
if ($ff -and $k) {
  & $ff.Source -y -loglevel error -framerate 12 -i "$frames\f%05d.png" -c:v libx264 -pix_fmt yuv420p -crf 18 -movflags +faststart "$Here\neon_clock_ue58.mp4"
  if ($LASTEXITCODE -eq 0) { "== video: $Here\neon_clock_ue58.mp4 ({0:n1} s)" -f ($k / 12) }
} else { "== no ffmpeg here: bring back $frames (or zip it) and join with: ffmpeg -framerate 12 -i f%05d.png -c:v libx264 -pix_fmt yuv420p neon_clock_ue58.mp4" }
