# ── Build stage ──────────────────────────────────────────────────────
FROM node:26-alpine AS build
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY prisma ./prisma
RUN npx prisma generate

COPY . .
RUN npm run build

# ── Runtime stage ────────────────────────────────────────────────────
FROM node:26-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

# 僅帶生產依賴，並保留 pinned prisma CLI 避免每次啟動重下載
COPY package*.json ./
RUN npm ci --omit=dev && npm install --no-save prisma@6.19.3

COPY prisma ./prisma
RUN ./node_modules/.bin/prisma generate

COPY --from=build /app/dist ./dist

# 放最後面：每次發版都會變，放前面會讓上面的快取失效
ARG VERSION=0.1.0
ENV SOFTWARE_VERSION=$VERSION
EXPOSE 3000
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && node dist/main.js"]
