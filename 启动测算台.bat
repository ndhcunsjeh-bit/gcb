@echo off
setlocal
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start_shared.ps1"
if errorlevel 1 (
  echo.
  echo 启动失败，请检查是否已安装 Python。
  pause
  exit /b 1
)
start "" "http://127.0.0.1:8765/"
echo.
echo 页面已打开。关闭本窗口不会停止共享服务。
timeout /t 8 >nul
exit /b 0
