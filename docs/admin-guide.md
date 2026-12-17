# 自架部署與維運指南（Admin Guide）

> 一般老師請用免設定的安裝包，見 [deploy/README.md](../deploy/README.md)。本文是從原始碼部署的進階說明。

本指南適用於在乾淨的 Linux / macOS 伺服器上部署「英語教師教室管理與學習輔助系統」，涵蓋首次安裝、HTTPS 設定、資料備份還原、版本升級與常見故障排除。

## 1. 系統需求

| 項目 | 最低建議（不含本地 LLM） | 建議配置（含本地 Ollama LLM） |
|------|--------------------------|-------------------------------|
| CPU | 2 vCPU | 4+ vCPU（有 GPU 更佳） |
| 記憶體 | 2 GB RAM | 8 GB+ RAM（依 Ollama 模型大小） |
| 硬碟 | 20 GB | 40 GB+（含模型與學生附件） |
| 軟體 | Docker 24+、Docker Compose v2 | 同左 |
| 網路 | 開放 TCP 80 / 443（正式網域） | 同左 |

> 若伺服器沒有足夠記憶體跑本地 Ollama，可移除 `docker-compose.yml` 的 `ollama` 服務，並將 `.env` 的 `OLLAMA_URL` 指向外部 Ollama 主機。

---

## 2. 乾淨主機首次部署

### 步驟 1：取得專案原始碼

```bash
git clone <repository-url> english-education-system
cd english-education-system
```

### 步驟 2：建立 `.env` 並產生密鑰

```bash
cp .env.example .env
```

編輯 `.env`，至少修改以下項目：

```bash
# 產生強隨機密鑰
openssl rand -base64 48   # 填入 JWT_SECRET
openssl rand -hex 24      # 填入 POSTGRES_PASSWORD
openssl rand -hex 24      # 填入 MINIO_SECRET_KEY
openssl rand -hex 32      # 填入 ANALYZER_INTERNAL_TOKEN
```

若要啟用自動 HTTPS，請先將網域的 DNS `A` / `AAAA` 紀錄指向伺服器 IP，並設定：

```env
DOMAIN=class.example.com
COOKIE_SECURE=true
SERVER_NAME=王老師的英文教室
TEACHER_NAME=王小明
SCHOOL=範例高中
```

若僅在區網或本機 HTTP 測試，保留預設即可：

```env
DOMAIN=:80
COOKIE_SECURE=false
```

### 步驟 3：啟動全棧服務

```bash
docker compose up -d --build
```

此指令會依序啟動：
1. `postgres`（PostgreSQL 16 資料庫）
2. `minio`（S3 相容物件儲存）
3. `ollama`（本地 LLM 推理）
4. `analyzer`（Project-EAT FastAPI sidecar，僅內部網路存取）
5. `backend`（NestJS API，啟動時自動執行 `npx prisma migrate deploy`）
6. `caddy`（前端靜態檔 + 反向代理 + 自動 HTTPS）

### 步驟 4：下載 Ollama 模型（首次部署）

```bash
docker compose exec ollama ollama pull phi3
```

（若 `.env` 改用其他模型如 `llama3.2`，請將 `phi3` 替換為對應模型名稱。）

### 步驟 5：驗證部署

```bash
# 確認所有容器為 running / healthy
docker compose ps

# 檢查後端健康狀態
curl -fsS http://localhost/v1/health

# 檢查 Discovery 端點
curl -fsS http://localhost/v1/discovery
```

開啟瀏覽器前往 `https://<DOMAIN>`（或 `http://localhost`），註冊教師帳號即可開始建班級與派發作業。

---

## 3. 備份與還原

系統所有持久化資料集中在兩個 Docker Volume：
- `pgdata`：PostgreSQL 資料庫（帳號、班級、作業、提交、成績、分析結果）
- `miniodata`：MinIO 附件儲存（學生上傳檔案、AI 標註 PDF）

建議透過 `cron` 每日定時備份並同步到異地儲存。

### 3.1 PostgreSQL 備份

```bash
mkdir -p backups
docker compose exec -T postgres pg_dump -U postgres -d ees --format=custom \
  > "backups/ees-db-$(date +%Y%m%d-%H%M%S).dump"
```

