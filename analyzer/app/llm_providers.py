"""
llm_providers.py — 多 AI 供應商 HTTP 介面（使用既有 requests，零新增依賴）。

支援供應商：
  • ollama     — 本地或自訂 Ollama（/api/generate、/api/tags）
  • openai     — OpenAI Chat Completions（/chat/completions）
  • openrouter — OpenRouter Chat Completions（/chat/completions）
  • custom     — 任意 OpenAI 相容端點（DeepSeek / Groq / LM Studio / vLLM 等）
  • anthropic  — Anthropic Messages API（/v1/messages）
  • gemini     — Google Gemini API（/models/{model}:generateContent）

安全原則：絕不在日誌或錯誤訊息中輸出 apiKey。
"""

from __future__ import annotations

import json
import logging
import os
import time
from typing import Any, Dict, List, Optional, Union
from urllib.parse import urlparse

import requests

from .language_prompts import DEFAULT_LANGUAGE, get_system_prompt, normalize as normalize_language
from .nlp_engine import NLPEngine

logger = logging.getLogger(__name__)

VALID_PROVIDERS = {"ollama", "openai", "anthropic", "gemini", "openrouter", "custom", "chatgpt_oauth"}

DEFAULT_BASE_URLS: Dict[str, str] = {
    "ollama": os.environ.get("OLLAMA_URL", "http://localhost:11434"),
    "openai": "https://api.openai.com/v1",
    "openrouter": "https://openrouter.ai/api/v1",
    "anthropic": "https://api.anthropic.com",
    "gemini": "https://generativelanguage.googleapis.com/v1beta",
    "chatgpt_oauth": "https://api.openai.com/v1",
    "custom": "",
}

DEFAULT_MODELS: Dict[str, str] = {
    "ollama": os.environ.get("OLLAMA_MODEL", "phi3"),
    "openai": "gpt-4o-mini",
    "openrouter": "openrouter/free",
    "anthropic": "claude-3-5-haiku-latest",
    "gemini": "gemini-3.5-flash-lite",
    "chatgpt_oauth": "gpt-4o-mini",
    "custom": "gpt-4o-mini",
}


class ProviderRequestError(Exception):
    """外部 AI 供應商連線或回應失敗（不含敏感憑證）。"""

    def __init__(self, message: str, retryable: bool = False):
        super().__init__(message)
        self.retryable = retryable


_STATUS_MESSAGES: Dict[int, str] = {
    401: "AI 服務的 API 金鑰無效或已過期，請到「AI 設定」更新金鑰。",
    402: "AI 服務的額度已用完，請先儲值，或到「AI 設定」換一個服務或模型。",
    403: "這組 API 金鑰沒有權限使用目前的模型，請到「AI 設定」換一個模型或金鑰。",
    404: "目前設定的 AI 模型已停用，或你的帳號不能使用，請到「AI 設定」換一個模型。",
    408: "AI 服務回應太久。請稍後再試，或到「AI 設定」換一個較快的模型。",
    410: "目前設定的 AI 模型已停用，或你的帳號不能使用，請到「AI 設定」換一個模型。",
    413: "內容太長，AI 服務無法一次處理，請縮短內容或換一個模型。",
    429: "AI 服務目前太忙，或已達使用上限。請等幾分鐘再試；如果一直發生，請到「AI 設定」換一個模型。",
}

_STREAM_UNFINISHED = "AI 服務沒有完成這次的回覆，請稍後再試，或到「AI 設定」換一個模型。"


def describe_request_error(exc: requests.RequestException) -> str:
    """把供應商的 HTTP / 連線錯誤轉成使用者看得懂、知道下一步的說明。"""
    if isinstance(exc, requests.HTTPError) and exc.response is not None:
        status = exc.response.status_code
        if status in _STATUS_MESSAGES:
            return _STATUS_MESSAGES[status]
        if status >= 500:
            return "AI 服務暫時故障，請稍後再試。"
        return "AI 服務無法處理這次的要求，請到「AI 設定」確認模型設定，或換一個模型。"
    if isinstance(exc, requests.Timeout):
        return "AI 服務回應太久。請稍後再試，或到「AI 設定」換一個較快的模型。"
    return "連不上 AI 服務，請稍後再試，或到「AI 設定」確認服務網址。"


