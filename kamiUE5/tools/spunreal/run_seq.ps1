# Sequencer acceptance test for the KamiTwins plugin: the neon clock's 24 s LevelSequence ("Kami Twin" track, keys
# instead of a jsonl), in the editor with Sequencer open (captures at several frames, forwards and back), then rendered
# with Movie Render Queue (PIE) frame by frame.
#   powershell -ExecutionPolicy Bypass -File run_seq.ps1 [-Engine "C:\Program Files\Epic Games\UE_5.9"] [-NoBuild]
# Run from the unpacked bundle folder. Out: seq_editor_<k>.png, seq_answers.txt, render\neon.<frame>.png,
# neon_seq_mrq.mp4 (30 fps; ffmpeg from -Ffmpeg or the PATH), seq_python.log. Installs nothing.
param([string]$Engine = "C:\Program Files\Epic Games\UE_5.9",
      [string]$Ffmpeg = "C:\splat2mesh\.venv\Lib\site-packages\imageio_ffmpeg\binaries\ffmpeg-win-x86_64-v9.0.2.exe",
      [switch]$NoBuild, [int]$Port = 8792, [int]$RenderMinutes = 60)
$ErrorActionPreference = "Stop"; $Here = $PSScriptRoot
$Project = "$Here\KamiTest\KamiTest.uproject"
if (-not $NoBuild) {
  "== build"
  & "$Engine\Engine\Build\BatchFiles\Build.bat" KamiTestEditor Win64 Development -Project="$Project" -WaitMutex -NoHotReloadFromIDE
  if ($LASTEXITCODE -ne 0) { throw "build failed ($LASTEXITCODE)" }
}
Remove-Item -Force -ErrorAction SilentlyContinue "$Here\render.go", "$Here\render.done", "$Here\seq_python.log"
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue "$Here\render"
"== editor"
$env:KAMI_PACKAGES = "$Here\packages"
$a = @("`"$Project`"", "-unattended", "-nosplash", "-nosound", "-log=seq.log", "-RenderOffscreen", "-ResX=1920", "-ResY=1080",
       "-ExecCmds=`"py $($Here -replace '\\','/')/seq_setup.py`"")
$p = Start-Process -PassThru -WindowStyle Hidden "$Engine\Engine\Binaries\Win64\UnrealEditor.exe" -ArgumentList $a
$log = "$Here\seq_answers.txt"; Set-Content $log ""
# The sequence lives by engine version, as seq_setup.py saves it (an older engine cannot load a newer one's assets).
$bv = Get-Content -Raw "$Engine\Engine\Build\Build.version" | ConvertFrom-Json
$SeqPath = "/Game/Kami/UE{0}{1}/NeonClock24" -f $bv.MajorVersion, $bv.MinorVersion
$k = 0
try {
  $up = $false
  for ($i = 0; $i -lt 300; $i++) { Start-Sleep 2; try { $c = New-Object Net.Sockets.TcpClient("127.0.0.1", $Port); $c.Close(); $up = $true; break } catch {} }
  if (-not $up) { throw "the MCP server never came up (see KamiTest\Saved\Logs\seq.log)" }
  for ($i = 0; $i -lt 150 -and -not ((Test-Path "$Here\seq_python.log") -and (Select-String -Quiet -Path "$Here\seq_python.log" -Pattern "^level ")); $i++) { Start-Sleep 2 }
  foreach ($line in Get-Content "$Here\seq_accept.jsonl") {
    if (-not $line.Trim()) { continue }
    $line = $line.Replace("/Game/Kami/NeonClock24", $SeqPath)
    $t0 = Get-Date
    $r = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$Port/mcp" -Method Post -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($line)) -TimeoutSec 900
    $text = [Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray())
    $m = $text | ConvertFrom-Json
    $img = @($m.result.content | ? { $_.type -eq "image" })
    $secs = ((Get-Date) - $t0).TotalSeconds
    if ($img.Count) {
      [IO.File]::WriteAllBytes(("{0}\seq_editor_{1}.png" -f $Here, $k), [Convert]::FromBase64String($img[0].data)); Add-Content $log ("seq_editor_{0}.png ({1:n1} s)" -f $k, $secs); $k++
    } else { Add-Content $log ("({0:n1} s) {1}" -f $secs, $text) }
  }
  "== $k editor captures; rendering with Movie Render Queue"
  Set-Content "$Here\render.go" "go"
  $deadline = (Get-Date).AddMinutes($RenderMinutes)
  while (-not (Test-Path "$Here\render.done") -and (Get-Date) -lt $deadline -and -not $p.HasExited) { Start-Sleep 5 }
  if (Test-Path "$Here\render.done") { "== render: " + (Get-Content "$Here\render.done") } else { "== render did not finish (see seq_python.log, KamiTest\Saved\Logs\seq.log)" }
} finally { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
$frames = @(Get-ChildItem "$Here\render\neon.*.png" -ErrorAction SilentlyContinue)
"== $($frames.Count) rendered frames"
$ff = if (Test-Path $Ffmpeg) { $Ffmpeg } else { (Get-Command ffmpeg -ErrorAction SilentlyContinue).Source }
if ($ff -and $frames.Count) {
  & $ff -y -loglevel error -framerate 30 -start_number 0 -i "$Here\render\neon.%05d.png" -c:v libx264 -pix_fmt yuv420p -crf 18 -movflags +faststart "$Here\neon_seq_mrq.mp4"
  if ($LASTEXITCODE -eq 0) { "== video: $Here\neon_seq_mrq.mp4 ({0:n1} s)" -f ($frames.Count / 30) }
}
