<img src="frontend/public/icons/icon.svg" alt="" width="96" height="96">

# 英語教師教室管理與學習輔助系統

為華語地區（台灣、香港、中國等地）英文教師打造的**開源、可自架**教室管理系統：班級、學生、作業、成績、公告、成效分析一站式管理，並內建 AI 作文批改（整合 [Project-EAT](https://github.com/mitsa-ng/Project-EAT)）。

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

**先看看：**[專案介紹網頁](https://mitsa-ng.github.io/English-Education-System/) · [介面](#介面) · [案例示例](#案例示例) · [範例檔](#範例檔)<br>
**我是老師：**[用免費雲端架站](#用免費雲端架站) · [交給 AI 智能體幫我架](#交給-ai-智能體) · [用自己的電腦架站](deploy/README.md)<br>
**我是開發者：**[從原始碼部署](#從原始碼部署開發者) · [架構](#架構概覽)

## 介面

以下都是系統的實際畫面。班級、人名和成績是為了示範編的。

![教師首頁：班級、學生、作業與待批改數量](docs/images/dashboard.webp)

| 大型考試：誰還沒考、誰交卷了 | 成績簿：依比重自動算總分 |
|---|---|
| ![大型考試頁](docs/images/exams.webp) | ![成績簿](docs/images/gradebook.webp) |

學生用手機就能考試、看成績和評語：

<p>
  <img src="docs/images/phone-exam-rules.webp" alt="手機上的考試說明" width="30%">
  <img src="docs/images/phone-exam.webp" alt="手機上的作答畫面" width="30%">
  <img src="docs/images/phone-feedback.webp" alt="手機上的批改結果與評語" width="30%">
</p>

## 案例示例

用虛構的「八年三班」示範。

### 段考：Word 考卷變成線上考試

1. 在「大型考試」按「新增考試」，上傳 Word 檔。系統讀出題目、選項、答案和配分，老師對照原檔檢查。
2. 設定開放時間和 45 分鐘作答時間，發布給全班。閱讀較慢的學生，用「個別延長時間」多給 20 分鐘。
3. 收卷後選擇題自動計分，老師只改問答題，再一次發還全班。

<img src="docs/images/exam-form.webp" alt="上傳 Word 考卷後，逐題列出選項數、答案和配分" width="60%">

### 作文：先讓 AI 圈出錯誤，老師專心寫評語

1. 在「批改工作區」選一位學生，按「執行 AI 分析」。錯誤會標在原文上，旁邊逐條列出建議。
2. 老師對照原文檢查。AI 會漏掉，也會看錯，分數由老師決定。
3. 寫好評語，按「發還給學生」。

![批改工作區：左邊是作文，右邊是評分與 AI 列出的錯誤](docs/images/grading.webp)

### 公告：說一句話，AI 寫好放進表單

1. 在「AI 助教」說要公告什麼，例如考試範圍、時間和要帶的東西。不滿意就繼續說要怎麼改。
2. 按「放進『公告』」，標題和內容會填好在公告表單裡。作業、考試、教材說明和評語也能這樣用。
3. 老師檢查、修改，再自己按發布。AI 出的題目一定要自己檢查，尤其是答案和配分。

![AI 助教對話，回覆上方有「放進公告」按鈕](docs/images/ai-chat.webp)

上面兩個 AI 案例要先在「AI 服務設定」連結一個 AI 服務。不連結也能出題、考試、自動計分和登記成績。

## 範例檔

題目加題號，選項寫 (A) (B)，答案和配分各寫一行，上傳後就能讀成題目：

```text
1. She ____ to school by bus every day.
(A) go (B) goes (C) going (D) gone
答案: B
配分: 10
```

每種類型都有一份可以直接上傳的範例：

| 類型 | Word | 文字檔 |
|---|---|---|
| 大型考試 | [下載](https://github.com/mitsa-ng/English-Education-System/raw/main/frontend/public/templates/exam-sample.docx) | [下載](https://github.com/mitsa-ng/English-Education-System/raw/main/frontend/public/templates/exam-sample.txt) |
| 英文作文 | [下載](https://github.com/mitsa-ng/English-Education-System/raw/main/frontend/public/templates/essay-sample.docx) | [下載](https://github.com/mitsa-ng/English-Education-System/raw/main/frontend/public/templates/essay-sample.txt) |
| 選擇題 | [下載](https://github.com/mitsa-ng/English-Education-System/raw/main/frontend/public/templates/multiple_choice-sample.docx) | [下載](https://github.com/mitsa-ng/English-Education-System/raw/main/frontend/public/templates/multiple_choice-sample.txt) |
| 閱讀素養題 | [下載](https://github.com/mitsa-ng/English-Education-System/raw/main/frontend/public/templates/reading-sample.docx) | [下載](https://github.com/mitsa-ng/English-Education-System/raw/main/frontend/public/templates/reading-sample.txt) |
| 聽力作業 | [下載](https://github.com/mitsa-ng/English-Education-System/raw/main/frontend/public/templates/listening-sample.docx) | [下載](https://github.com/mitsa-ng/English-Education-System/raw/main/frontend/public/templates/listening-sample.txt) |
| 語意題 | [下載](https://github.com/mitsa-ng/English-Education-System/raw/main/frontend/public/templates/semantic-sample.docx) | [下載](https://github.com/mitsa-ng/English-Education-System/raw/main/frontend/public/templates/semantic-sample.txt) |
| 語用題 | [下載](https://github.com/mitsa-ng/English-Education-System/raw/main/frontend/public/templates/pragmatic-sample.docx) | [下載](https://github.com/mitsa-ng/English-Education-System/raw/main/frontend/public/templates/pragmatic-sample.txt) |
| 一般作業 | [下載](https://github.com/mitsa-ng/English-Education-System/raw/main/frontend/public/templates/general-sample.docx) | [下載](https://github.com/mitsa-ng/English-Education-System/raw/main/frontend/public/templates/general-sample.txt) |

## 用免費雲端架站

架好後，你會有一個自己的網址。學生在家就能連，你的電腦不用開著，也不用寫程式。

網站放在 Render，學生資料和檔案放在 Supabase。兩邊都用你自己的帳號，資料只有你管得到。

### 開始前先知道

- 兩邊都選免費方案。**不要綁信用卡**：沒綁卡，用完免費額度只會暫停；綁了卡，超過的流量會收費。
- **不要用來辦正式考試。** 免費主機比較慢，40 人同時登入，最慢的要等約 30 秒。
- 在電腦教室考正式考試，可以改用[電腦教室考場](exam-room/README.md)：學生只連老師的電腦，考完再把答卷匯入雲端。
- 15 分鐘沒人用，網站會休眠，下一個人打開要等約 1 分鐘。
- 大約一週沒人用，資料庫會暫停。寒暑假後要到 Supabase 的專案畫面按恢復（Restore）。
- 上傳照片或掃描檔出題時，要先連結 AI 服務，照片會送到那個服務讀。不想送出去，可以用[照片轉文字工具](https://mitsa-ng.github.io/English-Education-System/photo-to-text/)在自己的電腦上讀。學生交的照片不會自動辨識，要老師打開來看。

請用電腦操作。Supabase 和 Render 的畫面是英文，下面的粗體字就是要找的按鈕。如果瀏覽器自動翻譯成中文，請先關掉翻譯。

### 步驟 1：在 Supabase 建立資料庫

1. 打開 [supabase.com](https://supabase.com)，註冊並登入。
2. 如果畫面要你先建立組織（organization），名稱隨意填，方案選 **Free**，按 **Create organization**。
3. 按 **New project**，依下表填寫：

   | 欄位 | 怎麼填 |
   |---|---|
   | **Project name** | `english-class` |
   | **Database password** | 自己想一組 16 個字以上的密碼，**只用英文字母和數字**。先記在安全的地方，步驟 3 會用到 |
   | **Region** | 按 **Need a specific region?**，選 **Southeast Asia (Singapore)** |
   | **Enable Data API** | 取消勾選 |
   | 其他欄位，例如 **GitHub** | 不用管 |

4. 按 **Create new project**，等幾分鐘。如果一直顯示 Coming up，重新整理頁面。

### 步驟 2：打開 Render 的部署表單

1. 打開 [render.com](https://render.com)，註冊並登入。如果一定要信用卡才能繼續，就不要填，改成[用自己的電腦架站](deploy/README.md)。
2. 按下面的按鈕：

   [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/mitsa-ng/English-Education-System)

3. **Blueprint Name** 填 `english-class`，**Branch** 和 **Blueprint Path** 不用改。
4. 往下會看到五個空格。**先不要按部署，也不要關掉這個分頁。**

### 步驟 3：把五個值從 Supabase 貼到 Render

再開一個分頁回到 Supabase，一次複製一個，貼到 Render 對應的空格。點到別的地方後，貼好的內容會變成圓點，這是正常的。

**第一個值：資料庫**

1. 在 Supabase 的專案畫面，按上方的 **Connect**，選 **Direct**，再把下方的 **Connection Method** 改成 **Session pooler**。
2. 複製 `postgresql://` 開頭的那一整行，貼到 Render 的 `DATABASE_URL`。
3. **先不要點別的地方**，直接在同一格把 `[YOUR-DATABASE-PASSWORD]`（包含前後的中括號）換成步驟 1 的密碼。如果已經變成圓點，整格清空，重新貼一次。

**其他四個值：檔案**

打開 [Supabase 的 S3 設定頁](https://supabase.com/dashboard/project/_/storage/s3)，選剛才的專案，確認 **S3 protocol connection** 是打開的。

| 貼到 Render 的這一格 | 在 S3 設定頁複製這個 |
|---|---|
| `MINIO_ENDPOINT` | **Endpoint** |
| `MINIO_REGION` | **Region** |
| `MINIO_ACCESS_KEY` | 按 **New access key**，名稱填 `render`，按 **Create**，複製 **Access key ID** |
| `MINIO_SECRET_KEY` | 同一個視窗的 **Secret access key**。它只會出現一次，貼好再關視窗。不小心關掉了，就再按一次 **New access key**，兩格都換成新的 |

這五個值等於全班資料的鑰匙，不要傳給別人，也不要貼到聊天視窗。

### 步驟 4：部署，然後馬上註冊

1. 回到 Render，按 **Deploy Blueprint**。
2. 按左邊的 **Resources**，點進列表裡的 `english-class`，確認名稱下方寫著 **Free**。
3. 約 2 分鐘後，打開頁面上 `https://` 開頭、`.onrender.com` 結尾的網址。這就是你的站。
4. **立刻註冊你的老師帳號。** 第一個註冊的人就是這個站的老師，之後其他老師不能再註冊。

### 步驟 5：確認能用，再給學生

1. 建立一個班級和一份作業，附上一張圖片。
2. 重新打開那份作業，看得到圖片就完成了。看不到的話，多半是 `MINIO_` 開頭的值貼錯，到 Render 這個服務左邊的 **Environment** 修改。
3. 把網址和班級邀請碼給學生。

**每週在教師首頁按一次「下載備份」。** 免費方案不會自動備份。備份不含檔案，包括學生交的作業檔，所以不要刪除 Supabase 的專案。更新、還原和打不開時的處理，見[維護說明](deploy/FREE-CLOUD.md)。

## 交給 AI 智能體

如果你的 AI 智能體能操作瀏覽器，把這段話貼給它：

> 請讀 https://raw.githubusercontent.com/mitsa-ng/English-Education-System/main/README.md ，照「用免費雲端架站」的步驟幫我架站，並遵守「給智能體的規則」。只用免費方案，註冊、登入和密碼由我自己操作。

這四件事要你自己做，智能體會在輪到時請你操作：

1. 註冊並登入 Supabase 和 Render。
2. 輸入資料庫密碼：建立 Supabase 專案時一次，貼 `DATABASE_URL` 時一次。
3. 按 **New access key**，把兩把金鑰貼到 Render。
4. 網站上線後，註冊你的老師帳號。

### 給智能體的規則

1. **不花錢。** 只選免費方案。出現付款、綁卡或升級畫面時，停下來問老師。
2. **不碰密碼和金鑰。** 登入資料、驗證碼、資料庫密碼、Access key ID 和 Secret access key，都由老師自己輸入或貼上。不要請老師貼到對話裡。
3. **不留下密碼和金鑰。** 這些內容出現在畫面上時不要截圖，也不要讀出、記錄或寫進檔案。輪到老師操作時先停下來，等老師說好了再繼續。
4. **不刪除、不重設。** 包括 Supabase 的專案、資料庫、儲存空間，以及 Render 的服務。重設資料庫密碼會讓舊密碼失效，要先得到老師同意。
5. **不放寬權限。** 不要更動資料庫的 `ees` schema，也不要公開 `ees-attachments` 儲存空間。
6. **不代替老師註冊。** 網站上線後，請老師立刻自己註冊。
7. **不重複建立。** 先看有沒有 `english-class` 的專案或服務，有就接著做，不要再建一個。
8. 畫面和步驟不同時，參考 Supabase 和 Render 的官方文件，告訴老師哪裡不同。前面七條仍然要遵守。

檢查方式，`網址` 換成 Render 給的網址：

| 檢查 | 正常結果 |
|---|---|
| `GET 網址/v1/health` | `{"status":"ok", …}`。休眠後第一次要等約 1 分鐘 |
| `GET 網址/v1/discovery` | 註冊前 `needsSetup` 是 `true`。老師註冊後是 `false`，而且 `teacherName` 是老師的名字。名字不對，代表被別人搶先註冊，不要把網址給學生 |
| Render 服務頁 | 標示 **Free**，狀態為 Live |
| 步驟 5 的圖片 | 請老師自己做，重新打開作業後看得到 |

完成後告訴老師：網址、上面四項的結果、沒做到的部分，以及每週要下載備份。部署設定在 [render.yaml](render.yaml)，疑難排解見[維護說明](deploy/FREE-CLOUD.md)。

## 核心特色

- **教室管理**：班級與邀請碼管理、學生檔案（含特殊需求註記）、作業派發與批改、加權成績簿與 CSV 匯出、班級公告與到期提醒。
- **教材管理**：老師在班級放講義、簡報、聽力音檔或影片連結，學生隨時查看與下載。
- **上傳考卷**：出題時上傳 Word、PDF、TXT 或照片，自動讀成題目再由老師確認；提供範例檔與可用的排版方式。免費雲端的站用老師連結的 AI 服務讀照片，自己電腦架的站在本機辨識。
- **照片轉文字工具**：[打開網頁](https://mitsa-ng.github.io/English-Education-System/photo-to-text/)就能把考卷照片和掃描檔讀成文字，不用安裝，也不用先架站。辨識在老師的電腦上跑，照片不會上傳；第一次要下載約 40 MB。
- **聽力與小組作業**：聽力作業附音檔線上播放；小組作業整組共用一份、評分一次全組收到。
- **大型考試**（側邊欄獨立頁面）：開放時間、作答時限、自動存檔與收卷、選擇題自動計分、題組文章、個別延長時間、題目順序打散、離開畫面次數、全班一次發還，最多 200 題，可複製到其他班級。
- **AI 助教對話**（教師專用）：像聊天一樣請 AI 協助備課、出題、審題與訂評分標準，可上傳教材與題目檔案，用老師自己連結的 AI 服務。回覆邊寫邊顯示，可以停止、重新產生、修改問題；送出當下就存檔，離開再回來會接著顯示。可以搜尋舊對話、在對話頁換模型、切換回答的版本、用說的輸入、把回覆唸出來。AI 寫好的作業、考試、公告、教材說明、評語與班級資料，按一下就填進對應的表單，檢查後由老師儲存或發布。
- **AI 作文批改**：學生提交文字或手寫掃描檔後，透過 Project-EAT 引擎（本地 Ollama LLM + OCR）自動標註拼字、文法、語意錯誤並產生標註 PDF，教師可編輯回饋後發還。
- **在自己的電腦上檢查作文**：不連結 AI 服務也能用。批改頁按「在這台電腦上檢查作文」，模型（Qwen3.5-9B）就在老師的瀏覽器裡跑，作文不會送到 AI 公司。第一次要下載約 5 GB；需要電腦版 Chrome 或 Edge，記憶體建議 16 GB 以上，網站要用 https 或 localhost 開啟。只檢查打字的英文作文，閱讀題批改和 AI 助教仍要連結 AI 服務。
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

感謝點造創意股份有限公司 張庭嘉贊助。
