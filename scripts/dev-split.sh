#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FRONTEND_DIR="$ROOT_DIR/frontend"

cleanup() {
  echo ""
  echo "正在停止教師端與學生端開發伺服器..."
  kill "${TEACHER_PID:-}" "${STUDENT_PID:-}" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

if command -v adb >/dev/null 2>&1; then
  if adb get-state >/dev/null 2>&1; then
    adb reverse tcp:5174 tcp:5174 >/dev/null 2>&1 || true
    adb reverse tcp:3100 tcp:3100 >/dev/null 2>&1 || true
    echo "[adb] 已轉發埠號 5174 (學生端) 與 3100 (後端) 至 Android 裝置"
  fi
fi

echo "啟動教師端前端 (localhost:5173)"
(cd "$FRONTEND_DIR" && npm run dev:teacher) &
TEACHER_PID=$!

echo "啟動學生端前端 (127.0.0.1:5174)"
(cd "$FRONTEND_DIR" && npm run dev:student) &
STUDENT_PID=$!

echo ""
echo "=========================================="
echo "  教師端：localhost:5173"
echo "  學生端：127.0.0.1:5174 (Cookie 獨立隔離)"
echo "  按 Ctrl+C 同時停止兩端"
echo "=========================================="

wait
