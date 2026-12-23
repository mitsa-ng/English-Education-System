#!/bin/sh
# 點兩下啟動考場，再到老師頁面載入考場包。
# shortcut: 需要先安裝 Node，之後可改成打包好的執行檔
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "這台電腦還沒安裝 Node。請到 https://nodejs.org/ 下載安裝（選 LTS 版），裝好後再點一次。"
  echo "按 Enter 關閉。"
  read -r _
  exit 1
fi
port=${PORT:-8080}
(sleep 1 && open "http://localhost:$port/teacher") &
node server.mjs "$@"
echo "考場已經停止。按 Enter 關閉。"
read -r _
