# 架設你自己的英語教室

兩種方式，選一種：

| | 用自己的電腦（本頁） | 免費雲端（[步驟](https://github.com/mitsa-ng/English-Education-System#用免費雲端架站)） |
|---|---|---|
| 學生在家也能連 | 不行，除非另外租主機 | 可以 |
| 電腦要一直開著 | 要 | 不用 |
| 讀考卷照片和掃描檔 | 可以，在本機辨識 | 要先連結 AI 服務 |
| 正式考試 | 可以，電腦不能睡眠 | 不建議 |

以下是用自己電腦的方式。這個資料夾就是你的站，不用寫程式，也不用改設定。

## 第一次使用

1. 安裝 [Docker Desktop](https://www.docker.com/products/docker-desktop/)，安裝後打開它，等它顯示正在執行。
2. 把這個資料夾放在固定的地方，例如「文件」。備份會存在裡面，之後不要搬動。
3. 點兩下啟動檔：
   - Windows：`start-windows.bat`
   - Mac：`start-mac.command`。第一次如果被系統擋下，到「系統設定 → 隱私權與安全性」按「強制打開」。
4. 瀏覽器會自動打開。填姓名、電子郵件和密碼，建立你的老師帳號。

**架好後請馬上註冊。第一個註冊的人就是這個站的老師，之後不再開放其他老師註冊。**

## 讓學生連進來

- **在同一個 Wi-Fi**：把啟動視窗顯示的網址給學生，例如 `http://192.168.0.108`。有些學校的網路會擋，請先用手機試。
- **從家裡也能連**：改用[免費雲端](https://github.com/mitsa-ng/English-Education-System#用免費雲端架站)，或租一台主機，請看下面「放到雲端主機」。

學生已經在用別的老師的站時，到「伺服器設定」貼上你的網址，就能在兩個站之間切換。

電腦關機或睡眠時，學生會連不進來。**正式考試請不要用會睡眠的筆電當主機。**

## 常做的事

| 想做什麼 | 怎麼做 |
|---|---|
| 更新到新版 | 再點兩下啟動檔，資料會保留 |
| 停止 | 在 Docker Desktop 找到 `english-class` 按停止 |
| 用 AI 批改 | 登入後到「AI 服務設定」連結 AI 服務。不連結也能出題、考試、自動計分，以及在批改頁按「在這台電腦上檢查作文」（要用架站的這台電腦開啟，或設好 https 網址） |
| 備份 | 每天自動存到 `backups` 資料夾，保留最近 7 天。請偶爾把這個資料夾複製到隨身碟或雲端硬碟 |

不要在 Docker Desktop 刪除 `english-class` 的 Volumes，那是所有學生資料。

## 放到雲端主機（需要懂一點指令，或請人幫忙一次）

準備一台至少 2 GB 記憶體、裝好 Docker 的 Linux 主機，和一個指向它的網域。把這個資料夾放上去，在裡面建立 `.env`：

```env
DOMAIN=class.example.com
COOKIE_SECURE=true
```

然後執行 `docker compose up -d`，HTTPS 憑證會自動申請。主機要開放 80 和 443 連接埠。

## 還原備份

檔名的數字是星期幾（1 是星期一）。在這個資料夾執行，把 `4` 換成要還原的那一天：

```bash
docker compose stop backend
docker compose exec backup sh -c '. /secrets/app.env && pg_restore -h postgres -U postgres -d ees --clean --if-exists /backups/database-4.dump'
docker run --rm -v english-class_miniodata:/data -v "$PWD/backups:/backups:ro" postgres:16-alpine tar -xzf /backups/files-4.tar.gz -C /data
docker compose start backend
```

換到另一台電腦還原時，AI 服務的金鑰要重新輸入。
