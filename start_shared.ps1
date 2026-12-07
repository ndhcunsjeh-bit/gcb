$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $projectRoot

$port = 8765

function Test-AppPort {
    try {
        $client = [Net.Sockets.TcpClient]::new()
        $client.Connect("127.0.0.1", $port)
        $connected = $client.Connected
        $client.Close()
        return $connected
    }
    catch {
        return $false
    }
}

$ready = Test-AppPort
if (-not $ready) {
    try {
        Start-Process `
            -FilePath "python" `
            -ArgumentList "shared_server.py" `
            -WorkingDirectory $projectRoot `
            -WindowStyle Hidden | Out-Null

        for ($attempt = 0; $attempt -lt 25; $attempt++) {
            Start-Sleep -Milliseconds 200
            if (Test-AppPort) {
                $ready = $true
                break
            }
        }
    }
    catch {
        Write-Host "无法启动共享服务：$($_.Exception.Message)" -ForegroundColor Red
        exit 1
    }
}

if (-not $ready) {
    Write-Host "共享服务启动超时。" -ForegroundColor Red
    exit 1
}

try {
    $config = Get-Content -Raw (Join-Path $projectRoot "shared_config.json") |
        ConvertFrom-Json
    Write-Host ("邀请码：" + $config.invite_code) -ForegroundColor Cyan

    $ipAddress = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object {
            $_.IPAddress -notlike "127.*" -and
            $_.IPAddress -notlike "169.254.*"
        } |
        Select-Object -First 1 -ExpandProperty IPAddress

    if (-not $ipAddress) {
        $ipAddress = [Net.Dns]::GetHostAddresses([Net.Dns]::GetHostName()) |
            Where-Object {
                $_.AddressFamily -eq [Net.Sockets.AddressFamily]::InterNetwork -and
                $_.IPAddressToString -notlike "127.*" -and
                $_.IPAddressToString -notlike "169.254.*"
            } |
            Select-Object -First 1 -ExpandProperty IPAddressToString
    }

    if ($ipAddress) {
        Write-Host ("局域网访问：http://" + $ipAddress + ":" + $port + "/") `
            -ForegroundColor Green
    }
}
catch {
    Write-Host "共享服务已启动。"
}
