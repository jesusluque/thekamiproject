param([string]$Body, [int]$Port = 8792)
$r = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$Port/mcp" -Method Post -ContentType 'application/json' -Body ([System.Text.Encoding]::UTF8.GetBytes($Body)) -TimeoutSec 120
[System.Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray())
