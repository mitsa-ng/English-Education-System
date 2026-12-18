# M0 工作筆記（隨做隨更）

## 目標

產出 M0 里程碑全部文件：架構文件、OpenAPI 規格、Prisma schema、sidecar 契約、里程碑計畫。不寫應用程式碼。

## 已確認決策

- 本次只做 M0（設計文件 + schema），不寫 NestJS/前端程式碼
- Project-EAT 以 **Python sidecar（FastAPI 容器）** 整合，NestJS 透過 HTTP 呼叫
- 前端定調 **Vite + React**（SPA，靜態檔案由 Caddy 服務）
- API 路徑統一 `/v1/*`（修正原規劃書 4.2 節 `/api/v1/discovery` 的不一致）
- Student 改隸屬教師（teacherId）+ ClassEnrollment 連接班級（修正原規劃 Student 直掛 classId 的重工問題）

## 驗收條件（完成打勾）

- [x] openapi.yaml 通過 lint（redocly：零錯誤零警告）
- [x] schema.prisma 通過 `prisma validate`（prisma@6.19.3）
- [x] 每個 API 端點在 openapi.yaml 都有錯誤回應與狀態碼
- [x] sidecar 契約明確指出 Project-EAT 各 .py 檔的對應去向（analysis-service.md §3）
- [x] milestones.md 每階段有可勾選的驗收條件
- [x] git initial commit 完成（0dd757e）

## 進度

- 2026-09-08 M5 完成：grades（類別 CRUD 權重預算＋P2002 重名轉 409、批次登打、calculateGradebook 純函式、CSV BOM）、announcements＋notifications（ANNOUNCEMENT_NEW/GRADE_PUBLISHED/SUBMISSION_RETURNED 鈎子、due-soon 排程 24h 去重）、MailerPort noop、analytics（progress + pre-post；stats.ts 純函式含 incomplete beta 算 p 值，8 測試對 scipy 對照誤差 <1e-8）。e2e 58/58（+10）。踩雷：POST 記得 @HttpCode(200)（join、calculate）；配對樣本要在測試裡補齊（乙生前測）；jest -t 過濾跑時 beforeAll 會跑但其他測試的資料不會建。

- 2026-09-08 M4 完成：analyzer/（四引擎逐字搬入僅改相對 import；pipeline 包裝層 offset 定位「唯一出現才給值，否則 -1」；FastAPI 統一錯誤格式＋token；契約測試 10/10 stub 可跑 CI）；真引擎煙霧測試 qwen3.8:27b-mlx 全中（6/6 錯誤）。NestJS：AnalyzerHttpClient（timeout 120/300s＋重試一次）、analysis 模組（202＋in-process worker 並發 3＋FAILED 落庫＋標註 PDF putObject 回存＋Attachment 補建）、FileStorage 加 get/putObject。e2e 48/48（M4 +8，DI 覆寫 fake engine/storage）。compose 加 analyzer+ollama；CI 加 pytest job。踩雷：本機 port 8000 被佔→8010；引擎絕對 import→相對；測試附件上傳者與提交者要一致。

- 2026-09-08 M3 完成：assignments（狀態機 ALLOWED_TRANSITIONS 表）、submissions（upsert 提交、PENDING 合成列表、評分/發還鎖定）、files（presigned PUT/GET，FileStorage 邊界 + S3FileStorage，presign 本地計算所以測試不需 MinIO）、compose 加 minio。e2e 40/40（M3 +15）。踩雷：down -v 後要重跑 migrate deploy（測試 DB 空的）；中文姓名碼位排序與直覺不同（斷言改無序比對）。

- 2026-09-08 M2 完成：classes 模組（CRUD/封存/邀請碼 XXXX-XXXX 生命週期/join＋REMOVED 復活）、students 模組（批次建立回傳明文初始密碼一次/列表/更新/移出冪等）、common（PageQuery+envelope、@Roles RolesGuard 串在 JWT guard 後）。e2e 25/25（新增 classes-students 13 案例：三角色 RBAC、分頁形狀、邀請碼停用重啟）。踩雷：Nest POST 預設 201，join 規格要 200 → @HttpCode(HttpStatus.OK)。

