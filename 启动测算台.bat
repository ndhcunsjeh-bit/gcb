@echo off
setlocal
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$port=8765;" ^
  "function Test-AppPort { try { $client=[Net.Sockets.TcpClient]::new(); $client.Connect('127.0.0.1',$port); $ok=$client.Connected; $client.Close(); return $ok } catch { return $false } };" ^
  "$ready=Test-AppPort;" ^
  "if (-not $ready) { try { Start-Process -FilePath 'python' -ArgumentList \"-m http.server $port --bind 127.0.0.1\" -WorkingDirectory (Get-Location).Path -WindowStyle Hidden | Out-Null; for ($i=0; $i -lt 20; $i++) { Start-Sleep -Milliseconds 200; if (Test-AppPort) { $ready=$true; break } } } catch {} };" ^
  "if ($ready) { Start-Process ('http://127.0.0.1:' + $port + '/') } else { Start-Process (Join-Path (Get-Location).Path 'index.html') }"
