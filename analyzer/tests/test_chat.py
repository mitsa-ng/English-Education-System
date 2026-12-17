"""教師 AI 助教：各供應商多輪請求內容、單一提示請求不變、/internal/chat 的驗證與錯誤。"""

from __future__ import annotations

import asyncio
import json
import re
from datetime import date

import pytest
import requests
from urllib3.exceptions import ReadTimeoutError
from fastapi.testclient import TestClient

from app import chat as chat_mod, main, pipeline
from app.llm_providers import ProviderRequestError, _call_provider_chat, describe_request_error, resolve_llm_config
from tests.test_llm_providers import _DummyResponse

client = TestClient(main.app)
TURNS = [
    {"role": "user", "content": "出三題"},
    {"role": "assistant", "content": "好"},
    {"role": "user", "content": "再難一點"},
]


class _Stream:
    """串流回應：每個 bytes 是一次收到的資料，可以切在一行中間。"""

    def __init__(self, *chunks, status=200, broken=False):
        self._res = requests.Response()
        self._res.status_code = status
        self._chunks, self._broken = chunks, broken
        self._res.iter_content = self._iter

    def _iter(self, **_kwargs):
        yield from self._chunks
        if self._broken:
            raise requests.exceptions.ChunkedEncodingError("cut")

    def __enter__(self):
        return self._res

    def __exit__(self, *_exc):
        return None


def _post(monkeypatch, payload, status=200):
    seen = {}

    def fake_post(url, headers=None, json=None, timeout=0):
        seen.update(url=url, json=json, timeout=timeout)
        return _DummyResponse(status, payload)

    monkeypatch.setattr(requests, "post", fake_post)
    return seen


def _stream(monkeypatch, *responses):
    """依序回應每次 requests.post；回傳最後一次請求的內容。"""
    seen, queue = {"calls": 0}, list(responses)

    def fake_post(url, headers=None, json=None, timeout=0, stream=False):
        assert stream
        seen.update(url=url, json=json, timeout=timeout, calls=seen["calls"] + 1)
        return queue.pop(0)

    monkeypatch.setattr(requests, "post", fake_post)
    monkeypatch.setattr(chat_mod.time, "sleep", lambda _s: None)
    return seen


def _line(event, provider="openai"):
    text = json.dumps(event, ensure_ascii=False)
    return (text + "\n" if provider == "ollama" else f"data: {text}\n\n").encode()


# 每個供應商的一段文字事件；stop 是結束原因
def _event(provider, text, stop=None):
    return _line({
        "ollama": {"message": {"content": text}, "done_reason": stop},
        "anthropic": {"type": "message_delta" if stop else "content_block_delta", "delta": {"text": text, "stop_reason": stop}},
        "gemini": {"candidates": [{"content": {"parts": [{"text": text}]}, "finishReason": stop}]},
    }.get(provider, {"choices": [{"delta": {"content": text}, "finish_reason": stop}]}), provider)


def _cfg(provider, base_url=""):
    return {"provider": provider, "apiKey": "k", "baseUrl": base_url or ("http://o.test:11434" if provider == "ollama" else "")}


def _reply(cfg):
    return [event["delta"] for event in chat_mod.chat(TURNS, cfg)]


@pytest.mark.parametrize("provider", ["openai", "openrouter", "custom"])
def test_openai_family_sends_system_then_turns_without_temperature(monkeypatch, provider):
    seen = _stream(monkeypatch, _Stream(_event(provider, "你"), _event(provider, "好", "stop"), b"data: [DONE]\n\n"))
    assert _reply(_cfg(provider, "https://x.test/v1")) == ["你", "好"]
    body = seen["json"]
    assert body["messages"][0]["content"].startswith(chat_mod.SYSTEM_PROMPT[:200]) and body["messages"][1:] == TURNS
    limit = "max_completion_tokens" if provider == "openai" else "max_tokens"
    assert "temperature" not in body and body["stream"] is True and body[limit] == (16000 if provider == "openai" else 4096) and seen["timeout"] == 240


def test_anthropic_sends_turns_as_messages(monkeypatch):
    start = b"event: message_start\n" + _line({"type": "message_start", "message": {}})
    seen = _stream(monkeypatch, _Stream(start, _event("anthropic", "ok"), _event("anthropic", "", "end_turn")))
    assert _reply(_cfg("anthropic")) == ["ok"]
    assert seen["json"]["messages"] == TURNS and "temperature" not in seen["json"]


def test_chatgpt_oauth_sends_turns_as_input(monkeypatch):
    seen = _stream(monkeypatch, _Stream(
        _line({"type": "response.output_text.delta", "delta": "好"}),
        _line({"type": "response.output_text.delta", "delta": "的"}),
        _line({"type": "response.completed"}),
    ))
    assert _reply(_cfg("chatgpt_oauth")) == ["好", "的"]
    assert seen["json"]["input"] == TURNS and seen["json"]["store"] is False