- 2026-09-08 git init、目錄結構建立（docs/、backend/prisma/）
- 2026-09-08 architecture.md、schema.prisma（validate 通過，修 3 處關聯宣告）、data-model.md
- 2026-09-08 openapi.yaml（redocly lint 通過；修 YAML flow-mapping、3.0.3 nullable、tag 描述、公開端點補 429）
- 2026-09-08 analysis-service.md、milestones.md、README.md、LICENSE
- 2026-09-08 remote 改名同步（English-Education-System）；規格補強：Analytics 標籤 + /progress + /analytics/pre-post（零 schema 變更）
- 2026-09-08 M1 完成：NestJS 骨架、auth（refresh rotation + family 撤銷）、discovery/health、統一錯誤格式、pino redact 日誌、Docker 全棧、e2e 12/12、單元 3/3、CI（backend/docs/audit/CodeQL/gitleaks/dependabot）
  - 踩雷備忘：JwtModule.register({}) 不會自動讀 JWT_SECRET → registerAsync；e2e 需 setupFiles 先設 env（ConfigModule 在 import 時驗證）；setGlobalPrefix 抽成 configureApp 供測試共用；docker compose 專案目錄名是中文 → compose 加 name:；port 3000 常被佔 → BACKEND_PORT 可覆寫；npm audit --omit=dev 對 transitive 過濾不可靠 → overrides deepmerge-ts@^8（Prisma CLI 鏈，實測 CLI 正常）
  - CI 修了兩輪：(1) gitleaks 把 ci.yml 寫死的測試 JWT_SECRET 判為 leak → 改 openssl rand 動態生成；(2) e2e spec 的 beforeAll 蓋掉 CI 的 DATABASE_URL（5432）成本機 5433 → 移除覆蓋，env 統一由 test/setup-e2e.ts 預設
  - **2026-09-08 CI 全綠確認**：main 分支 CI / Gitleaks / CodeQL 三 workflow success（commit 0f8d5a8）

## 備忘

- Project-EAT 位置：`/Users/mac/Documents/Project-EAT`；引擎公開介面：`NLPEngine.analyse_text/analyse`、`OCREngine.process_pdf`、`Annotator`；錯誤 dict 原生格式 `{original, type, suggestion}`。
- Prisma CLI 需釘 prisma@6（npx 預設抓到 8.0.0-rc，無 validate/format 指令）。
- 本機 port 3000 被 AutoClip dev server 佔用中，驗收用 BACKEND_PORT=3100。

---

# M6-M8 全端與前端實作（2026-12-15 完成程式碼、測試、文件與 CI/Release Workflow）

## 目標
1. 完成 M6（前端教師端 MVP）：Vite + React + Tailwind + openapi-typescript，涵蓋認證、班級、學生、作業、作文批改工作區（AI 分析標註＋教師評語）、成績簿、公告。
2. 完成 M7（前端學生端 MVP）：多站伺服器管理、邀請碼加入、作業檢視與文字/檔案提交、成績與 AI 批改檢視、通知中心、PWA 離線殼支援。
3. 完成 M8（架構安全、同源反代與部署）：Caddyfile 反向代理（/v1 與 /docs 導後端，/ 導靜態前端）、Docker Compose 一鍵啟動配置、後端單元測試補齊、角色 RBAC 與 Token 安全隔離、管理員手冊、CI/Release workflow。

## 驗收條件
- [x] 前端專案建立於 `frontend/`，型別自 `docs/openapi.yaml` 映射（`npm run gen:api`），`tsc --noEmit` 與 `vite build` 零錯誤
- [x] 響應式佈局：桌面側邊欄與行動端底欄/抽屜流暢切換，按鈕點擊區域 ≥ 44px，無橫向破版
- [x] 介面符合 antislop 規則：無 em dash、無無意義 AI 漸層/圖示、完整 loading/empty/error 三態、全鍵盤可操作
- [x] 作文批改工作區支援左右分欄對照（原文與錯誤標註卡片）、手動編輯評語、重新分析觸發
- [x] 學生端支援多伺服器探索驗證、切換與憑證隔離，加上 PWA manifest + Service Worker
- [x] Caddyfile（移除任意 Origin 反射與 HTTP HSTS）與 Dockerfile 完備，`docker-compose.yml` 全棧同源配置已靜態驗證
- [x] 後端修正 `AnalysisService` 佇列 `inputSource` 遺失 bug，補齊分析狀態機/加權成績/RBAC 單元測試（5/5 suites、24/24 tests 綠），`analyzer/` pytest 10/10 綠
- [x] 文件與 CI/Release 就緒：`.env.example`、`README.md`、`docs/admin-guide.md`、`.github/FUNDING.yml`、`.github/workflows/ci.yml`（新增 `frontend` job 與 audit）、`.github/workflows/release.yml`（`v*` tag 發佈至 GHCR）
- [x] 實機 Docker 驗證（2026-12-17，kiri）：e2e 58/58、全棧經 Caddy 同源煙霧通過
- [ ] 推送 `v1.0.0` tag 觸發 GHCR 發佈（待使用者決定）


