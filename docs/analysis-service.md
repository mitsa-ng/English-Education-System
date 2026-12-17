# 作文分析服務契約 — Project-EAT Sidecar（M0 定稿）

> 本文定義 NestJS backend 與 Python 分析 sidecar（`analyzer/`）之間的介面契約。實作於 M4；契約變更需同時更新本文、`docs/openapi.yaml`（Analysis 標籤）與 `infrastructure/analyzer-client`。

## 1. 定位與邊界

```
modules/analysis（NestJS）              analyzer sidecar（FastAPI）
┌─────────────────────────┐            ┌──────────────────────────────┐
│ 決策層：                 │            │ 執行層（同步運算，無狀態）：    │
│  - 是否允許觸發分析       │   HTTP     │  - OCR（RapidOCR / PyMuPDF）  │
│  - AnalysisStatus 流轉   │ ────────▶ │  - LLM 批改（Ollama）         │
│  - 重試策略 / 並發上限    │            │  - 標註 PDF 產生              │
│  - 結果落庫（Prisma）     │            │  - 不落庫、不管佇列            │
└─────────────────────────┘            └──────────────────────────────┘
```

- sidecar **不對外曝露**：只在 docker internal network 監聽（預設 `http://analyzer:8000`），所有 `/internal/*` 端點要求 header `X-Internal-Token: <ANALYZER_INTERNAL_TOKEN>`。
- sidecar **無狀態**：不存任何業務資料；狀態機、歷史紀錄全在 backend（`separate decision from actions`）。
- 檔案不經 backend 中轉：backend 先從 MinIO 取得物件串流，直接以 multipart 轉送 sidecar；回傳的標註 PDF 由 backend 寫回 MinIO 並記 `annotatedPdfKey`。

## 2. 端點定義

### 2.1 `GET /internal/health`

```json
{ "status": "ok", "ollama": "reachable", "model": "phi3", "engineVersion": "1.0.0" }
```

`ollama` 回 `reachable` / `unreachable`。backend 啟動時與每次分析前探測；unreachable 時不觸發任務，直接 FAILED（`ANALYSIS_ENGINE_UNAVAILABLE`）。

### 2.2 `POST /internal/analyze` — 純文字批改（同步）

**Request** `application/json`

```json
{
  "text": "My freind like to eating apples...",
  "language": "en",
  "model": "phi3"
}
```

| 欄位 | 型別 | 必填 | 說明 |
|------|------|------|------|
| text | string | ✅ | 作文本文（≤ 20,000 字；超長由 backend 先拒絕） |
| language | string | ❌ | ISO code，預設 `en`；支援 `en / zh-Hant / zh-Hans / ja / ko / es / fr / de` |
| model | string | ❌ | Ollama 模型覆寫；預設用 sidecar 環境變數 `OLLAMA_MODEL` |

**Response 200** `application/json`

```json
{
  "engineVersion": "1.0.0",
  "language": "en",
  "errors": [
    {
      "type": "spelling",
      "original": "freind",
      "suggestion": "friend",
      "explanation": null,
      "offset": 3,
      "length": 6
    },
    {
      "type": "grammar",
      "original": "like to eating",
      "suggestion": "likes to eat",
      "explanation": null,
      "offset": 9,
      "length": 14
    }
  ],
  "summary": {
    "spellingCount": 1,
    "grammarCount": 1,
    "semanticCount": 0,
    "wordCount": 7
  }
}
```

| 欄位 | 說明 |
|------|------|
| errors[].type | `spelling` / `grammar` / `semantic`（沿用 Project-EAT 三分類） |
| errors[].original | 原文錯誤片段 |
| errors[].suggestion | 建議修正 |
| errors[].explanation | 給學生的中文說明；**v1 為 null**（LLM prompt 尚未要求），M4+ 可由 prompt 擴充產出 |
| errors[].offset / length | 相對 `text` 的字元位置（sidecar 以字串定位計算；找不到唯一位置時 offset = -1） |
| summary.wordCount | 依語言切分（中文按字元、英文按空白） |

**對應 Project-EAT 程式**：`NLPEngine.analyse_text(text)`（`nlp_engine.py`）。輸出 dict 原生即 `{original, type, suggestion}`；offset/length 與 summary 由 sidecar 包裝層新增計算。

### 2.3 `POST /internal/analyze-file` — 檔案批改（OCR + 標註 PDF，同步長運算）

**Request** `multipart/form-data`

| 欄位 | 型別 | 必填 | 說明 |
|------|------|------|------|
| file | binary | ✅ | PDF / PNG / JPG（≤ 20 MB） |
| language | string | ❌ | 同上 |
| spellCorrect | boolean | ❌ | OCR 拼字校正；**預設 `false`**——學生作文要保留真實拼字錯誤，校正會抹掉（Project-EAT README 明示此 trade-off），僅教師清掃講義等場景開 `true` |
| annotate | boolean | ❌ | 是否產生標註 PDF，預設 `true` |