def test_gemini_uses_model_role_for_assistant(monkeypatch):
    seen = _stream(monkeypatch, _Stream(_event("gemini", "ok", "STOP")))
    assert _reply(_cfg("gemini")) == ["ok"]
    assert seen["url"].endswith(":streamGenerateContent?alt=sse")
    assert [c["role"] for c in seen["json"]["contents"]] == ["user", "model", "user"]


@pytest.mark.parametrize("base_url", ["http://o.test:11434", "http://o.test:11434/api/generate"])
def test_ollama_turns_use_api_chat(monkeypatch, base_url):
    seen = _stream(monkeypatch, _Stream(_event("ollama", "ok", "stop")))
    assert _reply(_cfg("ollama", base_url)) == ["ok"]
    assert seen["url"] == "http://o.test:11434/api/chat"


def test_characters_split_across_chunks_stay_whole(monkeypatch):
    data = _event("openai", "\n \n停課") + _event("openai", "通知")
    _stream(monkeypatch, _Stream(*(data[i:i + 1] for i in range(len(data)))))
    assert _reply(_cfg("openai")) == ["停課", "通知"]


@pytest.mark.parametrize("provider,reason", [("openai", "length"), ("anthropic", "max_tokens"), ("gemini", "MAX_TOKENS"), ("ollama", "length")])
def test_cut_off_reply_tells_the_teacher(monkeypatch, provider, reason):
    _stream(monkeypatch, _Stream(_event(provider, "```\n放到: 考試\n\n1. What"), _event(provider, " does", reason)))
    reply = "".join(_reply(_cfg(provider)))
    # 說明在程式碼區塊外面，才不會被放進表單
    assert reply.startswith("```\n放到: 考試\n\n1. What does\n```\n") and "長度上限" in reply
    _stream(monkeypatch, _Stream(_event(provider, "", reason)))
    with pytest.raises(ProviderRequestError, match="長度上限"):
        _reply(_cfg(provider))


def test_retries_only_before_the_first_word(monkeypatch):
    seen = _stream(monkeypatch, _Stream(b"{}", status=429), _Stream(_event("openai", "ok")))
    assert _reply(_cfg("openai")) == ["ok"] and seen["calls"] == 2
    seen = _stream(monkeypatch, _Stream(b"{}", status=401))
    with pytest.raises(ProviderRequestError, match="金鑰"):
        _reply(_cfg("openai"))
    assert seen["calls"] == 1
    stalled = requests.ConnectionError(ReadTimeoutError(None, None, "Read timed out."))
    assert "回應太久" in describe_request_error(stalled)
    for broken in (_Stream(_event("openai", "寫到一半"), broken=True), _Stream(_event("openai", "寫到一半"), _line({"error": {"message": "x"}}))):
        seen = _stream(monkeypatch, broken)
        reply = _reply(_cfg("openai"))
        assert reply[0] == "寫到一半" and reply[1].startswith("\n\n（") and seen["calls"] == 1


def test_string_prompt_requests_are_unchanged(monkeypatch):
    seen = _post(monkeypatch, {"choices": [{"message": {"content": "ok"}}]})
    _call_provider_chat(resolve_llm_config(_cfg("openai")), "SYS", "hi")
    assert seen["json"] == {
        "model": "gpt-4o-mini",
        "temperature": 0.0,
        "max_tokens": 2048,
        "messages": [{"role": "system", "content": "SYS"}, {"role": "user", "content": "hi"}],
    }
    assert list(seen["json"]) == ["model", "temperature", "max_tokens", "messages"]
    seen = _post(monkeypatch, {"response": "ok"})
    _call_provider_chat(resolve_llm_config(_cfg("ollama")), "SYS", "hi")
    assert seen["url"].endswith("/api/generate") and seen["json"]["prompt"] == "hi"
    seen = _post(monkeypatch, {"content": [{"text": "ok"}]})
    _call_provider_chat(resolve_llm_config(_cfg("anthropic")), "SYS", "hi")
    assert seen["json"]["messages"] == [{"role": "user", "content": "hi"}] and seen["json"]["temperature"] == 0.0


def test_chat_endpoint_validation(monkeypatch):
    monkeypatch.setattr(main, "INTERNAL_TOKEN", "")
    user, bot = {"role": "user", "content": "a"}, {"role": "assistant", "content": "b"}
    for body in [
        {},
        {"messages": []},
        {"messages": [bot, user]},
        {"messages": [user, bot]},
        {"messages": [{"role": "system", "content": "x"}]},
        {"messages": [{"role": "user", "content": 1}]},
        {"messages": [user], "llmConfig": "x"},
    ]:
        res = client.post("/internal/chat", json=body)
        assert res.status_code == 400 and res.json()["error"]["code"] == "ANALYZER_INVALID_REQUEST", body
    monkeypatch.setattr(pipeline, "check_ollama", lambda: False)
    assert client.post("/internal/chat", json={"messages": [user]}).status_code == 503


