"""
extract.py — 把老師的考卷與教材檔案（Word、PowerPoint、PDF、圖片、純文字）轉成可貼進題目欄的文字。

只負責還原文字與分行；題目格式由前端 utils/questions.ts 解析，老師確認後才存檔。
"""

from __future__ import annotations

import io
import re
import zipfile
from typing import Any, Dict, Iterator, List, Optional
from xml.etree import ElementTree

from . import ocr_engine, vision
from .llm_providers import ProviderRequestError

MAX_PAGES = 30
MAX_XML_BYTES = 10 * 1024 * 1024  # 解析後約佔 12 倍記憶體
IMAGE_EXTS = {"png", "jpg", "jpeg"}
NO_OCR = "這個站要先連結 AI 服務，才能讀照片和掃描檔。請到「AI 服務設定」連結，或改用 Word、TXT 或由 Word 轉出的 PDF。"
SUPPORTED = {"docx", "pptx", "pdf", "txt"} | IMAGE_EXTS


class ExtractError(Exception):
    """訊息直接給老師看。"""


# ── Word ─────────────────────────────────────────────────────────────────────

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
FALLBACK = "{http://schemas.openxmlformats.org/markup-compatibility/2006}Fallback"
CHINESE = "零一二三四五六七八九十"


def _format_number(n: int, fmt: str) -> str:
    if fmt in ("upperLetter", "lowerLetter"):
        letter = chr(65 + (n - 1) % 26)
        return letter if fmt == "upperLetter" else letter.lower()
    if fmt.startswith(("chinese", "taiwanese", "ideograph")):
        return CHINESE[n] if n <= 10 else f"十{CHINESE[n - 10]}" if n < 20 else str(n)
    return str(n)


class _Numbering:
    """Word 自動編號只存在樣式裡，不在文字裡；不還原的話題號和選項代號都會不見。"""

    def __init__(self, numbering: ElementTree.Element | None, styles: ElementTree.Element | None):
        self.levels: Dict[str, Dict[int, Dict[str, Any]]] = {}
        self.style_num: Dict[str, ElementTree.Element] = {}
        # 計數跟著 abstractNum 走（Word 的規則）：不同 numId 共用同一個清單時會接續編號
        self.list_of: Dict[str, str] = {}
        self.restarts: Dict[str, Dict[int, int]] = {}
        self.counters: Dict[str, Dict[int, int]] = {}
        if numbering is not None:
            abstract = {a.get(f"{W}abstractNumId"): a for a in numbering.findall(f"{W}abstractNum")}
            for num in numbering.findall(f"{W}num"):
                ref = num.find(f"{W}abstractNumId")
                base = abstract.get(ref.get(f"{W}val")) if ref is not None else None
                if base is None:
                    continue
                num_id = num.get(f"{W}numId", "")
                self.levels[num_id] = {
                    int(lvl.get(f"{W}ilvl", "0")): self._level(lvl) for lvl in base.findall(f"{W}lvl")
                }
                self.list_of[num_id] = ref.get(f"{W}val", "")
                for override in num.findall(f"{W}lvlOverride"):
                    start = override.find(f"{W}startOverride")
                    if start is not None:
                        restarts = self.restarts.setdefault(num_id, {})
                        restarts[int(override.get(f"{W}ilvl", "0"))] = int(start.get(f"{W}val", "1"))
        if styles is not None:
            for style in styles.findall(f"{W}style"):
                num_pr = style.find(f"{W}pPr/{W}numPr")
                if num_pr is not None:
                    self.style_num[style.get(f"{W}styleId", "")] = num_pr

    @staticmethod
    def _level(lvl: ElementTree.Element) -> Dict[str, Any]:
        def val(tag: str, default: str) -> str:
            node = lvl.find(f"{W}{tag}")
            return node.get(f"{W}val", default) if node is not None else default

        return {"start": int(val("start", "1")), "fmt": val("numFmt", "decimal"), "text": val("lvlText", "")}

    def prefix(self, paragraph: ElementTree.Element) -> str:
        num_pr = paragraph.find(f"{W}pPr/{W}numPr")
        if num_pr is None:
            style = paragraph.find(f"{W}pPr/{W}pStyle")
            num_pr = self.style_num.get(style.get(f"{W}val", "")) if style is not None else None
        num_id = num_pr.find(f"{W}numId") if num_pr is not None else None
        if num_id is None:
            return ""
        key = num_id.get(f"{W}val", "")
        ilvl_node = num_pr.find(f"{W}ilvl")
        ilvl = int(ilvl_node.get(f"{W}val", "0")) if ilvl_node is not None else 0
        levels = self.levels.get(key, {})
        level = levels.get(ilvl)
        if level is None or level["fmt"] in ("bullet", "none"):
            return ""
        counters = self.counters.setdefault(self.list_of[key], {})
        for at, start in self.restarts.pop(key, {}).items():
            counters[at] = start - 1
        counters[ilvl] = counters.get(ilvl, level["start"] - 1) + 1
        for deeper in [i for i in counters if i > ilvl]:
            del counters[deeper]

        def number(match: re.Match) -> str:
            at = int(match.group(1)) - 1
            spec = levels.get(at, level)
            return _format_number(counters.get(at, spec["start"]), spec["fmt"])

        return re.sub(r"%(\d)", number, level["text"]) + " "