# 2026-12-17 接續：實機 Docker 驗證（本機現有 docker 27.5.1 / compose v5.6.1）
- [x] 單元測試：backend 40/40、frontend 36/36、analyzer 19/19、eslint 乾淨
- [x] e2e 58/58（含 AI 設定 migration）
- [x] 全棧（kiri compose，略過 ollama 2GB 映像）：經 Caddy :8088 打 /v1/health、/v1/discovery、/、SPA 深連結、/docs 皆 200；註冊→建班→PUT ai-settings 金鑰加密落庫、回傳遮罩
- 踩雷：kiri daemon 隨 session 結束會停，需 `kiri daemon` 重起；~/.docker/config.json 殘留 `credsStore: desktop` 導致 pull 失敗 → 已移除（備份 config.json.bak-20261217）
- 未做：推 v1.0.0 tag 觸發 GHCR（對外動作，待使用者決定）

# 2026-12-17 題型擴充＋示範資料
- [x] AssignmentType 加 MULTIPLE_CHOICE / SEMANTIC / PRAGMATIC / READING；Assignment.questions、Submission.answers（migration 20261217120000）；學生端回應拿掉 answer
- [x] analyzer `/internal/assist`（app/assist.py）：選擇題以答案比對（AI 掛了仍可用，AI 不得改判），開放題 AI 依題型給 verdict/理由/教學建議；只給建議不寫成績
- [x] 前端：建立作業可貼純文字題目（utils/questions.ts 解析）、學生逐題作答、批改工作區逐題顯示 AI 建議（QuestionAssistReview）
- [x] 測試：analyzer 23、backend 42＋e2e 58、frontend 39 全綠；openapi lint 通過
- [x] `node scripts/seed-demo.mjs`：12 生、5 作業、52 份提交全部未批改；老師 demo-teacher@example.com / DemoTeach2026
- 未做：學生「我的提交」頁未顯示逐題作答與 AI 建議

# 2026-12-17 錯誤訊息改成使用者看得懂
- [x] 供應商錯誤（429/401/402/5xx/逾時）在 analyzer `describe_request_error` 轉成中文說明＋下一步；原始狀態碼與訊息只進 log
- [x] 後端未預期例外、前端網路錯誤／反向代理錯誤頁／上傳失敗，同樣不再顯示原文；畫面 helper 只顯示 ApiError 訊息
- 待處理：`AnalyzerHttpClient.withRetry` 對 5xx 實際不會重試（request() 已先轉成 AnalysisEngineUnavailableError）

# 2026-12-17 NVIDIA NIM 免費模型清單
- [x] NIM `/v1/models` 不附價格 → 以主機名判定為免費；排除向量/審核/翻譯等不能批改的模型；預設模型改 google/gemma-3-12b-it（原 llama-3.3-70b 已不在清單）
- 踩雷：用 session 背景跑 `kiri daemon` 到時間會被停、網站斷線 → 改 `open -a Kiri`；LaunchAgent dev.kiri.daemon 目前是停用狀態

# 2026-12-17 題目型作業的分析文字與學生端
- [x] 批改工作區分析中／完成／失敗文字依題型顯示；狀態改中文；NIM 410/404 → 「模型已停用或帳號不能使用」
- [x] NIM 預設模型改 nvidia/nemotron-3-ultra-550b-a55b（實測可用；gemma-3-12b-it 列在清單但 404）
- [x] 學生端：題目型作業顯示逐題作答，不再誤顯示「未偵測到錯誤」；API 不把逐題 AI 建議（含對錯）給學生
- 待處理：NIM 清單含帳號不能用的模型；backend 重啟時進行中的分析會卡在 PROCESSING