def test_chat_endpoint_streams_and_reports_errors_before_the_first_word(monkeypatch):
    monkeypatch.setattr(main, "INTERNAL_TOKEN", "")
    body = {"messages": [{"role": "user", "content": "hi"}], "llmConfig": {"provider": "openai", "apiKey": "k"}}
    seen = _stream(monkeypatch, _Stream(_event("openai", " 你"), _event("openai", "好")))
    res = client.post("/internal/chat", json=body)
    assert res.status_code == 200
    assert [json.loads(line) for line in res.text.splitlines()] == [{"delta": "你"}, {"delta": "好"}, {"done": True}]
    assert re.search(r"\n- \d{4}-\d{2}-\d{2}：今天、這週[一二三四五六日]\n", seen["json"]["messages"][0]["content"])

    for failing, words in [(_Stream(_event("openai", "  ")), "沒有回覆"), (_Stream(b"{}", status=404), "已停用")]:
        _stream(monkeypatch, failing)
        res = client.post("/internal/chat", json=body)
        assert res.status_code == 503 and res.json()["error"]["code"] == "ANALYZER_OLLAMA_UNAVAILABLE"
        assert words in res.json()["error"]["message"]


def test_closing_the_response_closes_the_provider_stream(monkeypatch):
    stream = _Stream(*(_event("openai", "字") for _ in range(50)))
    left = []
    monkeypatch.setattr(_Stream, "__exit__", lambda self, *exc: left.append(exc[0]))
    _stream(monkeypatch, stream)
    real, kept = chat_mod.chat, []  # 留著參照，才不會靠垃圾回收關掉
    monkeypatch.setattr(chat_mod, "chat", lambda *a: kept.append(real(*a)) or kept[-1])

    async def read_one_then_leave():
        body = main.chat({"messages": TURNS[:1], "llmConfig": _cfg("openai")}).body_iterator
        await body.__anext__()
        await body.__anext__()
        await body.aclose()

    asyncio.run(read_one_then_leave())
    assert left == [GeneratorExit]


@pytest.mark.parametrize("provider,event", [
    ("custom", {"choices": [{"delta": {"reasoning_content": "想"}}]}),
    ("openrouter", {"choices": [{"delta": {"reasoning": "想", "content": ""}}]}),
    ("ollama", {"message": {"thinking": "想", "content": ""}}),
])
def test_thinking_is_sent_separately_and_errors_after_it_are_reported(monkeypatch, provider, event):
    monkeypatch.setattr(main, "INTERNAL_TOKEN", "")
    cfg = _cfg(provider, "http://o.test")
    _stream(monkeypatch, _Stream(_line(event, provider), _event(provider, "好")))
    assert list(chat_mod.chat(TURNS, cfg)) == [{"thinking": "想"}, {"delta": "好"}]

    _stream(monkeypatch, _Stream(_line(event, provider)))
    res = client.post("/internal/chat", json={"messages": TURNS, "llmConfig": cfg})
    lines = [json.loads(line) for line in res.text.splitlines()]
    assert lines[0] == {"thinking": "想"} and "沒有回覆" in lines[1]["error"] and len(lines) == 2


def test_calendar_covers_this_week_and_next():
    prompt = chat_mod._system_prompt(date(2026, 12, 17))
    assert "2099" not in prompt and "開放時間: 2026-12-23 08:10" in prompt
    lines = prompt.removesuffix(chat_mod.REMINDER).splitlines()[-11:]
    assert lines[0] == "- 2026-12-17：今天、這週四"
    assert lines[3:7] == ["- 2026-12-20：這週日", "- 2026-12-21：下週一", "- 2026-12-22：下週二", "- 2026-12-23：下週三"]
    assert lines[-1] == "- 2026-12-27：下週日"
    assert chat_mod._system_prompt(date(2026, 12, 27)).removesuffix(chat_mod.REMINDER).endswith("- 2026-12-27：今天、這週日\n" + "\n".join(
        f"- {d}" for d in ["2026-12-28：明天、下週一", "2026-12-29：後天、下週二", "2026-12-30：下週三", "2026-12-31：下週四", "2027-01-01：下週五", "2027-01-02：下週六", "2027-01-03：下週日"]
    ))


def test_unexpected_error_mid_stream_is_reported_not_dropped(monkeypatch):
    monkeypatch.setattr(main, "INTERNAL_TOKEN", "")
    _stream(monkeypatch, _Stream(_event("openai", "好"), _line({"choices": ["壞掉的資料"]})))
    res = client.post("/internal/chat", json={"messages": TURNS, "llmConfig": _cfg("openai")})
    lines = [json.loads(line) for line in res.text.splitlines()]
    assert lines[0] == {"delta": "好"} and "發生問題" in lines[-1]["error"]