def _run_text(node: ElementTree.Element) -> str:
    """段落內文字；不含內嵌文字方塊的段落（另外成行）。"""
    if node.tag in (FALLBACK, f"{W}p"):
        return ""
    if node.tag == f"{W}t":
        return node.text or ""
    if node.tag == f"{W}tab":
        return " "
    if node.tag in (f"{W}br", f"{W}cr"):
        return "\n"
    text = "".join(_run_text(child) for child in node)
    if node.tag == f"{W}r" and text and not text.strip() and "\n" not in text:
        underline = node.find(f"{W}rPr/{W}u")
        if underline is not None and underline.get(f"{W}val") != "none":
            return "____"  # 用底線空白畫的填空
    return text


def _paragraphs(node: ElementTree.Element) -> Iterator[ElementTree.Element]:
    for child in node:
        if child.tag == FALLBACK:
            continue
        if child.tag == f"{W}p":
            yield child
        yield from _paragraphs(child)


def _read_xml(archive: zipfile.ZipFile, name: str) -> ElementTree.Element | None:
    try:
        info = archive.getinfo(name)  # namelist() 每次都重建清單，投影片很多時會慢到卡住
    except KeyError:
        return None
    if info.file_size > MAX_XML_BYTES:
        raise ExtractError("檔案內容太大，請分成幾份再上傳。")
    return ElementTree.fromstring(archive.read(name))


def _docx(data: bytes) -> Dict[str, Any]:
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        document = _read_xml(archive, "word/document.xml")
        if document is None:
            raise ExtractError("這不是有效的 Word 檔，請用 Word 另存成 .docx 再上傳。")
        numbering = _Numbering(_read_xml(archive, "word/numbering.xml"), _read_xml(archive, "word/styles.xml"))
        images = sum(1 for name in archive.namelist() if name.startswith("word/media/"))
    lines = []
    for paragraph in _paragraphs(document):
        text = "".join(_run_text(child) for child in paragraph).strip()
        lines.append(numbering.prefix(paragraph) + text if text else "")
    return {"text": "\n".join(lines), "imageCount": images}


# ── PowerPoint ───────────────────────────────────────────────────────────────

A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
REL = "{http://schemas.openxmlformats.org/package/2006/relationships}"
R_ID = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"


def _pptx(data: bytes) -> Dict[str, Any]:
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        presentation = _read_xml(archive, "ppt/presentation.xml")
        rels = _read_xml(archive, "ppt/_rels/presentation.xml.rels")
        if presentation is None or rels is None:
            raise ExtractError("這不是有效的 PowerPoint 檔，請用 PowerPoint 另存成 .pptx 再上傳。")
        targets = {r.get("Id"): r.get("Target", "") for r in rels.findall(f"{REL}Relationship")}
        # 投影片檔名的編號不等於順序（調過順序後會對不上），以簡報裡的排列為準
        names = []
        for slide_id in presentation.iter("{http://schemas.openxmlformats.org/presentationml/2006/main}sldId"):
            target = targets.get(slide_id.get(R_ID), "")
            names.append(target.lstrip("/") if target.startswith("/") else f"ppt/{target}")
        # 每張各自受 _read_xml 限制，投影片很多時總量也要限制，避免壓縮炸彈
        entries = set(archive.namelist())
        if sum(archive.getinfo(n).file_size for n in names if n in entries) > MAX_XML_BYTES:
            raise ExtractError("檔案內容太大，請分成幾份再上傳。")
        slides = []
        for name in names:
            slide = _read_xml(archive, name)
            if slide is None:
                continue
            # 表格的儲存格也是 a:p，一起依文件順序讀出
            lines = [
                "".join("\n" if n.tag == f"{A}br" else n.text or "" for n in p.iter() if n.tag in (f"{A}t", f"{A}br")).strip()
                for p in slide.iter(f"{A}p")
            ]
            slides.append("\n".join(line for line in lines if line))
        images = sum(1 for name in archive.namelist() if name.startswith("ppt/media/"))
    return {"text": "\n\n".join(slide for slide in slides if slide), "imageCount": images}