# 2026-12-17 前端 lint＋模擬使用者實測
- [x] 前端 ESLint 進專案與 CI（`npm run lint`，0 警告）；analyzer 供應商 429/5xx 等 8 秒重試一次（backend 原本的重試從未生效，已移除）；重啟時未完成分析標 FAILED
- [x] 資料安全：學生看不到暫存分數／評語（submission、progress）、看不到草稿作業（?status=DRAFT）
- [x] 新增 `GET /v1/submissions/mine`，取代只存在 localStorage 的提交紀錄（換裝置會消失）
- [x] 批改：未儲存分數換學生不遺失（sessionStorage）；顯示題目說明／文章；AI 逾時 120s→270s
- [x] 出題：支援 Word 常見格式＋逐題預覽；編輯作業時保留題目 id，插題不會讓學生答案錯位
- [x] 學生：漏答提醒、待繳數正確、手機點選後捲到明細、作答附題目
- 待處理：react-router-dom 6 有 high 漏洞，`npm audit` 會讓 CI 失敗，修正需升 v7

# 2026-12-17 上傳／成績簿／公告／邀請碼／手機批改實測
- [x] react-router-dom 升 7.18.8，`npm audit` 0 漏洞
- [x] 檔案上傳／下載原本全壞：presigned URL 用內部主機 minio:9000。新增 `MINIO_PUBLIC_URL`（compose 預設 `/`，同源），Caddy 轉發時還原 Host；SDK 改 `requestChecksumCalculation: WHEN_REQUIRED`
- [x] 成績簿：每次儲存＝新增一筆並取平均，故輸入框不再預填；可列出／刪除單筆（GET entries、DELETE grade-entries/:id）；學生查成績原本拿到班上第一位的列，已修；學生端顯示班級成績；CSV 防公式注入
- [x] 公告通知給全文；註冊邀請碼自動補連字號；手機版首頁與批改頁調整
- 未測：真的 iPhone（HEIC 轉檔、Safari 開新分頁）、真人手寫字辨識

# 2026-12-17 icon 與推送前整理
- [x] 新 icon：DESIGN.md 的 12 瓣扇貝徽章＋字母 E，中間一橫換成批改的勾。原始檔 `frontend/public/icons/icon.svg`（一般）與 `icon-maskable.svg`（滿版），PNG 用 `rsvg-convert` 由這兩個檔產生
- [x] backend `npm audit --omit=dev` 0 漏洞（audit fix＋override `effect`，Prisma 6 CLI 依賴鏈）
- [x] e2e 不穩定：supertest 每次請求開隨機埠，會撞到本機只綁 127.0.0.1 的程式（曾把 403 誤看成 200）；改為固定監聽 127.0.0.1，逾時 5s→30s，連跑 15 輪全過
- [x] AI 設定改為只限教師與助教：Base URL 可填任意位址且由伺服器代為連線（CodeQL request-forgery）。教師仍可填區網位址，CodeQL 會持續提示
- 待處理：教師帳號開放註冊，對外公開的站要先限制註冊才能算安全（v1.0.0 前）

# 2026-12-17 教材管理
範圍：教材屬於班級；標題、說明、連結、多個檔案。老師增刪改，學生與助教只能看和下載。
- [x] 後端：Material 資料表與 migration、CRUD、上傳支援 materialId、刪除時一併清掉儲存空間的檔案
- [x] 權限：別班老師、未加入的學生 403；學生不能新增或上傳；連結只收 http/https
- [x] 前端：教師端與學生端頁面、選單；上傳失敗可重試且不會重複建立教材
- [x] 測試與 lint 全過、openapi 更新、實機走過上傳與下載（刪除只有 e2e，用假的儲存空間）
- [x] 順手修：同班同學原本可用附件編號下載別人的提交檔案
- 未做：新增教材不會發通知；同一份教材不能一次放到多個班級

