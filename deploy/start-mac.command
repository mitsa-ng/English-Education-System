#!/bin/sh
# 點兩下啟動。再點一次會更新到最新版，資料會保留。
cd "$(dirname "$0")" || exit 1
fail() { echo; echo "$1"; echo "按 Enter 關閉。"; read -r _; exit 1; }

docker info >/dev/null 2>&1 || fail "請先安裝並開啟 Docker Desktop（https://www.docker.com/products/docker-desktop/），等它顯示執行中再試一次。"
echo "正在準備，第一次要下載檔案，可能要幾分鐘。"
docker compose pull --quiet 2>/dev/null || echo "沒有下載到新版，改用電腦裡現有的版本。"
docker compose up -d || fail "啟動沒有成功。請把上面的訊息截圖，向提供這個工具的人求助。"

port=$(docker compose port web 80 | sed 's/.*://')
[ "$port" = 80 ] && suffix="" || suffix=":$port"
ip=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null)
echo
echo "已經啟動。你的網址：http://localhost$suffix"
[ -n "$ip" ] && echo "同一個 Wi-Fi 的學生請開：http://$ip$suffix"
echo "電腦關機或睡眠時，學生會連不進來。"
open "http://localhost$suffix"
echo "按 Enter 關閉這個視窗，網站會繼續執行。"
read -r _
