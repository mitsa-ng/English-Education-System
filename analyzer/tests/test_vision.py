"""沒有文字辨識的站：用老師連結的 AI 服務讀照片與掃描頁。"""

from __future__ import annotations

import base64
import io
import json

import fitz
import pytest
import requests
from fastapi.testclient import TestClient
from PIL import Image

from app import extract, main, ocr_engine, vision
from app.llm_providers import ProviderRequestError
from tests.test_chat import _Stream

OPENAI = {"provider": "openai", "apiKey": "k", "model": "m"}


@pytest.fixture(autouse=True)
def cloud(monkeypatch):
    monkeypatch.setattr(ocr_engine, "HAS_OCR", False)
    monkeypatch.setattr(vision.time, "sleep", lambda _s: None)


def reply(text: str, reason: str = "stop") -> bytes:
    return ("data: " + json.dumps({"choices": [{"delta": {"content": text}, "finish_reason": reason}]}) + "\n\n").encode()


def photo(width=3000, height=2000, fmt="JPEG", orientation=None, **kw) -> bytes:
    out = io.BytesIO()
    exif = Image.Exif()
    if orientation:
        exif[274] = orientation
    Image.new(kw.pop("mode", "RGB"), (width, height), **kw).save(out, fmt, exif=exif)
    return out.getvalue()


def sent_image(body: dict) -> Image.Image:
    url = body["messages"][1]["content"][1]["image_url"]["url"]
    return Image.open(io.BytesIO(base64.b64decode(url.split(",")[1])))


def test_photo_is_shrunk_turned_upright_and_copied(monkeypatch):
    bodies = []
    monkeypatch.setattr(requests, "post", lambda url, json, **_k: bodies.append(json) or _Stream(reply("```\n1. She ____ [圖]\n```")))
    result = extract.extract_text(photo(orientation=6), "a.jpg", OPENAI)
    assert result == {"text": "1. She ____ [圖]", "imageCount": 1, "readByAi": True}
    assert sent_image(bodies[0]).size == (1333, 2000)  # 手機直拍：像素是橫的


def test_transparent_png_gets_a_white_background(monkeypatch):
    bodies = []
    monkeypatch.setattr(requests, "post", lambda url, json, **_k: bodies.append(json) or _Stream(reply("x")))
    extract.extract_text(photo(50, 50, "PNG", mode="RGBA", color=(0, 0, 0, 0)), "a.png", OPENAI)
    assert sent_image(bodies[0]).getpixel((5, 5)) == (255, 255, 255)


def test_huge_png_is_refused_before_decoding():
    with pytest.raises(extract.ExtractError, match="尺寸太大"):
        extract.extract_text(photo(5000, 4001, "PNG", mode="1"), "a.png", OPENAI)


def test_pdf_sends_only_scanned_pages_and_keeps_page_order(monkeypatch):
    doc = fitz.open()
    for i in range(4):
        page = doc.new_page()
        if i in (0, 3):
            page.insert_text((72, 72), f"Digital page {i}.")
        elif i == 1:
            page.insert_image(page.rect, stream=photo(300, 400))
    calls = []
    monkeypatch.setattr(requests, "post", lambda *_a, **_k: calls.append(1) or _Stream(reply("Scanned page.")))
    text = extract.extract_text(doc.tobytes(), "a.pdf", OPENAI)["text"]
    assert len(calls) == 1  # 第 3 頁空白，不花額度
    assert [text.index(t) for t in ("page 0", "Scanned", "page 3")] == sorted(text.index(t) for t in ("page 0", "Scanned", "page 3"))


def test_too_many_scanned_pages_is_refused_before_calling_ai(monkeypatch):
    monkeypatch.setattr(requests, "post", lambda *_a, **_k: pytest.fail("不該呼叫 AI"))
    doc = fitz.open()
    for _ in range(vision.MAX_PAGES + 1):
        doc.new_page().draw_line((0, 0), (9, 9))
    with pytest.raises(extract.ExtractError, match="11 頁"):
        extract.extract_text(doc.tobytes(), "a.pdf", OPENAI)