# 2026-12-17 聽力、小組、考試
- [x] 聽力作業（LISTENING）：老師上傳 mp3/m4a，沒有音檔或檔案沒傳完不能發布；可混合選擇題與問答題
- [x] 小組作業：任何非考試作業都能分組，整組共用一份 Submission（`groupId`）；`basedOn` 防止組員互相覆蓋；已繳交的組不能移出組員
- [x] 考試（EXAM）：收卷時間由伺服器計算、讀取時收卷；存檔只送有變動的題目並由伺服器合併（換裝置不會互蓋）；改標準答案會重算自動計分，手動改過與已發還的不動
- [x] 複製作業到其他班級（附件另存一份；分組與個別延長不複製）
- [x] 題目解析：題組文章、沒有題幹的克漏字；編輯時以題幹加選項對應 id
- [x] 順手修：同學原本看得到別人「已上傳、還沒交出」的附件；JSON 上限 100 KB → 2 MB
- [x] 獨立環境實測老師與學生全流程（上傳播放音檔、斷線重整、收卷、分組衝突），含手機寬度與深色
- [x] 考試獨立成側邊欄「大型考試」（`/teacher/exams`、`/student/exams`）：與作業頁共用元件（`examOnly`），作業頁不再列出或建立考試；舊通知連結會自動轉到考試頁
- 未測：真的 iPhone／iPad 播音檔、上百人同時考試的負載
- 待處理：一般作業的截止時間只有前端擋，後端仍會收遲交

# 2026-12-17 上傳考卷與深色框線
- [x] 出題時上傳 Word／PDF／TXT／圖片 → analyzer `/internal/extract-text` → 文字放進題目欄，老師確認後才存檔（不需要 AI 供應商）
- [x] 可用排版方式列在表單（`utils/questionLayouts.ts`，每一種都有測試），範例檔 `frontend/public/templates/exam-sample.{docx,txt}`（兩份內容一致，有測試）
- [x] 題目解析多認得：「( B ) 1. …」、沒有空行的考卷、括號內多餘空格
- [x] 作業附件開放圖片／PDF／Word／音檔；考試只開放圖片與音檔（PDF 要另開視窗，會被記成離開畫面）
- [x] 深色模式白框：色票是 CSS 變數，`border-xxx/60` 原本不會產生樣式。tailwind.config.js 對框線與外框補上透明度
- 已知限制：掃描檔的填空底線常辨識不到；Word 檔裡的圖片與方程式不會讀入；卷末集中的答案表不會對應到各題
- 待處理：背景與文字的 `/數字` 透明度同樣沒有生效，開啟會改變既有畫面對比，未動

# 2026-12-17 一師一站：安裝包與跨站切換
- [x] 「新增站點」從網頁上一直不能用（跨網域被擋），改成切換時前往對方的站並帶上清單；各站登入互不影響
- [x] `deploy/`：免設定 compose（密鑰自動產生、只開放網頁連接埠、每天備份保留 7 天、不含本機 AI）、Mac 與 Windows 啟動檔、給老師的說明
- [x] 第一位老師註冊後關閉老師註冊；站名自動用站長姓名；新站打開直接到註冊頁
- [x] 映像檔內的 Caddyfile 少了附件簽章需要的 Host，發布後會無法上傳檔案，已與根目錄那份一致；compose 不再掛載根目錄的 Caddyfile
- [x] 開發用 compose 的資料庫、儲存空間、後端連接埠只開放本機
- [x] release workflow：加 arm64（Apple 晶片）、打包 english-class.zip 到 Release
- [x] 實測：兩個全新的站從零啟動、註冊、上傳、切換來回，連續 3 輪；重啟保留資料；還原備份
- 未測：Windows 啟動檔、真網域自動 HTTPS
- 待處理：根目錄 Caddyfile 已無人使用，可刪
- 待處理：雲端一鍵部署（Zeabur 範本）要等映像檔公開後，用真的帳號測過再提供