### 3.2 PostgreSQL 還原

```bash
# 先停止 backend 避免寫入衝突
docker compose stop backend

# 還原指定的備份檔
cat backups/ees-db-YYYYMMDD-HHMMSS.dump | \
  docker compose exec -T postgres pg_restore -U postgres -d ees --clean --if-exists

# 重新啟動 backend
docker compose start backend
```

### 3.3 MinIO 附件備份

方法 A（封存整個 volume，最簡單且不需額外工具）：

```bash
docker run --rm \
  -v english-education-system_miniodata:/data:ro \
  -v "$(pwd)/backups:/backup" \
  alpine tar czf "/backup/minio-$(date +%Y%m%d-%H%M%S).tar.gz" -C /data .
```

方法 B（使用 MinIO Client `mc` 增量同步到遠端 S3 / 本地目錄）：

```bash
mc alias set local http://localhost:9000 "$MINIO_ACCESS_KEY" "$MINIO_SECRET_KEY"
mc mirror local/ees-attachments ./backups/minio-files/
```

### 3.4 MinIO 附件還原

```bash
docker compose stop minio
docker run --rm \
  -v english-education-system_miniodata:/data \
  -v "$(pwd)/backups:/backup:ro" \
  alpine sh -c "rm -rf /data/* && tar xzf /backup/minio-YYYYMMDD-HHMMSS.tar.gz -C /data"
docker compose start minio
```

---

## 4. 版本升級流程

```bash
# 1. 先做資料庫備份（務必執行）
docker compose exec -T postgres pg_dump -U postgres -d ees --format=custom \
  > "backups/pre-upgrade-$(date +%Y%m%d-%H%M%S).dump"

# 2. 拉取最新版本
git pull origin main

# 3. 比對 .env.example 是否有新增環境變數
diff -u .env.example .env || true

# 4. 重建並重啟服務（backend 啟動時會自動執行 Prisma migration）
docker compose up -d --build

# 5. 檢查容器狀態與健康端點
docker compose ps
curl -fsS http://localhost/v1/health
```

---

## 5. 常見故障排除

### 5.1 `backend` 啟動失敗：`環境變數驗證失敗`

- **原因**：`.env` 缺少 `JWT_SECRET` 或長度不足 32 字元，或 `DATABASE_URL` 格式錯誤。
- **解法**：執行 `docker compose logs backend` 查看具體缺漏欄位，補齊 `.env` 後執行 `docker compose up -d backend`。

### 5.2 AI 作文分析回報 `ANALYSIS_ENGINE_UNAVAILABLE`

- **原因**：Ollama 尚未下載指定模型，或 `analyzer` 無法連到 `OLLAMA_URL`。
- **解法**：
  1. 確認模型已下載：`docker compose exec ollama ollama list`
  2. 檢查 analyzer 日誌：`docker compose logs analyzer`
  3. 確認 `.env` 的 `ANALYZER_INTERNAL_TOKEN` 在 `backend` 與 `analyzer` 一致。

### 5.3 登入後重新整理頁面就登出

- **原因**：使用 HTTP（非 HTTPS）存取時，若 `.env` 的 `COOKIE_SECURE=true`，瀏覽器會拒絕儲存 `Secure` refresh cookie。
- **解法**：
  - 正式環境：確認 `DOMAIN` 已設定為真實網域並透過 `https://` 存取，保留 `COOKIE_SECURE=true`。
  - 本機/區網 HTTP 測試：將 `.env` 改為 `COOKIE_SECURE=false`，再重啟 `docker compose up -d backend`。

### 5.4 Caddy 無法取得 HTTPS 憑證

- **原因**：TCP 80 與 443 未對外開放，或 DNS 尚未生效。
- **解法**：
  1. 檢查防火牆是否放行 80/443。
  2. 確認 `dig +short <DOMAIN>` 回傳伺服器公網 IP。
  3. 查看憑證申請日誌：`docker compose logs caddy`。

### 5.5 附件上傳或下載失敗

- **原因**：MinIO 尚未就緒或 bucket 權限問題。
- **解法**：執行 `docker compose logs minio backend`，確認 `minio` 為 `healthy` 且 `Caddyfile` 包含 `/ees-attachments/*` 反向代理規則。
