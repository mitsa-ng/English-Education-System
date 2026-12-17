"""考卷檔案讀取：Word 用真檔，PDF 走 PyMuPDF，圖片以假的 OCR 結果驗版面還原。"""

import io
import pathlib
import zipfile

import fitz
import pytest
from fastapi.testclient import TestClient

from app import extract, ocr_engine, pipeline
from app.main import app

TEMPLATES = pathlib.Path(__file__).parents[2] / "frontend" / "public" / "templates"
NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'


def docx(body: str, numbering: str = "", extra: dict | None = None) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("word/document.xml", f"<w:document {NS}><w:body>{body}</w:body></w:document>")
        if numbering:
            z.writestr("word/numbering.xml", f"<w:numbering {NS}>{numbering}</w:numbering>")
        for name, data in (extra or {}).items():
            z.writestr(name, data)
    return buf.getvalue()


def para(text: str, num: str = "", level: int = 0) -> str:
    props = f'<w:pPr><w:numPr><w:ilvl w:val="{level}"/><w:numId w:val="{num}"/></w:numPr></w:pPr>' if num else ""
    return f"<w:p>{props}<w:r><w:t>{text}</w:t></w:r></w:p>"


def word(text: str, x: float, y: float) -> dict:
    return {"text": text, "x0": x, "x1": x + len(text) * 6, "y0": y, "y1": y + 10}


@pytest.mark.parametrize("sample", sorted(TEMPLATES.glob("*.docx")), ids=lambda p: p.stem)
def test_sample_docx_matches_sample_text(sample):
    result = extract.extract_text(sample.read_bytes(), sample.name)
    assert result["text"] == sample.with_suffix(".txt").read_text("utf-8").strip()


def test_docx_restores_automatic_numbers_options_and_underlined_blanks():
    numbering = """
      <w:abstractNum w:abstractNumId="7">
        <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl>
        <w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="upperLetter"/><w:lvlText w:val="(%2)"/></w:lvl>
      </w:abstractNum>
      <w:num w:numId="1"><w:abstractNumId w:val="7"/></w:num>
      <w:num w:numId="2"><w:abstractNumId w:val="7"/></w:num>
      <w:num w:numId="3"><w:abstractNumId w:val="7"/>
        <w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>"""
    blank = (
        '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>She</w:t></w:r>'
        '<w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t xml:space="preserve">    </w:t></w:r><w:r><w:t>home.</w:t></w:r></w:p>'
    )
    body = blank + para("go", "1", 1) + para("goes", "1", 1) + para("Next?", "2") + para("yes", "2", 1) + para("Again", "3")
    text = extract.extract_text(docx(body, numbering, {"word/media/image1.png": b"x"}), "a.docx")
    assert text["text"].split("\n") == ["1. She____home.", "(A) go", "(B) goes", "2. Next?", "(A) yes", "1. Again"]
    assert text["imageCount"] == 1


def test_docx_reads_table_cells_once_and_skips_textbox_fallback():
    mc = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"'
    box = f"<w:p><w:r><mc:AlternateContent {mc}><mc:Choice>{para('box')}</mc:Choice><mc:Fallback>{para('box')}</mc:Fallback></mc:AlternateContent></w:r></w:p>"
    table = f"<w:tbl><w:tr><w:tc>{para('(A) go')}</w:tc><w:tc>{para('(B) goes')}</w:tc></w:tr></w:tbl>"
    text = extract.extract_text(docx(table + box), "a.docx")["text"]
    assert [line for line in text.split("\n") if line] == ["(A) go", "(B) goes", "box"]


def test_lines_join_wrapped_text_keep_gaps_and_drop_page_numbers():
    lines = extract._to_lines(
        [
            word("1.", 10, 0), word("Why", 30, 1), word("was he so", 60, 0),
            word("late today?", 10, 14),
            word("a) bus", 10, 28), word("b) rain", 100, 28),
            word("Read this.", 10, 60),
            word("- 3 -", 10, 74),
        ]
    )
    assert lines == ["1. Why was he so late today?", "a) bus b) rain", "", "Read this."]


def test_two_column_page_reads_left_column_first():
    left = [word(t, 10, 40 + i * 14) for i, t in enumerate(["1. One", "(A) a", "(B) b", "2. Two", "(A) c"])]
    right = [word(t, 310, 40 + i * 14) for i, t in enumerate(["3. Three", "(A) d", "(B) e", "4. Four", "(A) a much longer option that fills the column"])]
    title = {"text": "Midterm Exam", "x0": 200, "x1": 420, "y0": 5, "y1": 20}
    columns = extract._columns([title, *left, *right])
    assert [[w["text"] for w in c][0] for c in columns] == ["Midterm Exam", "1. One", "3. Three"]
    # 單欄：選項排成左右兩邊，不能當成雙欄
    single = [word(f"{i}. Question text", 10, i * 30) for i in range(1, 7)]
    single += [word("(B) x", 310, i * 30 + 14) for i in range(1, 7)]
    assert len(extract._columns(single)) == 1