# 2026-12-17 免費雲端架站（Render＋Supabase）
- [x] `deploy/standalone/`：網頁、API、讀檔合成一個映像檔；`render.yaml` 一鍵部署設定（已用官方 schema 驗證）；`deploy/FREE-CLOUD.md` 給老師和智能體的步驟
- [x] 檔案改存 Supabase：上傳經過自己的站轉送（它的 S3 端點不回應跨網域預檢），下載直接連
- [x] Supabase 不收中文檔案路徑，附件改用英數路徑，原檔名照常顯示與下載
- [x] 首頁「下載備份」（僅站長）；備份還原到空資料庫與已有資料表的資料庫都成功
- [x] 以 0.1 CPU／512 MB 實測：啟動約 30 秒、記憶體約 150 MB；40 人同時登入中位 22 秒、最慢 43 秒（原本中位 172 秒）、考試自動存檔 289 次全部成功
- [x] 獨立檢查後修正：上傳轉送只准連到自己的儲存空間；下載類型只看副檔名（假 PDF 不會被當網頁執行）；同帳號一分鐘最多猜 10 次密碼、密碼運算排隊；沒有 OCR 時短頁 PDF 仍可 AI 批改
- 測試環境：本機跑 Supabase 官方 storage-api 容器（檔案存本機），不是真的 Supabase 和 Render
- [x] 真的部署過一次（Render 免費方案＋Supabase 新加坡，用 PR 分支）：註冊、讀 Word、上傳、聽力、備份都正常；40 人同時登入中位 16 秒、最慢 30 秒，自動存檔 287 次全部成功。免費方案可以用現成映像檔，過程沒有要求綁卡（用的是既有的 Render 帳號）
- 未測：全新的 Render 帳號是否要求信用卡、休眠後喚醒
- [x] 測試站的 Blueprint 已改成跟著 `main`
- [x] 發布 v1.0.0-beta.2：四個映像檔（amd64、arm64）不用登入就能下載，Release 附 english-class.zip。beta.1 因模擬建置 arm64 失敗，沒有發布
- 待處理：部署按鈕讀 main 分支的 `render.yaml`，合併後才能用

# 2026-12-17 各種作業都能上傳檔案出題
- [x] 作文、一般作業也能上傳檔案，文字放進題目說明；閱讀題自動把文章和題目分到兩欄（第一個題號之前是文章）
- [x] 每種類型有自己的排版方式和範例檔（`frontend/public/templates/<類型>-sample.{docx,txt}`），兩份內容一致、每一份都有測試確認讀得進來
- [x] 選擇題作業開放克漏字與題組文章（學生端、批改與 AI 原本就支援）
- [x] 讀檔途中換類型或關掉表單，文字不會放進別的欄位
- [x] 瀏覽器走過 7 種類型：下載範例、上傳、建立；學生端與手機深色畫面
- 已知限制：一份閱讀題只有一篇文章會放進文章欄；對話的說話者寫成「A:」會被當成選項

# 2026-12-17 AI 作文錯誤分析只在需要時出現
- [x] 一般作業：學生寫了 20 個英文字以上、已經分析過，才直接出現；其他收成一個「檢查英文寫作」按鈕
- [x] 長篇問答、申論題（沒有選項、回答 20 個英文字以上）：多一個「檢查拼字與文法」按鈕，老師按了才呼叫 AI（約每 200 字一次）；結果只給老師，和逐題建議互不覆蓋，重新提交後不沿用舊結果
- [x] 學生頁：有分析結果才顯示，不再出現「尚未產生 AI 分析結果」
- 選擇題的「AI 依題型輔助」是另一個功能，維持不變

# 2026-12-17 AI 助教的內容直接放進表單
- [x] AI 定稿寫成帶欄位的區塊（放到、標題、截止時間…），老師按「放進「公告」」就填好表單；支援 7 種作業、考試、公告、教材、評語、班級。沒寫明放哪裡的回覆，由老師選表單
- [x] 只填表單，不自動儲存或發布；評語帶到批改頁，選好學生再按「放進評語」
- [x] 附答案的題目不會放進學生看得到的作業說明（實測模型真的會放錯）；公告、教材裡有答案會提醒
- [x] 新增作業、考試、教材的表單可以直接換班級（有兩個班以上時）
- 未測：老師實際連結的 AI 服務是否都照格式寫（只用 Claude Haiku 模擬 12 則）；不照格式時仍可手動選表單
- 未做：加進已建立的作業、成績類別與分數、學生名單
- [x] 四路平行檢查後修正：AI 回覆到長度上限被截斷會在結尾提醒；公告第一行的「截止時間」不再消失；更多種答案寫法會被認出；換學生載入中不能放進評語；離開對話頁不會清掉還沒送出的文字；請求太大回 413 而不是 500
- 待處理：閱讀文章裡有「1. 2.」清單時，`splitArticle` 會從那裡切成題目；同一則對話的兩個回覆在同一毫秒存檔時順序會亂（畫面上一次只能送一則，不易發生）

