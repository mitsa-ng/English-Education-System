#!/bin/sh
set -e
: "${DATABASE_URL:?請填 DATABASE_URL（Supabase 的 Session pooler 連線字串）}"
: "${MINIO_ENDPOINT:?請填 MINIO_ENDPOINT（Supabase Storage 的 S3 Endpoint）}"

case "$DATABASE_URL" in
  *'[YOUR-'*) echo "DATABASE_URL 裡的 [YOUR-DATABASE-PASSWORD] 還沒換成資料庫密碼。" >&2; exit 1 ;;
  *.supabase.co:* | *:6543/*) echo "DATABASE_URL 要用 Supabase 的 Session pooler 連線字串（主機有 pooler、連接埠 5432）。" >&2; exit 1 ;;
esac

# schema=ees：Supabase 會把 public 裡的表公開成 API，資料要放在別的 schema
# connection_limit：免費連線池只有 15 條，Prisma 會依主機 CPU 數開太多
add() { case "$DATABASE_URL" in *"$1="*) ;; *\?*) DATABASE_URL="$DATABASE_URL&$1=$2" ;; *) DATABASE_URL="$DATABASE_URL?$1=$2" ;; esac; }
add schema ees
add connection_limit 5
export DATABASE_URL

ANALYZER_INTERNAL_TOKEN=$(od -An -v -N32 -tx1 /dev/urandom | tr -d ' \n')
export ANALYZER_INTERNAL_TOKEN

./node_modules/.bin/prisma migrate deploy

# 讀檔服務掛掉時自己重開，不影響網站。MALLOC_*：讀完大照片就把記憶體還回去，主機只有 512 MB
(cd /analyzer && export MALLOC_ARENA_MAX=2 MALLOC_TRIM_THRESHOLD_=131072 && while true; do uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1 || true; sleep 3; done) &

exec node dist/main.js