def _validate_base_url(url: str) -> str:
    cleaned = url.strip().rstrip("/")
    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("baseUrl 必須為有效的 http 或 https 網址")
    return cleaned


def resolve_llm_config(llm_config: Optional[Dict[str, Any]], model_override: Optional[str] = None) -> Dict[str, Any]:
    cfg = llm_config or {}
    provider = str(cfg.get("provider") or "ollama").strip().lower()
    if provider not in VALID_PROVIDERS:
        raise ValueError(f"不支援的 AI 供應商：{provider}")

    raw_base_url = str(cfg.get("baseUrl") or "").strip() or DEFAULT_BASE_URLS[provider]
    if not raw_base_url:
        raise ValueError("custom 供應商必須提供 baseUrl")
    base_url = _validate_base_url(raw_base_url)

    model = str(model_override or cfg.get("model") or DEFAULT_MODELS[provider]).strip()
    if not model:
        model = DEFAULT_MODELS[provider]

    api_key = str(cfg.get("apiKey") or "").strip()
    if provider in ("openai", "anthropic", "gemini", "openrouter", "chatgpt_oauth") and not api_key:
        raise ValueError(f"{provider} 供應商必須提供 API 金鑰或 OAuth 授權憑證")

    return {
        "provider": provider,
        "baseUrl": base_url,
        "model": model,
        "apiKey": api_key,
    }


RETRY_DELAY_SECONDS = 8


def _read_responses_stream(body: str, model: str) -> str:
    """取出 Responses API 串流的文字；只有收到 response.completed 才算成功。"""
    parts: List[str] = []
    for line in body.split("\n"):
        if not line.startswith("data:"):
            continue
        try:
            event = json.loads(line[5:])
        except ValueError:
            continue
        kind = event.get("type") if isinstance(event, dict) else None
        if kind == "response.output_text.delta":
            parts.append(str(event.get("delta") or ""))
        elif kind == "response.completed":
            return "".join(parts)
        elif kind in ("response.failed", "response.incomplete", "error"):
            code = ((event.get("response") or {}).get("error") or event).get("code")
            logger.warning("AI provider stream %s provider=chatgpt_oauth model=%s code=%s", kind, model, code)
            if code == "subscription_sharing_usage_limit_exceeded":
                raise ProviderRequestError(_STATUS_MESSAGES[429])
            raise ProviderRequestError(_STREAM_UNFINISHED, retryable=kind != "response.incomplete")
    raise ProviderRequestError(_STREAM_UNFINISHED, retryable=True)


def _call_provider_chat(cfg: Dict[str, Any], system_prompt: str, user_prompt: str, max_tokens: int = 2048, timeout: int = 90) -> str:
    """供應商短暫忙碌（429 / 5xx）時等一下重試一次；金鑰、模型錯誤與逾時不重試。"""
    try:
        return _call_provider_once(cfg, system_prompt, user_prompt, max_tokens, timeout)
    except ProviderRequestError as exc:
        if not exc.retryable:
            raise
        time.sleep(RETRY_DELAY_SECONDS)
        return _call_provider_once(cfg, system_prompt, user_prompt, max_tokens, timeout)


