@echo off
chcp 65001 >nul
rem 點兩下啟動考場。
rem shortcut: 需要先安裝 Node，之後可改成打包好的執行檔
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo 這台電腦還沒安裝 Node。請到 https://nodejs.org/ 下載安裝（選 LTS 版），裝好後再點一次。
  pause
  exit /b 1
)

rem 考場會自己找空的連接埠，再打開老師頁面
set OPEN_BROWSER=1
node server.mjs %*
echo 考場已經停止。
pause
