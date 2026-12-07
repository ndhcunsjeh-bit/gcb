$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $projectRoot

# 本地密钥文件（不提交到版本库），用于存放邀请码与管理员密码
$localConfigPath = Join-Path $projectRoot "shared_config.local.json"
if (-not (Test-Path $localConfigPath)) {
    Write-Host "未找到 shared_config.local.json，首次运行请先创建。" -ForegroundColor Yellow
    Write-Host "可复制 shared_config.example.json 并改名为 shared_config.local.json，" -ForegroundColor Yellow
    Write-Host "填写你自己的邀请码与管理员密码。" -ForegroundColor Yellow
    exit 1
}
$localConfig = Get-Content -Raw $localConfigPath | ConvertFrom-Json
if (-not $localConfig.invite_code -or -not $localConfig.admin_password) {
    Write-Host "shared_config.local.json 中缺少 invite_code 或 admin_password。" -ForegroundColor Red
    exit 1
}
$env:LOW_CARBON_INVITE_CODE = [string]$localConfig.invite_code
$env:LOW_CARBON_ADMIN_PASSWORD = [string]$localConfig.admin_password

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
    Write-Host ("邀请码：" + $localConfig.invite_code) -ForegroundColor Cyan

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
