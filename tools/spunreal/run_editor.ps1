# The neon clock in the Unreal EDITOR (not -game), without a screen: builds the test project with the KamiTwins
# plugin, opens UnrealEditor.exe -RenderOffscreen, and plays neon_editor.jsonl through the plugin's MCP server:
# editor_setup (Kami console, the clock selected in Details and framed), lines typed into the Kami console, and
# editor_capture (the whole editor window drawn by Slate) for every frame. Then ffmpeg joins the frames.
#   powershell -ExecutionPolicy Bypass -File run_editor.ps1 [-Probe] [-Engine ...] [-Ffmpeg ...] [-NoBuild]
# -Probe: plays neon_editor_probe.jsonl (setup, editor_inspect, a few captures with show flags) and keeps every
#   picture as probe_<n>.png and every text answer in neon_editor_answers.txt; no video.
# -Requests <file.jsonl>: another sequence.
# Out: neon_clock_editor_ue58.mp4 (12 fps), frames_editor\, neon_editor_answers.txt. Installs nothing.
param([string]$Engine = "C:\Program Files\Epic Games\UE_5.8",
      [string]$Ffmpeg = "C:\splat2mesh\.venv\Lib\site-packages\imageio_ffmpeg\binaries\ffmpeg-win-x86_64-v9.0.2.exe",
      [switch]$Probe, [switch]$NoBuild, [string]$Requests = "", [int]$Port = 8792, [int]$StartMinutes = 60)
$ErrorActionPreference = "Stop"; $Here = $PSScriptRoot
$Project = "$Here\KamiTest\KamiTest.uproject"
if (-not $NoBuild) {
  "== build"
  & "$Engine\Engine\Build\BatchFiles\Build.bat" KamiTestEditor Win64 Development -Project="$Project" -WaitMutex -NoHotReloadFromIDE
  if ($LASTEXITCODE -ne 0) { throw "build failed ($LASTEXITCODE)" }
}
"== editor"
$env:KAMI_PACKAGES = "$Here\packages"
$a = @("`"$Project`"", "-unattended", "-nosplash", "-nosound", "-log=neon_editor.log", "-RenderOffscreen", "-ResX=1920", "-ResY=1080")
$p = Start-Process -PassThru -WindowStyle Hidden "$Engine\Engine\Binaries\Win64\UnrealEditor.exe" -ArgumentList $a
$frames = "$Here\frames_editor"; New-Item -ItemType Directory -Force $frames | Out-Null
$log = "$Here\neon_editor_answers.txt"; Set-Content $log ""
$k = 0
function Send($line) {
  $r = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$Port/mcp" -Method Post -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($line)) -TimeoutSec 600
  [Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray())
}
try {
  $up = $false
  for ($i = 0; $i -lt $StartMinutes * 30; $i++) {
    Start-Sleep 2
    if ($p.HasExited) { throw "the editor exited ($($p.ExitCode)); see KamiTest\Saved\Logs\neon_editor.log" }
    try { $c = New-Object Net.Sockets.TcpClient("127.0.0.1", $Port); $c.Close(); $up = $true; break } catch {}
  }
  if (-not $up) { throw "the MCP server never came up (see KamiTest\Saved\Logs\neon_editor.log)" }
  # The editor answers before its first level and shaders are ready: wait until the editor world holds the clock.
  Start-Sleep 20
  $seq = if ($Requests) { $Requests } elseif ($Probe) { "$Here\neon_editor_probe.jsonl" } else { "$Here\neon_editor.jsonl" }
  foreach ($line in Get-Content $seq) {
    if (-not $line.Trim()) { continue }
    $text = Send $line
    $m = $text | ConvertFrom-Json
    $img = @($m.result.content | ? { $_.type -eq "image" })
    if ($img.Count) {
      $name = if ($Probe) { "$Here\probe_$k.png" } else { "{0}\f{1:d5}.png" -f $frames, $k }
      [IO.File]::WriteAllBytes($name, [Convert]::FromBase64String($img[0].data)); $k++
      if ($Probe) { "== $name  " + (@($m.result.content | ? { $_.type -eq "text" })[0].text) }
      if ($k % 24 -eq 0) { "frame $k" }
    } else {
      Add-Content $log $(if ($Probe) { $text } else { $text.Substring(0, [Math]::Min(800, $text.Length)) })
      if ($m.error -or $m.result.isError) { "!! " + $text.Substring(0, [Math]::Min(400, $text.Length)) }
    }
  }
} finally { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
if ($Probe) { return }
"== $k frames in $frames"
if ((Test-Path $Ffmpeg) -and $k) {
  & $Ffmpeg -y -loglevel error -framerate 12 -i "$frames\f%05d.png" -c:v libx264 -pix_fmt yuv420p -crf 18 -movflags +faststart "$Here\neon_clock_editor_ue58.mp4"
  if ($LASTEXITCODE -eq 0) { "== video: $Here\neon_clock_editor_ue58.mp4 ({0:n1} s)" -f ($k / 12) }
}