# ── PDF 與圖片 ───────────────────────────────────────────────────────────────

QUESTION_START = re.compile(r"^(?:[(（]\s*[A-Ha-h]?\s*[)）]\s*)?\d+\s*[.．、)]")
KEEP_LINE = re.compile(r"^(?:[(（]?[a-h][)）.．、:]|answer|ans\b|key\b|points)", re.I)
PAGE_FOOTER = re.compile(r"^(?:[-–—\s]*\d+[-–—\s]*|第\s*\d+\s*頁.*|page\s*\d+.*)$", re.I)


def _columns(words: List[Dict[str, Any]]) -> List[List[Dict[str, Any]]]:
    """雙欄考卷：中間有一條沒有字跨過的空白，而且左右兩邊都有題號。"""
    left_edge, right_edge = min(w["x0"] for w in words), max(w["x1"] for w in words)
    width = right_edge - left_edge
    for step in sorted(range(40, 61), key=lambda s: abs(s - 50)):  # 從正中間找起，置中的標題才會算成跨欄
        x = left_edge + width * step / 100
        crossing = [w for w in words if w["x0"] < x < w["x1"]]
        body_top = max((w["y1"] for w in crossing), default=float("-inf"))
        # 跨欄的只能是頁首標題
        left = [w for w in words if w["x1"] <= x and w["y0"] >= body_top]
        right = [w for w in words if w["x0"] >= x and w["y0"] >= body_top]
        if len(left) < 5 or len(right) < 5 or len(crossing) > 3:
            continue
        if all(any(QUESTION_START.match(w["text"]) for w in side) for side in (left, right)):
            rest = [w for w in words if w not in left and w not in right]
            return [part for part in (rest, left, right) if part]
    return [words]


def _to_lines(words: List[Dict[str, Any]]) -> List[str]:
    rows: List[List[Dict[str, Any]]] = []
    for word in sorted(words, key=lambda w: (w["y0"] + w["y1"]) / 2):
        middle = (word["y0"] + word["y1"]) / 2
        if rows and rows[-1][0]["y0"] < middle < rows[-1][0]["y1"]:
            rows[-1].append(word)
        else:
            rows.append([word])

    lines: List[str] = []
    bottom = None
    for row in rows:
        top, height = min(w["y0"] for w in row), max(w["y1"] - w["y0"] for w in row)
        text = " ".join(w["text"] for w in sorted(row, key=lambda w: w["x0"]))
        if PAGE_FOOTER.match(text):
            continue
        gap = bottom is not None and top - bottom > height * 0.9
        bottom = max(w["y1"] for w in row)
        if gap:
            lines.append("")
        elif lines and lines[-1] and text[0].islower() and not KEEP_LINE.match(text):
            lines[-1] += f" {text}"  # 排版折行
            continue
        lines.append(text)
    return lines


def _ask_ai(jpegs: List[bytes], llm_config: Dict[str, Any]) -> List[str]:
    try:
        return vision.read_images(jpegs, llm_config)
    except (ProviderRequestError, ValueError) as exc:
        raise ExtractError(str(exc)) from exc


def _ai_result(text: str) -> Dict[str, Any]:
    return {"text": text, "imageCount": text.count("[圖]"), "readByAi": True}


