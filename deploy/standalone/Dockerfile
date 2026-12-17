# 單一容器版：網頁、API、讀檔與 AI 批改放在一起，給只能跑一個服務的免費雲端用。
# 資料庫與檔案放外部（例如 Supabase）。沒有裝文字辨識（記憶體不夠），照片交給老師連結的 AI 服務讀。
# 建置：docker build -f deploy/standalone/Dockerfile .

FROM node:26-slim AS web
WORKDIR /app
COPY frontend/package*.json ./
RUN npm ci
COPY frontend ./
RUN npm run build

FROM node:26-slim AS api
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY backend/package*.json ./
RUN npm ci
COPY backend ./
RUN npx prisma generate && npm run build \
 && npm prune --omit=dev && npm install --no-save prisma@6.19.3 && npx prisma generate

FROM python:3.13-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl libatomic1 postgresql-client && rm -rf /var/lib/apt/lists/*
COPY analyzer/requirements.txt /tmp/requirements.txt
RUN grep -vE '^(rapidocr|pytest|httpx|#)' /tmp/requirements.txt | pip install --no-cache-dir -r /dev/stdin
COPY --from=node:26-slim /usr/local/bin/node /usr/local/bin/node
COPY --from=api /app/node_modules ./node_modules
COPY --from=api /app/dist ./dist
COPY --from=api /app/package.json ./
COPY --from=api /app/prisma ./prisma
COPY --from=web /app/dist ./web
COPY analyzer/app /analyzer/app
COPY deploy/standalone/start.sh /start.sh
# 缺系統函式庫時在建置階段就失敗
RUN node --version && pg_dump --version && cd /analyzer && ANALYZER_INTERNAL_TOKEN=x python -c 'import app.main'

ENV NODE_ENV=production PORT=3000 WEB_ROOT=/app/web MINIO_UPLOAD_URL=/ COOKIE_SECURE=true BCRYPT_ROUNDS=10 \
    ANALYZER_URL=http://127.0.0.1:8000
# 放最後面：每次發版都會變，放前面會讓上面的快取失效
ARG VERSION=0.1.0
ENV SOFTWARE_VERSION=$VERSION
EXPOSE 3000
CMD ["sh", "/start.sh"]
