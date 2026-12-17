# 用免費雲端架站

學生在家就能連，老師的電腦不用開著。網站放在 Render，資料和檔案放在 Supabase，兩邊都用你自己的帳號。

## 先知道這些限制

- **不要用來辦正式考試。** 免費主機速度慢，Render 也說明免費方案不適合正式用途。實測 40 人同時登入，最慢的要等約 30 秒。
- 15 分鐘沒人用，網站會休眠。下一個人打開時要等約 1 分鐘。
- 大約一週沒人用，Supabase 會暫停資料庫。寒暑假後請先到 Supabase 按恢復。
- 每月流量約 5 GB，檔案總共 1 GB。聽力音檔多的班級可能不夠用。
- 這個站讀不了照片和掃描檔，上傳考卷請用 Word、TXT 或由 Word 轉出的 PDF。
- **不要在 Render 綁信用卡。** 沒綁卡，流量用完只會暫停到月底；綁了卡，超過的流量會收費。

## 請智能體幫忙

把這段貼給你的智能體（要能操作瀏覽器）：

> 請讀 https://github.com/mitsa-ng/English-Education-System/blob/main/deploy/FREE-CLOUD.md ，照步驟幫我架站。只用免費方案，註冊、登入和密碼由我自己操作。

## 步驟

### 1. 建立 Supabase 專案

1. 到 [supabase.com](https://supabase.com) 註冊並登入。
2. 新增專案，選免費方案，地區選新加坡（Southeast Asia）。
3. 資料庫密碼只用英文和數字，先存進密碼管理工具，等一下要用。
4. 取消勾選 **Enable Data API**，這個站用不到。
5. 按建立，等幾分鐘。如果一直顯示 Coming up，重新整理頁面。

### 2. 取得五個值

確認 Storage 的 S3 設定頁上，**S3 protocol connection** 是打開的。

| Render 的欄位 | 到 Supabase 哪裡拿 |
|---|---|
| `DATABASE_URL` | 上方 **Connect** → **Session pooler** 的連線字串。把 `[YOUR-DATABASE-PASSWORD]` 連同中括號換成資料庫密碼 |
| `MINIO_ENDPOINT` | [Storage 的 S3 設定頁](https://supabase.com/dashboard/project/_/storage/s3)的 Endpoint |
| `MINIO_REGION` | 同一頁的 Region |
| `MINIO_ACCESS_KEY` | 同一頁按 **New access key**，取 Access key ID |
| `MINIO_SECRET_KEY` | 同一組的 Secret access key，只會顯示一次 |

這些值等於全班資料的鑰匙。直接從 Supabase 貼到 Render，不要貼到聊天視窗、文件或截圖。

### 3. 部署到 Render

1. 到 [render.com](https://render.com) 註冊並登入，不用綁信用卡。如果 Render 要求綁卡，先停下來決定要不要繼續。
2. 按這個按鈕：

   [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/mitsa-ng/English-Education-System)

3. 填一個 Blueprint Name，把上面五個值貼進去，按 **Deploy Blueprint**。貼上後內容會變成圓點，這是正常的。
4. 點進 `english-class`，確認名稱下方標示 **Free**。約 2 分鐘後，打開頁面上的網址（`https://….onrender.com`）。

### 4. 馬上註冊老師帳號

**第一個註冊的人就是這個站的老師，之後不再開放其他老師註冊。** 部署好請立刻打開網址註冊，再把網址給學生。

### 5. 確認可以用

1. 新增一個班級和一份作業，附上一張圖片。
2. 重新打開作業，圖片看得到就完成了。看不到，多半是 `MINIO_` 開頭的值貼錯。

## 平常要做的事

- **備份**：每週在教師首頁按「下載備份」。免費方案沒有自動備份。備份有全班資料，請收好。它不含圖片和音檔，那些請留著原檔。
- **更新**：先下載備份，再到 Render 的服務頁按 **Manual Deploy → Deploy latest reference**。

## 打不開時

| 狀況 | 處理 |
|---|---|
| 等了 1 分鐘以上 | 到 Supabase 看專案是否暫停，恢復後再到 Render 重新部署 |
| 部署失敗，Logs 說連不到資料庫 | 檢查 `DATABASE_URL`：要用 Session pooler，密碼要換掉。密碼有 `@ # ? &` 這類符號時，重設成只有英文和數字 |
| Logs 出現 `P3009` | 更新時被中斷，資料還在。不要刪除任何東西，請智能體照下面「更新中斷」處理 |
| 網站能開，檔案傳不上去 | 檢查四個 `MINIO_` 開頭的值，改完會自動重新部署 |
| Render 顯示 Suspended | 免費額度用完，下個月會恢復 |

## 給智能體的規則

1. 只選免費方案。任何要付款、綁卡或升級的畫面都停下來問老師。
2. 註冊、登入、驗證碼、資料庫密碼和 Secret access key，由老師自己輸入或貼上。不要要求老師把它們貼到對話裡，也不要讀出、記錄或截圖。
3. 不要刪除或重設 Supabase 專案、資料庫、儲存空間和 Render 服務。需要重設資料庫密碼時，先說明舊密碼會失效，等老師同意。
4. 不要改 Supabase 的 `ees` schema，也不要把 `ees-attachments` 儲存空間改成公開。
5. 網站回報狀態：`GET /v1/health` 回 `{"status":"ok"}` 代表正常；`GET /v1/discovery` 的 `needsSetup` 為 `true` 代表還沒有老師註冊，請老師立刻註冊。
6. 畫面和本文不同時，以 Supabase 和 Render 的官方文件為準，並告訴老師哪裡不同。
7. 完成時回報：網址、步驟 5 的結果、沒有做到的部分。

### 更新中斷（P3009）

資料庫更新做到一半被中斷時，網站不會啟動，Logs 會寫出是哪一個更新（migration）。在本專案的 `backend` 資料夾，由老師把連線字串設在環境變數 `DATABASE_URL`，結尾加上 `?schema=ees`：

1. 打開 `prisma/migrations/<名稱>/migration.sql`，用唯讀查詢確認裡面的資料表和欄位是否已經在 `ees` 裡。
2. 全部都在：`npx prisma migrate resolve --applied <名稱>`。全部都不在：`npx prisma migrate resolve --rolled-back <名稱>`。只有一部分：停下來，請專案維護者處理。
3. 到 Render 重新部署。

### 還原備份

會蓋掉現有資料，先取得老師同意。需要 PostgreSQL 17 以上的 `pg_restore`，連線字串由老師設在環境變數 `DATABASE_URL`（不要加 `schema=ees`）：

```bash
pg_restore --clean --if-exists --no-owner --no-privileges -d "$DATABASE_URL" 備份檔.dump
```

還原後到 Render 重新部署。換了新的 Render 服務時，「AI 服務設定」的金鑰要重新輸入。