def _photo_by_ai(data: bytes, llm_config: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    if not llm_config:
        raise ExtractError(NO_OCR)
    try:
        jpeg = vision.photo_to_jpeg(data)
    except vision.PhotoTooLarge as exc:
        raise ExtractError(str(exc)) from exc
    return _ai_result(_ask_ai([jpeg], llm_config)[0])


def _pages(data: bytes, is_image: bool, llm_config: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    import fitz

    from .pipeline import _image_bytes_to_pdf, build_ocr_engine

    if is_image and not ocr_engine.HAS_OCR:
        return _photo_by_ai(data, llm_config)
    if is_image:
        data = _image_bytes_to_pdf(data)
    with fitz.open(stream=data, filetype="pdf") as doc:
        if doc.needs_pass:
            raise ExtractError("這份 PDF 有密碼保護，請先解除密碼再上傳。")
        if len(doc) > MAX_PAGES:
            raise ExtractError(f"一次最多讀 {MAX_PAGES} 頁，這份有 {len(doc)} 頁，請分開上傳。")
        scanned: List[int] = []
        images = 0
        if not ocr_engine.HAS_OCR:
            # 有畫東西卻沒有文字的頁是掃描頁；空白頁不算
            scanned = [page.number for page in doc if not page.get_text().strip() and page.get_bboxlog()]
            if not llm_config:  # 讀得到的頁照讀，讀不到的算進沒讀入的圖片
                images, scanned = len(scanned), []
            if len(scanned) > vision.MAX_PAGES:
                raise ExtractError(f"AI 一次最多讀 {vision.MAX_PAGES} 頁掃描檔，這份有 {len(scanned)} 頁，請分開上傳。")
        by_ai = dict(zip(scanned, _ask_ai([vision.page_to_jpeg(doc[n]) for n in scanned], llm_config))) if scanned else {}
        ocr = build_ocr_engine("en", False)
        lines: List[str] = []
        for page in doc:
            if page.number in by_ai:
                lines += ["", *by_ai[page.number].split("\n"), ""]
                continue
            words = [
                {
                    "text": w["text"],
                    "x0": min(p[0] for p in w["box"]),
                    "x1": max(p[0] for p in w["box"]),
                    "y0": min(p[1] for p in w["box"]),
                    "y1": max(p[1] for p in w["box"]),
                }
                for w in ocr.process_page(page)
            ]
            if page.get_text().strip():  # 掃描頁本身就是一張圖，不算
                images += len(page.get_images())
            if words:
                for column in _columns(words):
                    lines += _to_lines(column)
    if not lines and images and not ocr_engine.HAS_OCR:
        raise ExtractError(NO_OCR)
    if not by_ai:
        return {"text": "\n".join(lines), "imageCount": images}
    result = _ai_result("\n".join(lines))
    return {**result, "imageCount": result["imageCount"] + images}


def _txt(data: bytes) -> Dict[str, Any]:
    for encoding in ("utf-16",) if data[:2] in (b"\xff\xfe", b"\xfe\xff") else ("utf-8-sig", "cp950"):
        try:
            return {"text": data.decode(encoding), "imageCount": 0}
        except UnicodeDecodeError:
            continue
    raise ExtractError("讀不出這個文字檔的編碼，請另存成 UTF-8 再上傳。")


def extract_text(data: bytes, filename: str, llm_config: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext == "doc":
        raise ExtractError("舊版 .doc 讀不了，請用 Word 另存成 .docx 再上傳。")
    if ext == "ppt":
        raise ExtractError("舊版 .ppt 讀不了，請用 PowerPoint 另存成 .pptx 再上傳。")
    if ext not in SUPPORTED:
        raise ExtractError("只支援 Word（.docx）、PowerPoint（.pptx）、PDF、TXT 和 JPG、PNG 圖片。")
    try:
        result = _docx(data) if ext == "docx" else _pptx(data) if ext == "pptx" else _txt(data) if ext == "txt" else _pages(data, ext in IMAGE_EXTS, llm_config)
    except (zipfile.BadZipFile, ElementTree.ParseError) as exc:
        raise ExtractError(f"{'PowerPoint' if ext == 'pptx' else 'Word'} 檔打不開，可能已損壞或有密碼保護。") from exc
    text = re.sub(r"\n{3,}", "\n\n", result["text"].replace("\x00", "").replace("\r\n", "\n").replace(" ", " ")).strip()
    if not text:
        raise ExtractError("檔案裡讀不到文字。如果是照片，請拍清楚一點再試。")
    return {**result, "text": text}