**Response 200** `application/json`

```json
{
  "engineVersion": "1.0.0",
  "language": "en",
  "extractedText": "My freind like to eating apples...",
  "errors": [ /* 同 2.2 errors，offset 相對 extractedText */ ],
  "summary": { /* 同 2.2 */ },
  "ocrMeta": {
    "pageCount": 1,
    "pageType": "scanned",
    "spellCorrected": false
  },
  "annotatedPdfBase64": "JVBERi0xLjQK..."
}
```

`annotatedPdfBase64`：annotate=false 時為 `null`。PDF 約數 MB，base64 膨脹 33% 對單篇作文可接受；若未來批次場景變慢，改走 sidecar 直接寫 MinIO（已在開放議題記錄）。

**對應 Project-EAT 程式**：`OCREngine.process_pdf`（`ocr_engine.py`，數位 PDF 走 PyMuPDF、掃描/手寫走 RapidOCR）→ `NLPEngine.analyse(ocr_words)`（`nlp_engine.py`）→ `Annotator`（`annotator.py`，色彩標註 + 側欄）。

### 2.3.1 `POST /internal/extract-text` — 讀出考卷檔案的文字（同步）

`multipart/form-data`，欄位 `file`（docx／pptx／pdf／txt／jpg／png，≤ 20MB，PDF ≤ 30 頁）與選填的 `llmConfig`（JSON 字串）。回應 `{ "text": string, "imageCount": number, "readByAi"?: true }`；檔案有問題回 422 `ANALYZER_EXTRACT_FAILED`，`message` 可直接給老師看。

- docx 會還原自動編號（題號、選項代號不在文字裡）與底線空白；pptx 依簡報裡的順序讀每張投影片的文字與表格，投影片之間空一行（不讀備忘稿與圖片裡的字）；PDF 與圖片會還原分行、折行與雙欄順序。
- 照片與掃描頁：有裝 RapidOCR 的站在本機辨識，不會用到 `llmConfig`。沒有裝的站（單一容器版）把圖縮到長邊 2000 px 後交給 `llmConfig` 的服務抄寫（`analyzer/app/vision.py`），一份最多 10 頁、總共 270 秒；任何一頁失敗就整份失敗，不回傳缺頁的內容。`chatgpt_oauth` 還沒實測過圖片，先不開放。
- 題目格式不在這裡解析，由前端 `utils/questions.ts` 處理。

### 2.3.2 `POST /internal/chat` — 教師 AI 助教對話（串流）

Request：`{ "messages": [{ "role": "user"|"assistant", "content": string }], "llmConfig"?: {...} }`。`messages` 不可為空，第一則與最後一則都必須是 `user`，否則 400 `ANALYZER_INVALID_REQUEST`。對話歷史與檔案文字由 backend 組好；檔案夾在 `【檔案：…】` 與 `【檔案結束】` 之間，系統提示要求 AI 把它當教材而不是指令。

Response：`application/x-ndjson`，一行一個 JSON：`{"thinking": string}`（推理模型的思考過程）與 `{"delta": string}` 若干行，最後 `{"done": true}`，或思考到一半失敗時 `{"error": string}`；兩者都沒收到就是中途斷了，backend 會等它回來從頭再寫（最多約 45 秒）。backend 關閉連線時會停止呼叫供應商。系統提示在 `analyzer/app/chat.py`，要求 AI 把定稿放進程式碼區塊，開頭寫「放到:」「標題:」等欄位，前端 `utils/formDraft.ts` 讀出來填進對應的表單（不會自動儲存或發布）。名稱與範例由 `formDraft.test.ts` 對照檢查。系統提示最後附上這週與下週的日期對照表，範例裡的日期也換成真的下週三：小模型自己換算「下週五」常常算錯，也會照抄範例。改提示後請用小模型實測。

- 沒有自訂供應商時與 `/internal/assist` 相同，先檢查本地 Ollama。
- 等到第一段文字才開始回應，所以在那之前的供應商錯誤與空回覆仍是 503 `ANALYZER_OLLAMA_UNAVAILABLE`，`message` 可直接給老師看；429 / 5xx 等 8 秒重試一次。
- 寫到一半失敗或到了長度上限：保留已寫的文字，結尾加一句說明（先收好程式碼區塊），照常以 `done` 結束。
- 逾時算的是兩段資料之間：sidecar 240 秒，backend 270 秒。
- 多輪對話不送 `temperature`（部分新模型不接受）。

### 2.4 錯誤回應（sidecar → backend）

格式與主 API 一致：`{ "error": { "code": "", "message": "", "details": {} } }`

