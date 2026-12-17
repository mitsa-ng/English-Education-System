"""
main.py — FastAPI sidecar：Project-EAT 引擎的 HTTP 契約層。

所有 /internal/* 端點要求 X-Internal-Token（env ANALYZER_INTERNAL_TOKEN）；
env 未設定時為開發模式（放行並記警告）。
錯誤回應格式與主 API 一致：{ "error": { "code", "message", "details" } }。
"""

from __future__ import annotations

import json
import logging
import os
from typing import AsyncIterator, Optional

from fastapi import Depends, FastAPI, File, Form, Request, UploadFile
from fastapi.concurrency import iterate_in_threadpool
from fastapi.responses import JSONResponse, StreamingResponse

from . import assist as assist_mod, chat as chat_mod, extract, llm_providers, ocr_engine, pipeline
from .contracts import AnalyzeFileResponse, AnalyzeResponse, HealthResponse, TestConnectionResponse
from .language_prompts import LANGUAGES

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
logger = logging.getLogger("analyzer")

MAX_UPLOAD_BYTES = 20 * 1024 * 1024
MAX_TEXT_CHARS = 20000

app = FastAPI(title="Essay Analyzer (Project-EAT sidecar)", version="1.0.0")

INTERNAL_TOKEN = os.environ.get("ANALYZER_INTERNAL_TOKEN", "")


