# 免費雲端站的維護

還沒架站的話，請照 [README 的步驟](https://github.com/mitsa-ng/English-Education-System#用免費雲端架站)。把這頁交給 AI 智能體時，請它同時遵守 README 的[給智能體的規則](https://github.com/mitsa-ng/English-Education-System#給智能體的規則)。

每月流量約 5 GB，檔案總共 1 GB，聽力音檔多的班級可能不夠用。

## 平常要做的事

- **備份**：每週在教師首頁按「下載備份」。免費方案沒有自動備份。備份有全班資料，請收好。它不含任何檔案：附件、音檔、學生交的作業檔和 AI 批改檔都只在 Supabase，所以不要刪除 Supabase 的專案。自己上傳的請留著原檔。
- **更新**：在教師首頁按「更新網站」，會先下載備份再換成新版。第一次要照畫面上的步驟設定 `RENDER_DEPLOY_HOOK`。沒有這個按鈕或更新沒有成功時，先下載備份，再到 Render 的服務頁按 **Manual Deploy → Deploy latest reference**。

## 打不開時

| 狀況 | 處理 |
|---|---|
| 等了 1 分鐘以上 | 到 Supabase 看專案是否暫停，恢復後再到 Render 重新部署 |
| 部署失敗，Logs 說連不到資料庫 | 檢查 `DATABASE_URL`：要用 Session pooler，密碼要換掉。密碼有 `@ # ? &` 這類符號時，重設成只有英文和數字 |
| Logs 出現 `P3009` | 更新時被中斷，資料還在。不要刪除任何東西，請智能體照下面「更新中斷」處理 |
| 網站能開，檔案傳不上去 | 到 Render 服務頁左邊的 **Environment**，檢查四個 `MINIO_` 開頭的值，存檔後會重新部署。Secret 看不到了，就在 Supabase 再建一組 access key，兩格都換掉 |
| Render 顯示 Suspended | 免費額度用完，下個月會恢復 |

下面兩節需要會用終端機的人或智能體。只能操作瀏覽器的智能體做不到，請停下來告訴老師。連線字串含有密碼，由老師自己貼進終端機，不要貼到對話裡。

## 更新中斷（P3009）

資料庫更新做到一半被中斷時，網站不會啟動，Logs 會寫出是哪一個更新（migration）。在本專案的 `backend` 資料夾，由老師把連線字串設在環境變數 `DATABASE_URL`，結尾加上 `?schema=ees`：

1. 打開 `prisma/migrations/<名稱>/migration.sql`，用唯讀查詢確認裡面的資料表和欄位是否已經在 `ees` 裡。
2. 全部都在：`npx prisma migrate resolve --applied <名稱>`。全部都不在：`npx prisma migrate resolve --rolled-back <名稱>`。只有一部分：停下來，請專案維護者處理。
3. 到 Render 重新部署。

## 還原備份

會蓋掉現有資料，先取得老師同意。需要 PostgreSQL 17 以上的 `pg_restore`，連線字串由老師設在環境變數 `DATABASE_URL`（不要加 `schema=ees`）：

```bash
pg_restore --clean --if-exists --no-owner --no-privileges -d "$DATABASE_URL" 備份檔.dump
```

還原後到 Render 重新部署。換了新的 Render 服務時，「AI 服務設定」的金鑰要重新輸入。
