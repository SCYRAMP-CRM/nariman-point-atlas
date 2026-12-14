# Start (or replace) the ONE local server for a combined/work build, loopback only, by exact PID.
# The build is served FROZEN: the local-only overlay (Features list, helper script) is taken from a snapshot of local\ made the FIRST time the build is served (work\local-<Build>), so editing local\ never changes a served build.
#   powershell -File tools\serve-local.ps1 -Build L01 [-Port 50900]
param([string]$Build, [int]$Port = 50900)
$app = Split-Path -Parent $PSScriptRoot
$pidFile = "$app\work\server-$Port.pid"
$snap = "$app\work\local-$Build"
if (-not (Test-Path $snap)) { Copy-Item -Recurse -Path "$app\local" -Destination $snap }
function Stop-Mine([int]$ProcId, [int]$P) {
  $cim = Get-CimInstance Win32_Process -Filter "ProcessId=$ProcId" -ErrorAction SilentlyContinue
  if ($cim -and $cim.CommandLine -match 'serve-output\.mjs' -and $cim.CommandLine -match "--port`"?\s+`"?$P") { Stop-Process -Id $ProcId; "stopped PID $ProcId (port $P)" } else { "PID $ProcId is not my server on port ${P}: nothing stopped" }
}
$listener = Get-NetTCPConnection -State Listen -LocalPort $Port -LocalAddress 127.0.0.1 -ErrorAction SilentlyContinue | Select-Object -First 1
if ($listener) { Stop-Mine $listener.OwningProcess $Port; Start-Sleep -Seconds 1 }
$p = Start-Process -FilePath (Get-Command node).Source -ArgumentList @("`"$app\tools\serve-output.mjs`"", '--output', "`"$app\out\$Build\.vercel\output`"", '--port', "$Port", '--insecure-context-shim', '--local-dir', "`"$snap`"", '--state-dir', "`"$app\work\state-$Port`"") -WindowStyle Hidden -PassThru -RedirectStandardOutput "$app\work\server-$Port.out.txt" -RedirectStandardError "$app\work\server-$Port.err.txt"
Set-Content -Path $pidFile -Value $p.Id
Start-Sleep -Seconds 2
"server PID $($p.Id) on 127.0.0.1:$Port serving $Build"
Get-NetTCPConnection -State Listen -LocalPort $Port | Select-Object LocalAddress, LocalPort, OwningProcess | Format-Table -HideTableHeaders | Out-String
