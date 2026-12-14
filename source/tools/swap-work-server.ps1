param([string]$Build)
$app = (Split-Path -Parent $PSScriptRoot)
$old = [int](Get-Content "$app\work\server-w.pid")
$cim = Get-CimInstance Win32_Process -Filter "ProcessId=$old" -ErrorAction SilentlyContinue
if ($cim -and $cim.CommandLine -match 'serve-output\.mjs' -and $cim.CommandLine -match '50910') { Stop-Process -Id $old; "stopped old PID $old" } else { "old PID $old is not my server: $($cim.CommandLine)" }
Start-Sleep -Seconds 1
$p = Start-Process -FilePath (Get-Command node).Source -ArgumentList @("`"$app\tools\serve-output.mjs`"", '--output', "`"$app\out\$Build\.vercel\output`"", '--port', '50910', '--insecure-context-shim', '--local-dir', "`"$app\local`"") -WindowStyle Hidden -PassThru -RedirectStandardOutput "$app\work\server-w.out.txt" -RedirectStandardError "$app\work\server-w.err.txt"
Set-Content -Path "$app\work\server-w.pid" -Value $p.Id
Start-Sleep -Seconds 2
"new PID $($p.Id) on $Build"