# 2026-12-17 AI 助教對話改成串流
- [x] 回覆逐段顯示（六種供應商都改成串流）；可以停止（供應商連線立刻斷開，不再花額度）、重新產生、修改最後一個問題、改對話名稱、貼上圖片
- [x] 第一句送出的當下就建立對話並存好問題；AI 失敗時問題留著可重試；瀏覽器斷線或重新整理，伺服器照樣寫完，回來接著顯示
- [x] 可以同時在不同對話等回覆；版面改成全高、內容置中；捲動時不會被新文字拉走
- [x] 隔離的測試站（假供應商）經 Caddy 實測電腦與手機；e2e 98、backend 67、analyzer 72、frontend 130
- 踩雷：Starlette 的串流被中斷時不會關掉同步 generator，要在 async generator 的 finally 自己 close，否則供應商會寫到完
- 已知限制：正在寫的內容記在 backend 記憶體，後端重啟時那一則要按「再試一次」；只能開一台後端
- 未測：真的供應商的串流（用假的 OpenAI 相容服務測；其他供應商只有單元測試）
- 未做：一次保留多個版本的回答、搜尋對話、在對話頁切換模型、語音

# 2026-12-17 AI 助教：真的 AI 實測、換模型、搜尋、多版本、語音、重啟接續
- [x] 用真的 NVIDIA NIM 實測：預設的 nemotron-3.5-bolt-e4b 原本「出 5 題」只寫標題沒有題目、日期照抄範例。提示改成每種情況一個範例、附兩週日期對照表、範例日期換成真的下週三、期限提醒放最後一句，之後 10 次全對；已經過去的日期前端會留空
- [x] 推理模型的思考過程與秒數（NIM 上 4 個模型實測有）；對話頁換模型只影響 AI 助教
- [x] 重新產生或修改問題會保留全部版本；搜尋名稱與內容；語音輸入與朗讀（中英文分開發音）
- [x] 後端或分析服務寫到一半重啟，會自動從頭接著寫（`AiChat.pending`，10 分鐘內的才接；隔離環境硬重啟實測）
- [x] 測試：e2e 101、backend 70、analyzer 77、frontend 141
- 踩雷：分析服務的串流遇到未預期例外若直接斷線，backend 會當成重新啟動而一直重打供應商（實測一題 16 次），所以任何例外都要回報成 error
- 改提示後一定要用小模型實測，大模型會掩蓋問題
- 未測：語音要真的麥克風與喇叭，只有自動測試；語音輸入固定用中文辨識；NVIDIA 以外的供應商只有模擬測試
- 升級前的資料庫備份在 ~/Documents/ees-backup/

# 2026-12-17 在這台電腦上檢查作文（WebGPU）
- [x] 批改頁多一個選配按鈕：Qwen3.5-9B 在老師的瀏覽器裡挑作文錯誤，結果走既有的匯入 API；只有這一個模型，跑不動就請老師改用雲端 AI，不自動換小模型
- 選 9B 的依據（M2 24GB、Chrome、用本站的提示，各試一題）：118 字作文 9B 抓到 11 處都對，4B 10 處，Gemma 4 E2B 只有 5 處。閱讀題批改只有 9B 合理；出題和審題三個都不可靠，所以沒有開放
- [x] 隔離的測試站用真的模型走完：下載、停止後接續、途中換學生、長作文分段、沒有錯的作文、離開頁面釋放記憶體、手機寬度、深色、鍵盤；前端 147、後端 70
- 速度（M2）：第一次下載約 15 分鐘，之後載入約 6 秒，118 字約 37 秒，273 字約 48 秒
- 踩雷：`sw.js` 更新時原本會刪掉所有 caches，包含下載好的 5 GB 模型；現在只清自己的舊版
- 瀏覽器只在 https 或 localhost 開放 WebGPU，區網用 http://192.168.x.x 開啟時不能用
- 未測：Windows、獨立顯卡、8 GB 記憶體、真實的學生作文

# 2026-12-17 教師首頁的「更新網站」按鈕
- [x] Render 站：老師把 Deploy Hook 設成 `RENDER_DEPLOY_HOOK` 一次，之後按一下就先下載備份、再換新版、換好自動重新整理；還沒設定時，按鈕會給連結和步驟。只有站長能用，金鑰不寫進紀錄和錯誤訊息
- [x] 自己電腦架的站：只顯示版本和「再點兩下啟動檔」。要從網頁換版得把 Docker 控制權（等於整台電腦）交給容器，所以不做
- [x] 映像檔帶真的版本號（release.yml 的 build-arg `VERSION`）；0.1.0 代表自己建置的。beta.6 以前的映像檔一律回 0.1.0
- 最新版由瀏覽器向 GitHub 查（雲端主機共用對外位址，未登入的查詢次數容易用完），條件要和 release.yml 掛 latest 的規則一致
- 查不到最新版、備份失敗、離開首頁，都不會更新
- 未測：真的 Render 服務換版（只確認 Render 會拒絕不存在的服務，成功的回覆是模擬的）

