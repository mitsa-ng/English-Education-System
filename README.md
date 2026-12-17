<img src="frontend/public/icons/icon.svg" alt="" width="96" height="96">

# 英語教師教室管理與學習輔助系統

為華語地區（台灣、香港、中國等地）英文教師打造的**開源、可自架**教室管理系統：班級、學生、作業、成績、公告、成效分析一站式管理，並內建 AI 作文批改（整合 [Project-EAT](https://github.com/mitsa-ng/Project-EAT)）。

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

## 核心特色

- **教室管理**：班級與邀請碼管理、學生檔案（含特殊需求註記）、作業派發與批改、加權成績簿與 CSV 匯出、班級公告與到期提醒。
- **教材管理**：老師在班級放講義、簡報、聽力音檔或影片連結，學生隨時查看與下載。
- **上傳考卷**：出題時上傳 Word、PDF、TXT 或照片，自動讀成題目再由老師確認；提供範例檔與可用的排版方式。
- **聽力與小組作業**：聽力作業附音檔線上播放；小組作業整組共用一份、評分一次全組收到。
- **大型考試**（側邊欄獨立頁面）：開放時間、作答時限、自動存檔與收卷、選擇題自動計分、題組文章、個別延長時間、題目順序打散、離開畫面次數、全班一次發還，最多 200 題，可複製到其他班級。
- **AI 作文批改**：學生提交文字或手寫掃描檔後，透過 Project-EAT 引擎（本地 Ollama LLM + OCR）自動標註拼字、文法、語意錯誤並產生標註 PDF，教師可編輯回饋後發還。
- **學習成效分析**：內建前後測成對 t 檢定（paired t-test）、Cohen's d 效應量與班級錯誤趨勢統計。
- **教師主權、聯邦式（Federated）架構**：每位教師自架一套實例，資料完全自持；學生端 PWA 可同時連結多位教師的站點。
- **一鍵自架**：`docker compose up -d` + `.env` 即完成全棧部署（Caddy 自動 HTTPS）。

## 使用者角色

| 角色 | 能做什麼 |
|------|----------|
| 教師（TEACHER） | 建班級、管理學生與邀請碼、派作業、批改（含 AI 分析）、加權成績簿、發公告、成效統計 |
| 助教（ASSISTANT） | 協助批改與登分（唯讀班級管理資料） |
| 學生（STUDENT） | 多站伺服器管理、以邀請碼加入班級、查看作業與提交作文、查看 AI 回饋與成績、閱讀公告與通知 |

## 開發狀態（M0 至 M7 完成，M8 收尾中）

| 里程碑 | 內容 | 狀態 |
|--------|------|------|
| M0 | 架構、OpenAPI 3.0 規格、Prisma 資料模型、Analyzer 契約 | 完成 |
| M1 | NestJS 骨架、JWT + Refresh Rotation、Discovery、Health、CI/CD | 完成 |
| M2 | 班級、邀請碼、學生檔案、RBAC | 完成 |
| M3 | 作業、提交、MinIO Presigned 附件上傳與下載 | 完成 |
| M4 | Project-EAT FastAPI Sidecar（OCR / LLM / 標註 PDF）與非同步分析佇列 | 完成 |
| M5 | 加權成績簿與 CSV 匯出、班級公告、通知、前後測成效統計 | 完成 |
| M6 | 教師端前端（儀表板、班級/學生、作業批改、AI 作文批改工作台、成績簿、公告與分析） | 完成 |
| M7 | 學生端前端 + PWA（多站管理、作業提交、AI 回饋檢視、成績與通知） | 完成 |
| M8 | 單元測試補齊、Caddy 安全強化、全棧 Docker 部署與維運指南 | 剩乾淨主機部署演練與 `v1.0.0` 發佈 |

完整路線圖見 [docs/milestones.md](docs/milestones.md)。

## 給老師：架設自己的站

每位老師一個站，學生在自己的 App 裡加入各個站。到 Releases 下載 `english-class.zip`，解壓縮後點兩下啟動檔即可，步驟見 [deploy/README.md](deploy/README.md)。不用改設定，密鑰會自動產生，每天自動備份。

想讓學生在家也能連、電腦不用開著，可以用免費雲端架站，步驟見 [deploy/FREE-CLOUD.md](deploy/FREE-CLOUD.md)（也能交給 AI 智能體照著做）。

## 從原始碼部署（開發者）

```bash
# 1. 複製環境變數範本並填入必要密鑰（JWT_SECRET、POSTGRES_PASSWORD 等）
cp .env.example .env
# 產生隨機密鑰範例：openssl rand -base64 48

# 2. 啟動全棧服務（Caddy + Frontend + Backend + PostgreSQL + MinIO + Analyzer + Ollama）
docker compose up -d

# 3. 首次啟動下載 Ollama 語言模型（以預設 phi3 為例）
docker compose exec ollama ollama pull phi3

# 4. 驗證服務健康狀態
curl http://localhost/v1/health
```

首次部署完成後，打開瀏覽器進入 `http://localhost`（或已設定的 `https://<DOMAIN>`）即可註冊第一位教師帳號。完整部署、備份還原與故障排除流程請參閱 [docs/admin-guide.md](docs/admin-guide.md)。

## 架構概覽

```text
瀏覽器 / PWA ── HTTPS ──▶ Caddy（自動 TLS、SPA 靜態檔、反向代理）
                            ├── /                 → Frontend（Vite + React）
                            ├── /v1/*, /docs*     → Backend（NestJS REST API）
                            └── /ees-attachments/* → MinIO（Presigned 附件儲存）

Backend（NestJS）
  ├── PostgreSQL 16（Prisma ORM，業務資料唯一真相來源）
  ├── MinIO（S3 相容，作業附件與標註 PDF）
  └── Analyzer Sidecar（FastAPI / Project-EAT，僅內部網路存取）
        └── Ollama（本地 LLM 推理）
```

## 本機開發與測試

```bash
# 後端檢查（backend/）
cd backend
npm ci
npm run prisma:validate
npm run lint
npm test
npm run build
npm run test:e2e   # 需啟動 Docker，自動建立測試用 PostgreSQL 容器

# 分析引擎測試（analyzer/）
cd analyzer
python3 -m pytest -q

# 前端檢查（frontend/）
cd frontend
npm ci
npm run gen:api
npx tsc --noEmit
npm run build
```

## 文件索引

| 文件 | 內容 |
|------|------|
| [docs/admin-guide.md](docs/admin-guide.md) | 系統管理員與教師自架部署、備份還原、升級與故障排除指南 |
| [docs/architecture.md](docs/architecture.md) | 系統架構、部署拓撲、安全決策 |
| [docs/openapi.yaml](docs/openapi.yaml) | REST API 規格（OpenAPI 3.0，可在 `/docs` Swagger UI 開啟） |
| [docs/data-model.md](docs/data-model.md) | 資料模型設計與狀態機 |
| [docs/analysis-service.md](docs/analysis-service.md) | 作文分析 sidecar（Project-EAT）介面契約 |
| [docs/milestones.md](docs/milestones.md) | 開發里程碑與驗收條件 |
| [backend/prisma/schema.prisma](backend/prisma/schema.prisma) | 資料庫 schema（Prisma） |

## 技術棧

NestJS（TypeScript）· Vite + React + PWA · PostgreSQL 16 + Prisma · MinIO · FastAPI sidecar（Python）· Ollama · Docker Compose + Caddy 2

## 授權與贊助支持

本專案以 [MIT License](LICENSE) 開源，所有教師與學校皆可免費自架使用。

如果這套系統對您的教學有幫助，歡迎透過以下管道贊助支持專案持續維護、文件翻譯與開發時間：

- **GitHub Sponsors**：見 [.github/FUNDING.yml](.github/FUNDING.yml)（於專案上線後填入正式贊助帳號）
- **Open Collective**：見 [.github/FUNDING.yml](.github/FUNDING.yml)（收支透明，專款用於伺服器測試與社群維護）

## 致謝

作文批改核心引擎來自競賽專題 [Project-EAT](https://github.com/mitsa-ng/Project-EAT)（AI English Essay Annotation Tool）。