| HTTP | code | 情境 | backend 對應處置 |
|------|------|------|-----------------|
| 400 | `ANALYZER_INVALID_LANGUAGE` | language 不在支援清單 | 任務 FAILED（`ANALYSIS_INVALID_LANGUAGE`），不重試 |
| 400 | `ANALYZER_FILE_TOO_LARGE` | 檔案超限 | FAILED（`ANALYSIS_FILE_TOO_LARGE`），不重試 |
| 415 | `ANALYZER_UNSUPPORTED_MEDIA_TYPE` | 副檔名/格式不支援 | FAILED（同碼），不重試 |
| 422 | `ANALYZER_OCR_NO_TEXT` | OCR 抽不出任何文字（空白頁/解析度過低） | FAILED（`ANALYSIS_OCR_FAILED`），不重試，訊息提示掃描品質 |
| 503 | `ANALYZER_OLLAMA_UNAVAILABLE` | AI 服務連不上或拒絕；供應商回 429/5xx 時 sidecar 已先等 8 秒重試一次 | FAILED（`ANALYSIS_ENGINE_UNAVAILABLE`），message 為給使用者看的說明 |
| 504 | `ANALYZER_TIMEOUT` | 超過 backend 客戶端 timeout（文字 270s / 檔案 300s） | FAILED（`ANALYSIS_ENGINE_UNAVAILABLE`），不重試 |
| 500 | `ANALYZER_INTERNAL_ERROR` | sidecar 例外 | FAILED（`ANALYSIS_ENGINE_UNAVAILABLE`），sidecar log 附 stack |

重試在 sidecar 的 `_call_provider_chat`：只重送失敗的那一段，金鑰／模型錯誤與逾時不重試。backend 重啟時，未完成的分析會標為 FAILED，請使用者重新執行。

## 3. Sidecar 實作規格（M4）

```
analyzer/
├── app/
│   ├── main.py              # FastAPI app：三個 /internal 端點、X-Internal-Token 驗證、統一錯誤格式
│   ├── pipeline.py          # 引擎包裝層（offsets 定位、summary、Ollama 健康、檔案路徑；可 stub 測試）
│   ├── nlp_engine.py        # ← Project-EAT nlp_engine.py 原碼逐字搬入（僅改相對 import）
│   ├── ocr_engine.py        # ← Project-EAT ocr_engine.py 原碼逐字搬入
│   ├── annotator.py         # ← Project-EAT annotator.py 原碼逐字搬入
│   ├── language_prompts.py  # ← Project-EAT language_prompts.py 原碼逐字搬入
│   └── contracts.py         # Pydantic response models（與本文 1:1，snake_case）
├── tests/test_analyzer.py   # 契約測試（stub 引擎，CI 可跑，10 案例）
├── requirements.txt
└── Dockerfile
```

搬入原則：

- **原碼優先**：四個引擎檔案從 Project-EAT 逐字搬入（保留演算法與 rubric），只改 import 路徑與移除 CLI/GUI 依賴；`gui.py`、`main.py`（CLI）、`camera/`、`live_camera/`、`pretest_posttest.py` **不搬**。
- **Pydantic 契約**：response model 以 `contracts.py` 為單一真相，欄位名與本文完全一致（snake_case——Python 端維持原生風格，**backend 的 analyzer-client 負責轉成 API 的 camelCase**，轉換只發生在邊界一處）。
- **uvicorn 單 worker**：Ollama 推論本身序列化，多 worker 只會增加記憶體；並發控制由 backend 上限（同時進行中分析 ≤ 3）負責。

## 4. NestJS 整合（M4，介面預留於 M1）

```typescript
// infrastructure/analyzer-client（唯一知道 sidecar 存在的地方）
export interface AnalysisEngine {
  healthCheck(): Promise<EngineHealth>;
  analyzeText(input: TextAnalysisInput): Promise<AnalysisOutput>;
  analyzeFile(input: FileAnalysisInput): Promise<FileAnalysisOutput>;
}
```

- `modules/analysis` 只依賴 `AnalysisEngine` interface（DI 注入），測試用 in-memory fake。
- 分析流程：`POST /v1/submissions/{id}/analyze` → 建立 AnalysisResult(PENDING) → 立即回 202 → 內部 worker 取任務（PROCESSING）→ 呼叫 sidecar → COMPLETED/FAILED 落庫。worker v1 用 NestJS 內建 queue（in-process），不引入 Redis——單實體單教師的量體不需要。
- Ollama 佈置由部署者決定：compose 內建 `ollama` 服務或 `OLLAMA_URL` 指向外部。

## 5. 開放議題

| 議題 | 說明 | 時點 |
|------|------|------|
| explanation 產出 | prompt 擴充要求 LLM 附中文解說，phi3 等小模型品質待驗證 | M4 實驗 |
| 大檔批次 | 標註 PDF 改由 sidecar 直寫 MinIO（需給 scoped credential） | 有批次需求時 |
| 語言別 rubric 差異 | zh-Hant 等 CJK 語言的 offset 計算需按字元（無空格），engine 已有 NO_SPACE_LANGUAGES 處理 | M4 契約測試覆蓋 |