# 2026-12-18 專案介紹網頁與 README 圖文
- [x] `docs/index.html`＋`docs/site.css`＋`docs/images/`，GitHub Pages 從 `main` 的 `/docs` 發布，不需要建置；配色沿用 `frontend/DESIGN.md`
- [x] 截圖來自隔離的示範站（1.0.0-beta.7、虛構的班級），AI 結果由 Qwen3.5 4B 實際產生，沒有手寫；介面改版時要重拍
- 待處理：Ollama 上會先思考的模型，思考就用完 2048 token 時回覆是空的，作文分析會顯示「0 個錯誤」而不是失敗（`analyzer/app/llm_providers.py` 的 `_call_provider_once` 沒看 `done_reason`；實測 qwen3.5:4b）
- 待處理：AI 助教的對話名稱較長時，桌面版「重新命名」「刪除」按鈕被推到清單外面，看不到也點不到（`AiChatPage.tsx` 的 `#chat-list`）

# 2026-12-18 雲端版用老師的 AI 服務讀照片；照片轉文字工具
- [x] 沒有裝文字辨識的站（單一容器版），老師上傳的照片和掃描頁改由「AI 服務設定」連結的服務抄寫：`analyzer/app/vision.py`，沿用 AI 助教的串流程式。自己電腦架的站照舊在本機辨識，照片不會送出去
- [x] 一份最多 10 頁掃描頁、總共 270 秒；任何一頁失敗就整份失敗，不給缺頁的考卷。讀到的文字標明是 AI 抄的
- [x] 獨立工具 `docs/photo-to-text/`（GitHub Pages）：PP-OCRv6 small 在瀏覽器裡跑，CSP 只准連本站和 jsDelivr。模型放在 repo（31 MB），因為原廠主機從台灣下載要一分多鐘
- 踩雷：512 MB 容器實測，MuPDF 會快取解碼過的頁（十頁 250 MB）、Pillow 的 thumbnail 不會自動把大照片縮著解碼（4800 萬像素 270 MB），整個網站會卡死。修正後讀檔服務尖峰約 160 MB，同時傳 5 份（4800 萬像素照片、十頁掃描 PDF、PNG）也正常；改 `vision.py` 後要再用 `--memory 512m` 測一次
- 選 small 不選 tiny（6 MB）：tiny 會黏字（Ihave lived）、把繁體讀成簡體。WebGPU 比 WASM 慢十倍以上，所以固定用 WASM（一頁約 5 秒，M2）
- `docs/photo-to-text/lines.js` 和 `analyzer/app/extract.py` 的分行規則要一起改
- 未做：學生交的照片不送 AI（隱私，而且 AI 會順手改掉錯字）；ChatGPT 帳號登入的方式沒有實測過圖片，先不開放
- 未測：真的手機照片（只用合成的歪斜、陰影、雜訊照片）、手寫、Gemini／OpenAI／Claude 正式服務（請求格式用本機 Qwen3.5 4B 驗證過 Ollama、OpenAI 相容、Anthropic 三種，Gemini 只有單元測試）

# 2026-12-18 專案介紹網頁改版（教師用卷）
- [x] 整頁改成一張教師用卷：黑字是老師的考卷，紅字是系統讀到和批改的，紫色只給連結。順序改成出題、考試、改作文、成績與公告、架站
- [x] 字體用考卷的標楷體、新細明體、Times New Roman，都是系統字體，沒有就退到明體或黑體
- [x] 事實沒有增刪。「實際畫面」改成只指截圖，因為考卷和作文那兩塊是 HTML 排的
- `docs/photo-to-text/` 共用 `site.css`，改 class 或變數名稱前要一起看
- 已測：Chromium、WebKit，390／768／1440，深淺色，沒有橫向捲動、失效連結、壞圖
- 未測：Windows（標楷體 DFKai-SB、新細明體小字）、Android（沒有楷體和明體，會退到黑體）
