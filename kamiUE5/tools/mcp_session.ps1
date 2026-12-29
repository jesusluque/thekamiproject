# Starts the test project headless (-game -nullrhi, or with the GPU when -Render), sends each JSON-RPC line of
# $Requests to its MCP server, prints the answers, and stops it.
param([string]$Engine = "C:\Program Files\Epic Games\UE_5.8", [string]$Project = "C:\Users\jesus\kami-unreal\KamiTest58\KamiTest.uproject",
      [string]$Requests = "C:\Users\jesus\kami-unreal\mcp_requests.jsonl", [switch]$Render, [int]$Port = 8792)
$env:KAMI_PACKAGES = "C:\Users\jesus\kami-unreal\packages"
$args = @($Project, "-game", "-nosound", "-unattended", "-log=mcpgame.log", "-LogCmds=LogKamiTwin Verbose", "-windowed", "-resx=640", "-resy=360")
if (-not $Render) { $args += "-nullrhi" } else { $args += "-RenderOffscreen" }
$p = Start-Process -PassThru -WindowStyle Hidden "$Engine\Engine\Binaries\Win64\UnrealEditor.exe" -ArgumentList $args
try {
  $up = $false
  for ($i = 0; $i -lt 90; $i++) { Start-Sleep 2; try { $c = New-Object Net.Sockets.TcpClient("127.0.0.1", $Port); $c.Close(); $up = $true; break } catch {} }
  if (-not $up) { "server never came up"; return }
  foreach ($line in Get-Content $Requests) {
    if (-not $line.Trim()) { continue }
    $t0 = Get-Date
    try {
      $r = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$Port/mcp" -Method Post -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($line)) -TimeoutSec 300
      $text = [Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray())
    } catch { $text = "HTTP failure: $_" }
    "<< " + $line.Substring(0, [Math]::Min(160, $line.Length))
    ">> ({0:n1} s) {1}" -f ((Get-Date) - $t0).TotalSeconds, $text
  }
} finally { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