class AnalyzerError(Exception):
    def __init__(self, status: int, code: str, message: str, details: dict | None = None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details or {}


@app.exception_handler(AnalyzerError)
async def analyzer_error_handler(_request: Request, exc: AnalyzerError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status,
        content={"error": {"code": exc.code, "message": exc.message, "details": exc.details}},
    )


def require_token(request: Request) -> None:
    if not INTERNAL_TOKEN:
        logger.warning("ANALYZER_INTERNAL_TOKEN 未設定：開發模式，跳過內部 token 驗證")
        return
    if request.headers.get("X-Internal-Token", "") != INTERNAL_TOKEN:
        raise AnalyzerError(401, "ANALYZER_UNAUTHORIZED", "內部 token 無效")


def ensure_language(language: str) -> None:
    if language not in LANGUAGES:
        raise AnalyzerError(
            400, "ANALYZER_INVALID_LANGUAGE", f"不支援的語言：{language}", {"supported": list(LANGUAGES.keys())}
        )


def parse_llm_config(raw: Optional[str]) -> Optional[dict]:
    if not raw:
        return None
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise AnalyzerError(400, "ANALYZER_INVALID_REQUEST", "llmConfig JSON 格式錯誤") from exc
    if not isinstance(parsed, dict):
        raise AnalyzerError(400, "ANALYZER_INVALID_REQUEST", "llmConfig 必須為物件")
    return parsed


def ensure_ollama() -> None:
    if not pipeline.check_ollama():
        raise AnalyzerError(503, "ANALYZER_OLLAMA_UNAVAILABLE", "目前沒有可用的 AI 服務，請先到「AI 服務設定」連結一個 AI 服務。", {"ollamaUrl": pipeline.OLLAMA_URL})


@app.get("/internal/health", dependencies=[Depends(require_token)])
def health() -> HealthResponse:
    return HealthResponse(ollama="reachable" if pipeline.check_ollama() else "unreachable", model=pipeline.DEFAULT_MODEL)


@app.post("/internal/test-connection", response_model=TestConnectionResponse, dependencies=[Depends(require_token)])
def test_connection(payload: dict) -> TestConnectionResponse:
    llm_config = (payload or {}).get("llmConfig")
    if llm_config is not None and not isinstance(llm_config, dict):
        raise AnalyzerError(400, "ANALYZER_INVALID_REQUEST", "llmConfig 必須為物件")
    result = llm_providers.test_provider_connection(llm_config)
    return TestConnectionResponse(**result)


@app.post("/internal/analyze", response_model=AnalyzeResponse, dependencies=[Depends(require_token)])
def analyze(payload: dict) -> AnalyzeResponse:
    text = (payload or {}).get("text", "")
    language = (payload or {}).get("language") or "en"
    model = (payload or {}).get("model")
    llm_config = (payload or {}).get("llmConfig")

    if not isinstance(text, str) or not text.strip():
        raise AnalyzerError(400, "ANALYZER_INVALID_REQUEST", "text 不可為空")
    if len(text) > MAX_TEXT_CHARS:
        raise AnalyzerError(400, "ANALYZER_TEXT_TOO_LONG", f"內容超過 {MAX_TEXT_CHARS} 字，請縮短後再試。")
    if llm_config is not None and not isinstance(llm_config, dict):
        raise AnalyzerError(400, "ANALYZER_INVALID_REQUEST", "llmConfig 必須為物件")
    ensure_language(language)
    if not pipeline._uses_custom_provider(llm_config):
        ensure_ollama()

    try:
        return pipeline.analyze_text(text, language, model, llm_config=llm_config)
    except ValueError as exc:
        raise AnalyzerError(400, "ANALYZER_INVALID_REQUEST", str(exc)) from exc
    except pipeline.OllamaUnavailable as exc:
        raise AnalyzerError(503, "ANALYZER_OLLAMA_UNAVAILABLE", str(exc)) from exc
    except AnalyzerError:
        raise
    except Exception as exc:  # noqa: BLE001 — 引擎任何例外統一 500，不外洩細節
        logger.exception("analyze failed")
        raise AnalyzerError(500, "ANALYZER_INTERNAL_ERROR", "AI 分析時發生問題，請稍後再試。") from exc


@app.post("/internal/assist", dependencies=[Depends(require_token)])
def assist(payload: dict) -> dict:
    payload = payload or {}
    atype = payload.get("assignmentType")
    questions = payload.get("questions")
    answers = payload.get("answers")
    llm_config = payload.get("llmConfig")
    if atype not in assist_mod.QUESTION_TYPES:
        raise AnalyzerError(400, "ANALYZER_INVALID_REQUEST", f"不支援的題型：{atype}")
    if not isinstance(questions, list) or not questions or not all(isinstance(q, dict) for q in questions):
        raise AnalyzerError(400, "ANALYZER_INVALID_REQUEST", "questions 必須為非空陣列")
    if not isinstance(answers, dict):
        raise AnalyzerError(400, "ANALYZER_INVALID_REQUEST", "answers 必須為物件")
    if llm_config is not None and not isinstance(llm_config, dict):
        raise AnalyzerError(400, "ANALYZER_INVALID_REQUEST", "llmConfig 必須為物件")
    if assist_mod.needs_ai(atype, questions, answers) and not pipeline._uses_custom_provider(llm_config):
        ensure_ollama()
    try:
        return assist_mod.assist(atype, str(payload.get("passage") or ""), questions, answers, llm_config)
    except ValueError as exc:
        raise AnalyzerError(400, "ANALYZER_INVALID_REQUEST", str(exc)) from exc
    except llm_providers.ProviderRequestError as exc:
        raise AnalyzerError(503, "ANALYZER_OLLAMA_UNAVAILABLE", str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        logger.exception("assist failed")
        raise AnalyzerError(500, "ANALYZER_INTERNAL_ERROR", "AI 分析時發生問題，請稍後再試。") from exc


@app.post("/internal/chat", dependencies=[Depends(require_token)])
def chat(payload: dict) -> StreamingResponse:
    payload = payload or {}
    messages = payload.get("messages")
    llm_config = payload.get("llmConfig")
    if (
        not isinstance(messages, list)
        or not messages
        or not all(
            isinstance(m, dict) and m.get("role") in ("user", "assistant") and isinstance(m.get("content"), str)
            for m in messages
        )
        or messages[0]["role"] != "user"
        or messages[-1]["role"] != "user"
    ):
        raise AnalyzerError(400, "ANALYZER_INVALID_REQUEST", "messages 必須為非空陣列，且第一則與最後一則都是 user")
    if llm_config is not None and not isinstance(llm_config, dict):
        raise AnalyzerError(400, "ANALYZER_INVALID_REQUEST", "llmConfig 必須為物件")
    if not pipeline._uses_custom_provider(llm_config):
        ensure_ollama()
    try:
        turns = [{"role": m["role"], "content": m["content"]} for m in messages]
        events = chat_mod.chat(turns, llm_config)
        first = next(events)  # 等到第一段才開始回應，之前的錯誤才能用正確的狀態碼回報
    except ValueError as exc:
        raise AnalyzerError(400, "ANALYZER_INVALID_REQUEST", str(exc)) from exc
    except llm_providers.ProviderRequestError as exc:
        raise AnalyzerError(503, "ANALYZER_OLLAMA_UNAVAILABLE", str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        logger.exception("chat failed")
        raise AnalyzerError(500, "ANALYZER_INTERNAL_ERROR", "AI 分析時發生問題，請稍後再試。") from exc

    async def lines() -> AsyncIterator[str]:
        try:
            yield json.dumps(first) + "\n"
            async for event in iterate_in_threadpool(events):
                yield json.dumps(event) + "\n"
            yield json.dumps({"done": True}) + "\n"
        except llm_providers.ProviderRequestError as exc:  # 思考到一半就失敗
            yield json.dumps({"error": str(exc)}) + "\n"
        except Exception:  # noqa: BLE001 — 不回報的話 backend 會當成斷線，一直重新呼叫供應商
            logger.exception("chat stream failed")
            yield json.dumps({"error": "AI 回覆時發生問題，請再試一次。"}) + "\n"
        finally:
            events.close()  # 老師按停止時立刻斷開供應商，不再花額度

    return StreamingResponse(lines(), media_type="application/x-ndjson")


@app.post("/internal/extract-text", dependencies=[Depends(require_token)])
def extract_text_endpoint(file: UploadFile = File(...), llmConfig: Optional[str] = Form(None)) -> dict:
    # 同步函式：FastAPI 會放到執行緒跑，辨識時不會卡住其他請求
    data = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise AnalyzerError(400, "ANALYZER_FILE_TOO_LARGE", "檔案超過 20 MB，請壓縮或分成幾份。")
    llm_config = parse_llm_config(llmConfig)
    try:
        return extract.extract_text(data, file.filename or "", llm_config)
    except extract.ExtractError as exc:
        raise AnalyzerError(422, "ANALYZER_EXTRACT_FAILED", str(exc)) from exc
    except Exception as exc:  # noqa: BLE001 — 損壞的檔案會讓解析器丟出各種例外
        logger.exception("extract failed")
        raise AnalyzerError(422, "ANALYZER_EXTRACT_FAILED", "這個檔案讀不出來，可能已損壞。請換一份檔案，或直接把題目貼上。") from exc


@app.post("/internal/analyze-file", response_model=AnalyzeFileResponse, dependencies=[Depends(require_token)])
async def analyze_file_endpoint(
    file: UploadFile = File(...),
    language: str = Form("en"),
    spellCorrect: bool = Form(False),
    annotate: bool = Form(True),
    llmConfig: Optional[str] = Form(None),
) -> AnalyzeFileResponse:
    data = await file.read()
    filename = file.filename or ""

    parsed_llm_config = parse_llm_config(llmConfig)

    if len(data) > MAX_UPLOAD_BYTES:
        raise AnalyzerError(400, "ANALYZER_FILE_TOO_LARGE", "檔案超過 20MB")
    ensure_language(language)
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext not in ("pdf", "png", "jpg", "jpeg"):
        raise AnalyzerError(415, "ANALYZER_UNSUPPORTED_MEDIA_TYPE", "AI 只能分析 PDF、JPG、PNG 檔，這份檔案請直接下載批改。")
    if ext != "pdf" and not ocr_engine.HAS_OCR:
        raise AnalyzerError(415, "ANALYZER_UNSUPPORTED_MEDIA_TYPE", "這個站讀不了照片，請直接下載批改。")
    if not pipeline._uses_custom_provider(parsed_llm_config):
        ensure_ollama()

    try:
        return pipeline.analyze_file(
            data,
            filename,
            language,
            spell_correct=spellCorrect,
            annotate=annotate,
            llm_config=parsed_llm_config,
        )
    except pipeline._NoTextError as exc:
        raise AnalyzerError(422, "ANALYZER_OCR_NO_TEXT", "OCR 無法抽出文字，請確認掃描品質（建議 ≥200 DPI）") from exc
    except ValueError as exc:
        raise AnalyzerError(415, "ANALYZER_UNSUPPORTED_MEDIA_TYPE", str(exc)) from exc
    except pipeline.OllamaUnavailable as exc:
        raise AnalyzerError(503, "ANALYZER_OLLAMA_UNAVAILABLE", str(exc)) from exc
    except AnalyzerError:
        raise
    except Exception as exc:  # noqa: BLE001
        logger.exception("analyze-file failed")
        raise AnalyzerError(500, "ANALYZER_INTERNAL_ERROR", "AI 分析時發生問題，請稍後再試。") from exc
