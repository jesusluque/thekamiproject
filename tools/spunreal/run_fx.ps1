# The plugin's light and emulator_framebuffer effects on a Windows machine with Unreal Engine: build the test project
# (unless -NoBuild), play fx_probe.jsonl through the MCP server with the GPU, write each picture as fx_<n>.png and
# every answer in full to fx_answers.txt. Run from the unpacked bundle folder. Installs nothing.
#   powershell -ExecutionPolicy Bypass -File run_fx.ps1 [-Engine "C:\Program Files\Epic Games\UE_5.8"] [-NoBuild]
param([string]$Engine = "C:\Program Files\Epic Games\UE_5.8", [int]$Port = 8792, [switch]$NoBuild, [string]$Jsonl = "fx_probe.jsonl")
$ErrorActionPreference = "Stop"; $Here = $PSScriptRoot
$Project = "$Here\KamiTest\KamiTest.uproject"
if (-not $NoBuild) {
  "== build"
  & "$Engine\Engine\Build\BatchFiles\Build.bat" KamiTestEditor Win64 Development -Project="$Project" -WaitMutex -NoHotReloadFromIDE
  if ($LASTEXITCODE -ne 0) { throw "build failed ($LASTEXITCODE)" }
}
"== run"
$env:KAMI_PACKAGES = "$Here\packages"
$a = @("`"$Project`"", "-game", "-nosound", "-unattended", "-log=fx.log", "-windowed", "-resx=640", "-resy=360", "-RenderOffscreen")
$p = Start-Process -PassThru -WindowStyle Hidden "$Engine\Engine\Binaries\Win64\UnrealEditor.exe" -ArgumentList $a
$log = "$Here\fx_answers.txt"; Set-Content $log ""
$k = 0
try {
  $up = $false
  for ($i = 0; $i -lt 120; $i++) { Start-Sleep 2; try { $c = New-Object Net.Sockets.TcpClient("127.0.0.1", $Port); $c.Close(); $up = $true; break } catch {} }
  if (-not $up) { throw "the MCP server never came up (see KamiTest\Saved\Logs\fx.log)" }
  foreach ($line in Get-Content "$Here\$Jsonl") {
    if (-not $line.Trim()) { continue }
    $t0 = Get-Date
    $r = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$Port/mcp" -Method Post -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($line)) -TimeoutSec 600
    $text = [Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray())
    $m = $text | ConvertFrom-Json
    $img = @($m.result.content | ? { $_.type -eq "image" })
    Add-Content $log ("> " + $line + "   ({0:n1} s)" -f ((Get-Date) - $t0).TotalSeconds)
    if ($img.Count) {
      [IO.File]::WriteAllBytes(("{0}\fx_{1}.png" -f $Here, $k), [Convert]::FromBase64String($img[0].data)); Add-Content $log "fx_$k.png"; "fx_$k.png"; $k++
      foreach ($t in @($m.result.content | ? { $_.type -eq "text" })) { Add-Content $log $t.text }
    } else { Add-Content $log $text }
  }
} finally { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
"== $k pictures; answers in $log; engine log KamiTest\Saved\Logs\fx.log"
