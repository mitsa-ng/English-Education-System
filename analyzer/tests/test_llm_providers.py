"""多 AI 供應商（OpenAI / OpenRouter / Anthropic / Gemini / Custom / Ollama）與連線測試單元測試。"""

from __future__ import annotations

import json
from typing import Any, Dict

import pytest
import requests
from fastapi.testclient import TestClient

from app import llm_providers, main, pipeline

client = TestClient(main.app)


class _DummyResponse:
    def __init__(self, status_code: int, payload: Dict[str, Any]):
        self.status_code = status_code
        self._payload = payload
        self.text = json.dumps(payload)
        self.content = self.text.encode()

    def json(self) -> Dict[str, Any]:
        return self._payload

    def raise_for_status(self) -> None:
        if self.status_code >= 400:
            err = requests.HTTPError(f"{self.status_code} error", response=self)  # type: ignore[arg-type]
            raise err


def _sse(*events: Dict[str, Any]) -> _DummyResponse:
    res = _DummyResponse(200, {})
    res.content = "".join(
        f"event: {e['type']}\ndata: {json.dumps(e, ensure_ascii=False)}\n\n" for e in events
    ).encode()
    return res


@pytest.mark.parametrize(
    "provider,base_url,model,response_payload,expected_header",
    [
        (
            "openai",
            "https://api.openai.com/v1",
            "gpt-4o-mini",
            {"choices": [{"message": {"content": '[{"original":"go","type":"grammar","suggestion":"goes"}]'}}]},
            ("Authorization", "Bearer sk-test-key"),
        ),
        (
            "openrouter",
            "https://openrouter.ai/api/v1",
            "openai/gpt-4o-mini",
            {"choices": [{"message": {"content": '[{"original":"go","type":"grammar","suggestion":"goes"}]'}}]},
            ("Authorization", "Bearer sk-test-key"),
        ),
        (
            "custom",
            "https://api.deepseek.com/v1",
            "deepseek-chat",
            {"choices": [{"message": {"content": '[{"original":"go","type":"grammar","suggestion":"goes"}]'}}]},
            ("Authorization", "Bearer sk-test-key"),
        ),
        (
            "anthropic",
            "https://api.anthropic.com",
            "claude-3-5-haiku-latest",
            {"content": [{"type": "text", "text": '[{"original":"go","type":"grammar","suggestion":"goes"}]'}]},
            ("x-api-key", "sk-test-key"),
        ),
        (
            "gemini",
            "https://generativelanguage.googleapis.com/v1beta",
            "gemini-2.0-flash",
            {"candidates": [{"content": {"parts": [{"text": '[{"original":"go","type":"grammar","suggestion":"goes"}]'}]}}]},
            ("x-goog-api-key", "sk-test-key"),
        ),
    ],
)
def test_analyze_with_external_providers_bypasses_ollama(
    monkeypatch: pytest.MonkeyPatch,
    provider: str,
    base_url: str,
    model: str,
    response_payload: Dict[str, Any],
    expected_header: tuple[str, str],
) -> None:
    captured: Dict[str, Any] = {}

    def fake_post(url: str, headers: Dict[str, str] | None = None, json: Dict[str, Any] | None = None, timeout: int = 0):
        captured["url"] = url
        captured["headers"] = headers or {}
        captured["json"] = json
        return _DummyResponse(200, response_payload)

    # 確保不依賴本地 Ollama
    monkeypatch.setattr(pipeline, "check_ollama", lambda: False)
    monkeypatch.setattr(requests, "post", fake_post)

    res = client.post(
        "/internal/analyze",
        json={
            "text": "She go to school every day.",
            "language": "en",
            "llmConfig": {
                "provider": provider,
                "baseUrl": base_url,
                "apiKey": "sk-test-key",
                "model": model,
            },
        },
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert len(body["errors"]) == 1
    assert body["errors"][0]["original"] == "go"
    assert body["errors"][0]["suggestion"] == "goes"
    assert body["errors"][0]["type"] == "grammar"
    assert captured["headers"].get(expected_header[0]) == expected_header[1]


def test_connection_endpoint_success_and_error(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        requests,
        "post",
        lambda *args, **kwargs: _DummyResponse(200, {"choices": [{"message": {"content": "OK"}}]}),
    )
    ok_res = client.post(
        "/internal/test-connection",
        json={"llmConfig": {"provider": "openai", "apiKey": "sk-secret-value", "model": "gpt-4o-mini"}},
    )
    assert ok_res.status_code == 200
    assert ok_res.json()["ok"] is True
    assert ok_res.json()["provider"] == "openai"
    assert "sk-secret-value" not in ok_res.text

    monkeypatch.setattr(
        requests,
        "post",
        lambda *args, **kwargs: _DummyResponse(401, {"error": {"message": "Incorrect API key provided"}}),
    )
    fail_res = client.post(
        "/internal/test-connection",
        json={"llmConfig": {"provider": "openai", "apiKey": "sk-secret-value", "model": "gpt-4o-mini"}},
    )
    assert fail_res.status_code == 200
    assert fail_res.json()["ok"] is False
    assert "API 金鑰無效" in fail_res.json()["message"]
    assert "Incorrect API key" not in fail_res.text
    assert "sk-secret-value" not in fail_res.text


def test_connection_ollama_tags(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        requests,
        "get",
        lambda *args, **kwargs: _DummyResponse(200, {"models": [{"name": "phi3:latest"}]}),
    )
    res = client.post(
        "/internal/test-connection",
        json={"llmConfig": {"provider": "ollama", "baseUrl": "http://ollama:11434", "model": "phi3"}},
    )
    assert res.status_code == 200
    assert res.json()["ok"] is True
    assert "phi3" in res.json()["message"]


def test_invalid_base_url_scheme_rejected() -> None:
    res = llm_providers.test_provider_connection({"provider": "custom", "baseUrl": "file:///etc/passwd", "model": "x"})
    assert res["ok"] is False
    assert "http" in res["message"]


def test_chatgpt_oauth_responses_api_and_probe(monkeypatch: pytest.MonkeyPatch) -> None:
    captured: Dict[str, Any] = {}

    def fake_post(url: str, headers: Dict[str, str] | None = None, json: Dict[str, Any] | None = None, timeout: int = 0):
        captured["url"] = url
        captured["headers"] = headers or {}
        captured["json"] = json or {}
        return _sse(
            {"type": "response.output_text.delta", "delta": '[{"original":"go","type":"grammar",'},
            {"type": "response.output_text.delta", "delta": '"suggestion":"goes"}]'},
            {"type": "response.completed", "response": {}},
        )

    monkeypatch.setattr(pipeline, "check_ollama", lambda: False)
    monkeypatch.setattr(requests, "post", fake_post)

    res = client.post(
        "/internal/analyze",
        json={
            "text": "She go to school every day.",
            "language": "en",
            "llmConfig": {
                "provider": "chatgpt_oauth",
                "baseUrl": "https://api.openai.com/v1",
                "apiKey": "oauth-access-token-123",
                "model": "gpt-4o-mini",
            },
        },
    )
    assert res.status_code == 200, res.text
    assert captured["url"] == "https://api.openai.com/v1/responses"
    assert captured["headers"]["Authorization"] == "Bearer oauth-access-token-123"
    sent = captured["json"]
    assert sent["store"] is False and sent["stream"] is True and "max_output_tokens" not in sent
    assert "instructions" in sent and sent["input"][0]["role"] == "user"
    assert res.json()["errors"][0]["suggestion"] == "goes"

    # test-connection probe never leaks token
    probe = client.post(
        "/internal/test-connection",
        json={"llmConfig": {"provider": "chatgpt_oauth", "apiKey": "oauth-access-token-123", "model": "gpt-4o-mini"}},
    )
    assert probe.status_code == 200
    assert probe.json()["ok"] is True
    assert "oauth-access-token-123" not in probe.text


@pytest.mark.parametrize(
    "last_event,expected,calls",
    [
        ({"type": "response.failed", "response": {"error": {"code": "subscription_sharing_usage_limit_exceeded"}}}, "使用上限", 1),
        ({"type": "response.failed", "response": {"error": None}}, "沒有完成", 2),
        ({"type": "response.incomplete", "response": {}}, "沒有完成", 1),
        ({"type": "response.output_text.delta", "delta": "斷線"}, "沒有完成", 2),
    ],
)
def test_chatgpt_oauth_unfinished_stream_is_an_error(
    monkeypatch: pytest.MonkeyPatch, last_event: Dict[str, Any], expected: str, calls: int
) -> None:
    sent = []
    monkeypatch.setattr(llm_providers, "RETRY_DELAY_SECONDS", 0)
    monkeypatch.setattr(
        requests,
        "post",
        lambda *a, **k: sent.append(1) or _sse({"type": "response.output_text.delta", "delta": "一半"}, last_event),
    )
    cfg = llm_providers.resolve_llm_config({"provider": "chatgpt_oauth", "apiKey": "k"})
    with pytest.raises(llm_providers.ProviderRequestError, match=expected):
        llm_providers._call_provider_chat(cfg, "SYS", "hi")
    assert len(sent) == calls


@pytest.mark.parametrize("status,expected", [(429, "請等幾分鐘再試"), (402, "額度"), (410, "已停用"), (503, "暫時故障"), (418, "換一個模型")])
def test_provider_errors_are_readable(monkeypatch: pytest.MonkeyPatch, status: int, expected: str) -> None:
    monkeypatch.setattr(llm_providers, "RETRY_DELAY_SECONDS", 0)
    monkeypatch.setattr(
        requests, "post", lambda *a, **k: _DummyResponse(status, {"error": {"message": "Provider returned error"}})
    )
    res = client.post(
        "/internal/analyze",
        json={"text": "He go.", "llmConfig": {"provider": "openrouter", "apiKey": "k", "model": "m"}},
    )
    message = res.json()["error"]["message"]
    assert res.status_code == 503 and expected in message
    assert "HTTP" not in message and "Provider returned error" not in message


@pytest.mark.parametrize("status,calls", [(429, 2), (401, 1)])
def test_only_transient_errors_are_retried_once(monkeypatch: pytest.MonkeyPatch, status: int, calls: int) -> None:
    ok = _DummyResponse(200, {"choices": [{"message": {"content": "OK"}}]})
    replies = [_DummyResponse(status, {}), ok]
    seen = []
    monkeypatch.setattr(llm_providers, "RETRY_DELAY_SECONDS", 0)
    monkeypatch.setattr(requests, "post", lambda *a, **k: seen.append(1) or replies[len(seen) - 1])
    cfg = {"provider": "openrouter", "baseUrl": "https://x.test", "model": "m", "apiKey": "k"}
    if calls == 2:
        assert llm_providers._call_provider_chat(cfg, "s", "u") == "OK"
    else:
        with pytest.raises(llm_providers.ProviderRequestError):
            llm_providers._call_provider_chat(cfg, "s", "u")
    assert len(seen) == calls