def _call_provider_once(cfg: Dict[str, Any], system_prompt: str, user_prompt: str, max_tokens: int, timeout: int) -> str:
    provider = cfg["provider"]
    base_url = cfg["baseUrl"]
    model = cfg["model"]
    api_key = cfg["apiKey"]

    try:
        if provider == "ollama":
            url = base_url if base_url.endswith("/api/generate") else f"{base_url}/api/generate"
            resp = requests.post(
                url,
                json={
                    "model": model,
                    "system": system_prompt,
                    "prompt": user_prompt,
                    "stream": False,
                    "options": {"temperature": 0.0, "num_predict": max_tokens},
                },
                timeout=timeout,
            )
            resp.raise_for_status()
            return str(resp.json().get("response", ""))

        if provider in ("openai", "openrouter", "custom"):
            url = base_url if base_url.endswith("/chat/completions") else f"{base_url}/chat/completions"
            headers = {"Content-Type": "application/json"}
            if api_key:
                headers["Authorization"] = f"Bearer {api_key}"
            if provider == "openrouter":
                headers["X-Title"] = "English Education System"
            resp = requests.post(
                url,
                headers=headers,
                json={
                    "model": model,
                    "temperature": 0.0,
                    "max_tokens": max_tokens,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                },
                timeout=timeout,
            )
            resp.raise_for_status()
            data = resp.json()
            choices = data.get("choices") or []
            if not choices:
                return ""
            return str((choices[0].get("message") or {}).get("content") or "")

        if provider == "anthropic":
            url = base_url if base_url.endswith("/v1/messages") else f"{base_url}/v1/messages"
            resp = requests.post(
                url,
                headers={
                    "Content-Type": "application/json",
                    "x-api-key": api_key,
                    "anthropic-version": "2023-06-01",
                },
                json={
                    "model": model,
                    "max_tokens": max_tokens,
                    "temperature": 0.0,
                    "system": system_prompt,
                    "messages": [{"role": "user", "content": user_prompt}],
                },
                timeout=timeout,
            )
            resp.raise_for_status()
            blocks = resp.json().get("content") or []
            return "".join(str(b.get("text", "")) for b in blocks if isinstance(b, dict))

        if provider == "chatgpt_oauth":
            url = base_url if base_url.endswith("/responses") else f"{base_url}/responses"
            resp = requests.post(
                url,
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {api_key}",
                },
                json={
                    "model": model,
                    "instructions": system_prompt,
                    "input": [{"role": "user", "content": user_prompt}],
                    # ChatGPT 訂閱額度只收 store=false、stream=true，且不接受 max_output_tokens 與 temperature
                    # shortcut: 串流時 timeout 只管兩段資料的間隔，總時間由 backend 的 270 秒上限把關，常逾時再加總時限
                    "store": False,
                    "stream": True,
                },
                timeout=timeout,
            )
            resp.raise_for_status()
            return _read_responses_stream(resp.content.decode("utf-8"), model)

        if provider == "gemini":
            url = f"{base_url}/models/{model}:generateContent"
            resp = requests.post(
                url,
                headers={
                    "Content-Type": "application/json",
                    "x-goog-api-key": api_key,
                },
                json={
                    "systemInstruction": {"parts": [{"text": system_prompt}]},
                    "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
                    "generationConfig": {"temperature": 0.0, "maxOutputTokens": max_tokens},
                },
                timeout=timeout,
            )
            resp.raise_for_status()
            candidates = resp.json().get("candidates") or []
            if not candidates:
                return ""
            parts = (candidates[0].get("content") or {}).get("parts") or []
            return "".join(str(p.get("text", "")) for p in parts if isinstance(p, dict))

        raise ValueError(f"不支援的 AI 供應商：{provider}")
    except requests.HTTPError as exc:
        status = exc.response.status_code if exc.response is not None else 0
        detail = ""
        if exc.response is not None:
            try:
                err_json = exc.response.json()
                err_obj = err_json.get("error") if isinstance(err_json, dict) else None
                if isinstance(err_obj, dict) and err_obj.get("message"):
                    detail = str(err_obj["message"])[:200]
                elif isinstance(err_obj, str):
                    detail = err_obj[:200]
                elif isinstance(err_json, dict):
                    detail = str(err_json.get("detail") or "")[:200]
            except Exception:
                detail = (exc.response.text or "")[:160]
        if api_key:
            detail = detail.replace(api_key, "***")
        logger.warning("AI provider error provider=%s model=%s status=%s detail=%s", provider, model, status, detail)
        raise ProviderRequestError(describe_request_error(exc), retryable=status == 429 or status >= 500) from exc
    except requests.RequestException as exc:
        logger.warning("AI provider unreachable provider=%s model=%s error=%s", provider, model, type(exc).__name__)
        raise ProviderRequestError(describe_request_error(exc)) from exc