def test_digital_pdf_big5_text_and_unreadable_files():
    doc = fitz.open()
    doc.new_page().insert_text((50, 80), "1. She likes to read books at home every day.\n(A) yes (B) no\nAnswer: A and that is all for now", fontsize=12)
    text = extract.extract_text(doc.tobytes(), "exam.PDF")["text"]
    assert text.startswith("1. She likes to read books at home every day.\n(A) yes (B) no")

    assert extract.extract_text("1. 第一題".encode("cp950"), "a.txt")["text"] == "1. 第一題"
    for data, name, message in [
        (b"x", "a.doc", ".docx"),
        (b"x", "a.ppt", ".pptx"),
        (b"x", "a.exe", "只支援"),
        (b"not a zip", "a.pptx", "PowerPoint 檔打不開"),
        (b"not a zip", "a.docx", "打不開"),
        (docx(para(" ")), "a.docx", "讀不到文字"),
    ]:
        with pytest.raises(extract.ExtractError, match=message):
            extract.extract_text(data, name)


def test_too_many_pages_is_refused_before_ocr(monkeypatch):
    monkeypatch.setattr(extract, "MAX_PAGES", 1)
    monkeypatch.setattr(pipeline, "build_ocr_engine", lambda *_: pytest.fail("不該開始辨識"))
    doc = fitz.open()
    doc.new_page()
    doc.new_page()
    with pytest.raises(extract.ExtractError, match="最多讀 1 頁"):
        extract.extract_text(doc.tobytes(), "a.pdf")


def test_endpoint_requires_token_and_reports_bad_files(monkeypatch):
    monkeypatch.setattr("app.main.INTERNAL_TOKEN", "t")
    upload = lambda name, data: {"file": (name, data)}  # noqa: E731
    assert TestClient(app).post("/internal/extract-text", files=upload("a.txt", b"1. x")).status_code == 401
    client = TestClient(app, headers={"X-Internal-Token": "t"})
    assert client.post("/internal/extract-text", files=upload("a.txt", b"1. x")).json() == {"text": "1. x", "imageCount": 0}
    broken = client.post("/internal/extract-text", files=upload("a.pdf", b"garbage"))
    assert broken.status_code == 422 and "讀不出來" in broken.json()["error"]["message"]


def test_without_ocr_engine_reads_digital_pdf_and_explains_photos(monkeypatch):
    monkeypatch.setattr(ocr_engine, "HAS_OCR", False)
    doc = fitz.open()
    doc.new_page().insert_text((72, 72), "1. She ____ a book.")
    assert "She ____ a book." in extract.extract_text(doc.tobytes(), "a.pdf")["text"]
    scanned = fitz.open()
    scanned.new_page().draw_line((72, 72), (200, 72))
    for data, name in ((b"x", "a.png"), (scanned.tobytes(), "b.pdf")):
        with pytest.raises(extract.ExtractError, match="連結 AI 服務"):
            extract.extract_text(data, name)
    # 有一頁讀得到時照讀，並告訴老師有一頁沒有讀入
    doc.insert_pdf(scanned)
    assert extract.extract_text(doc.tobytes(), "a.pdf")["imageCount"] == 1


def pptx(slides: dict[int, str], order: list[int], media: int = 0) -> bytes:
    a = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
    p = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
    r = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
    ids = "".join(f'<p:sldId id="{256 + n}" r:id="rId{n}"/>' for n in order)
    rels = "".join(f'<Relationship Id="rId{n}" Target="slides/slide{n}.xml"/>' for n in slides)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("ppt/presentation.xml", f"<p:presentation {p} {r}><p:sldIdLst>{ids}</p:sldIdLst></p:presentation>")
        z.writestr("ppt/_rels/presentation.xml.rels", f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{rels}</Relationships>')
        for n, body in slides.items():
            z.writestr(f"ppt/slides/slide{n}.xml", f"<p:sld {p} {a}>{body}</p:sld>")
        for i in range(media):
            z.writestr(f"ppt/media/image{i}.png", b"x")
    return buf.getvalue()


def test_pptx_reads_slides_in_presentation_order_with_tables_and_images():
    title = "<a:p><a:r><a:t>Unit 3</a:t></a:r><a:br/><a:r><a:t>Food</a:t></a:r></a:p><a:p><a:endParaRPr/></a:p>"
    table = "<a:tbl><a:tr><a:tc><a:txBody><a:p><a:r><a:t>apple</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:p><a:r><a:t>蘋果</a:t></a:r></a:p></a:txBody></a:tc></a:tr></a:tbl>"
    result = extract.extract_text(pptx({1: title, 2: table}, order=[2, 1], media=2), "slides.PPTX")
    assert result["text"] == "apple\n蘋果\n\nUnit 3\nFood"
    assert result["imageCount"] == 2


def test_pptx_total_xml_size_is_capped(monkeypatch):
    monkeypatch.setattr(extract, "MAX_XML_BYTES", 1000)
    one = "<a:p><a:r><a:t>" + "x" * 400 + "</a:t></a:r></a:p>"
    with pytest.raises(extract.ExtractError, match="太大"):
        extract.extract_text(pptx({1: one, 2: one, 3: one}, order=[1, 2, 3]), "a.pptx")