@pytest.mark.parametrize(
    "stream,match",
    [
        (_Stream(b"{}", status=400), "看得懂圖片的模型"),
        (_Stream(b"{}", status=401), "金鑰無效"),
        (_Stream(reply("", "length")), "還沒抄完"),
        (_Stream(reply("1. Half", "length")), "還沒抄完"),
        (_Stream(reply("")), "沒有回覆"),
        (_Stream(reply("NO_TEXT")), "讀不到文字"),
    ],
)
def test_failures_are_reported_not_returned_as_text(monkeypatch, stream, match):
    monkeypatch.setattr(requests, "post", lambda *_a, **_k: stream)
    with pytest.raises(extract.ExtractError, match=match):
        extract.extract_text(photo(40, 40), "a.jpg", OPENAI)


def test_busy_service_is_retried_once(monkeypatch):
    replies = [_Stream(b"{}", status=429), _Stream(reply("ok"))]
    monkeypatch.setattr(requests, "post", lambda *_a, **_k: replies.pop(0))
    assert extract.extract_text(photo(40, 40), "a.jpg", OPENAI)["text"] == "ok"


def test_stops_reading_when_time_is_up(monkeypatch):
    monkeypatch.setattr(vision, "TOTAL_SECONDS", -1)
    monkeypatch.setattr(requests, "post", lambda *_a, **_k: _Stream(reply("1. x")))
    with pytest.raises(extract.ExtractError, match="太久"):
        extract.extract_text(photo(40, 40), "a.jpg", OPENAI)


def test_each_provider_gets_its_own_image_format(monkeypatch):
    seen = {}
    monkeypatch.setattr(requests, "post", lambda url, json, **_k: seen.update(body=json) or _Stream(status=500))
    data = base64.b64encode(b"jpg").decode()

    def body(provider):
        with pytest.raises(ProviderRequestError):
            vision.read_images([b"jpg"], {"provider": provider, "apiKey": "k", "baseUrl": "http://x"})
        return seen["body"]

    assert body("ollama")["messages"][1]["images"] == [data]
    assert body("anthropic")["messages"][0]["content"][0]["source"] == {"type": "base64", "media_type": "image/jpeg", "data": data}
    assert body("gemini")["contents"][0]["parts"][0] == {"inlineData": {"mimeType": "image/jpeg", "data": data}}
    for provider in ("openai", "openrouter", "custom"):
        assert body(provider)["messages"][1]["content"][1]["image_url"]["url"] == f"data:image/jpeg;base64,{data}"
    with pytest.raises(ProviderRequestError, match="ChatGPT 帳號"):
        vision.read_images([b"jpg"], {"provider": "chatgpt_oauth", "apiKey": "k"})


def test_site_with_ocr_never_sends_photos_out(monkeypatch):
    from app import pipeline

    monkeypatch.setattr(ocr_engine, "HAS_OCR", True)
    monkeypatch.setattr(requests, "post", lambda *_a, **_k: pytest.fail("照片不該送出去"))
    word = {"text": "local", "box": [[0, 0], [50, 0], [50, 10], [0, 10]]}
    monkeypatch.setattr(pipeline, "build_ocr_engine", lambda *_a: type("E", (), {"process_page": lambda self, _p: [word]})())
    assert extract.extract_text(photo(40, 40), "a.jpg", OPENAI) == {"text": "local", "imageCount": 0}


def test_endpoint_passes_the_ai_settings(monkeypatch):
    monkeypatch.setattr(main, "INTERNAL_TOKEN", "t", raising=False)
    monkeypatch.setattr(requests, "post", lambda *_a, **_k: _Stream(reply("1. x")))
    client = TestClient(main.app, headers={"X-Internal-Token": "t"})
    send = lambda cfg: client.post("/internal/extract-text", files={"file": ("a.jpg", photo(40, 40))}, data={"llmConfig": cfg})
    assert send(json.dumps(OPENAI)).json()["readByAi"] is True
    assert send("[1]").status_code == 400