class ExternalLLMEngine:
    """與 NLPEngine 相容的外部供應商分析引擎（重用既有切塊與三層容錯 JSON 解析）。"""

    def __init__(self, language: str = DEFAULT_LANGUAGE, llm_config: Optional[Dict[str, Any]] = None, model: Optional[str] = None):
        self.language = normalize_language(language)
        self.system_prompt = get_system_prompt(self.language)
        self.cfg = resolve_llm_config(llm_config, model_override=model)
        logger.info(
            "ExternalLLMEngine ready provider=%s model=%s lang=%s",
            self.cfg["provider"],
            self.cfg["model"],
            self.language,
        )

    def analyse_text(self, text: str) -> List[Dict[str, str]]:
        if not text or not text.strip():
            return []
        chunks = NLPEngine._chunk_text(text, self.language)
        seen = set()
        all_errors: List[Dict[str, str]] = []
        for chunk in chunks:
            raw_text = _call_provider_chat(self.cfg, self.system_prompt, chunk, max_tokens=2048, timeout=240)
            parsed = NLPEngine._parse(raw_text)
            validated = NLPEngine._validate(parsed, self.language)
            cleaned = NLPEngine._filter_useless(validated)
            cleaned = NLPEngine._filter_hallucinations(cleaned, chunk, self.language)
            for err in cleaned:
                key = (err.get("original", "").lower(), err.get("type", ""))
                if key not in seen:
                    seen.add(key)
                    all_errors.append(err)
        return all_errors

    def analyse(self, ocr_words: Union[list, dict]) -> List[Dict[str, str]]:
        text = NLPEngine._words_to_text(ocr_words, self.language)
        return self.analyse_text(text)


def test_provider_connection(llm_config: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """對指定 AI 供應商進行輕量連線測試，回傳 { ok, provider, model, latencyMs, message }。"""
    started = time.perf_counter()
    raw_provider = str((llm_config or {}).get("provider") or "ollama").strip().lower()
    raw_model = str((llm_config or {}).get("model") or DEFAULT_MODELS.get(raw_provider, "")).strip()
    try:
        cfg = resolve_llm_config(llm_config)
    except ValueError as exc:
        return {
            "ok": False,
            "provider": raw_provider,
            "model": raw_model,
            "latencyMs": int((time.perf_counter() - started) * 1000),
            "message": str(exc),
        }

    try:
        if cfg["provider"] == "ollama":
            base = cfg["baseUrl"].removesuffix("/api/generate")
            resp = requests.get(f"{base}/api/tags", timeout=8)
            resp.raise_for_status()
            models = [m.get("name", "") for m in (resp.json().get("models") or []) if isinstance(m, dict)]
            latency_ms = int((time.perf_counter() - started) * 1000)
            has_model = any(cfg["model"] in m for m in models)
            msg = (
                f"連線成功，已找到模型 {cfg['model']}"
                if has_model or not models
                else f"Ollama 已連線，但尚未下載模型 {cfg['model']}（可用：{', '.join(models[:3])}）"
            )
            return {
                "ok": True,
                "provider": cfg["provider"],
                "model": cfg["model"],
                "latencyMs": latency_ms,
                "message": msg,
            }

        _call_provider_once(cfg, "You are a connectivity check.", "Reply with OK.", max_tokens=8, timeout=15)
        latency_ms = int((time.perf_counter() - started) * 1000)
        return {
            "ok": True,
            "provider": cfg["provider"],
            "model": cfg["model"],
            "latencyMs": latency_ms,
            "message": f"連線成功（{cfg['provider']} / {cfg['model']}）",
        }
    except ProviderRequestError as exc:
        return {
            "ok": False,
            "provider": cfg["provider"],
            "model": cfg["model"],
            "latencyMs": int((time.perf_counter() - started) * 1000),
            "message": str(exc),
        }
    except requests.RequestException as exc:
        return {
            "ok": False,
            "provider": cfg["provider"],
            "model": cfg["model"],
            "latencyMs": int((time.perf_counter() - started) * 1000),
            "message": describe_request_error(exc),
        }
