@echo off
chcp 65001 >nul
rem 點兩下啟動。再點一次會更新到最新版，資料會保留。
cd /d "%~dp0"

docker info >nul 2>&1
if errorlevel 1 (
  echo 請先安裝並開啟 Docker Desktop，等它顯示執行中再試一次。
  echo https://www.docker.com/products/docker-desktop/
  pause
  exit /b 1
)

echo 正在準備，第一次要下載檔案，可能要幾分鐘。
docker compose pull --quiet 2>nul
if errorlevel 1 echo 沒有下載到新版，改用電腦裡現有的版本。
docker compose up -d
if errorlevel 1 (
  echo.
  echo 啟動沒有成功。請把上面的訊息截圖，向提供這個工具的人求助。
  pause
  exit /b 1
)

echo.
echo 已經啟動。你的網址：http://localhost
echo 同一個 Wi-Fi 的學生請開 http:// 加上下面其中一個號碼：
ipconfig | findstr /c:"IPv4"
echo 電腦關機或睡眠時，學生會連不進來。
start "" http://localhost
pause
