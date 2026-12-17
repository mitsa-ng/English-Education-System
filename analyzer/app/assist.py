"""
assist.py — 依題型給教師的 AI 批改「建議」（不直接打分，分數由教師決定）。

選擇題（含聽力、考試裡的選擇題）：先以標準答案比對（不需 AI）；AI 只補「為何選錯、該補教什麼」，AI 失敗時仍回比對結果。
考試的選擇題不送 AI：題數多，會擠掉開放題的輸出長度。
語意 / 語用 / 閱讀素養：AI 對照參考答案與題型重點，回判斷、理由與教學建議。
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any, Dict, List, Optional

from .llm_providers import ProviderRequestError, _call_provider_chat, resolve_llm_config

logger = logging.getLogger(__name__)

QUESTION_TYPES = {"MULTIPLE_CHOICE", "SEMANTIC", "PRAGMATIC", "READING", "LISTENING", "EXAM"}
KEYED_TYPES = {"MULTIPLE_CHOICE", "LISTENING", "EXAM"}

TYPE_GUIDES = {
    "MULTIPLE_CHOICE": (
        "題型：英文選擇題。對答錯的題目，說明學生選的選項為何有誘答力、反映哪種迷思概念（字彙、文法、語境），"
        "以及教師下一步該補教的重點。答對的題目 rationale 可簡短。"
    ),
    "SEMANTIC": (
        "題型：語意題（字詞意義、句意理解、同義改寫）。判斷學生是否掌握意思；接受與參考答案意思相同的改寫，"
        "不要因拼字或文法小錯扣掉語意分。指出誤解的是字面義、引申義或上下文線索。"
    ),
    "PRAGMATIC": (
        "題型：語用題（情境中的得體回應、說話者意圖、言外之意、禮貌程度與語域）。"
        "判斷學生回應在該情境是否得體、是否理解說話者真正意圖；可能有多種可接受答案，"
        "不必與參考答案字面相同。指出語域過於隨便/生硬、誤讀意圖等問題。"
    ),
    "READING": (
        "題型：長篇閱讀素養題。依 PISA 閱讀歷程判斷學生達到的層次：擷取訊息、統整解釋、省思評鑑；"
        "檢查是否引用文章證據支持論點。指出缺少的證據或推論跳躍，並給可操作的引導提問。"
    ),
    "LISTENING": (
        "題型：英文聽力題。你聽不到音檔，只能依題目與標準/參考答案判斷；沒有參考答案時不要猜測音檔內容，請在 rationale 說明需由老師判斷。"
        "指出可能的聽力困難（連音、近音字、數字、關鍵字、說話者態度）與練習方式。"
    ),
    "EXAM": (
        "題型：考試中的非選擇題。對照參考答案與配分判斷學生是否答到重點；沒有參考答案時依題目要求判斷，並在 rationale 說明依據。"
    ),
}

SYSTEM_PROMPT = (
    "你是協助英文老師批改的助教。你只提供建議，最終分數由老師決定。"
    "請以繁體中文撰寫說明，英文用語保留原文。"
    "只輸出 JSON 陣列，不要任何其他文字。每個元素："
    '{"id": 題號, "verdict": "correct"|"partial"|"incorrect", "suggestedPoints": 數字, '
    '"rationale": "判斷理由（1-3 句）", "teachingTip": "給老師的教學建議（1-2 句）"}'
)


def _letter_of(answer: str) -> str:
    """'B' / 'b' / 'B. apple' / '(B)' → 'B'。"""
    match = re.match(r"\s*\(?([A-Ha-h])\b", answer or "")
    return match.group(1).upper() if match else (answer or "").strip().upper()


def _points(q: Dict[str, Any]) -> float:
    try:
        return float(q.get("points") if q.get("points") is not None else 1)
    except (TypeError, ValueError):
        return 1.0


def _base_items(atype: str, questions: List[Dict[str, Any]], answers: Dict[str, str]) -> List[Dict[str, Any]]:
    items = []
    for q in questions:
        qid = str(q.get("id"))
        given = str(answers.get(qid) or "").strip()
        item: Dict[str, Any] = {
            "questionId": qid,
            "studentAnswer": given,
            "maxPoints": _points(q),
            "verdict": None,
            "suggestedPoints": None,
            "rationale": "",
            "teachingTip": "",
        }
        if not given:
            item.update(verdict="unanswered", suggestedPoints=0, rationale="未作答")
        elif atype in KEYED_TYPES and q.get("answer") and (atype == "MULTIPLE_CHOICE" or q.get("options")):
            correct = _letter_of(given) == _letter_of(str(q["answer"]))
            item.update(verdict="correct" if correct else "incorrect", suggestedPoints=item["maxPoints"] if correct else 0)
        items.append(item)
    return items


def _parse_json_array(raw: str) -> List[Dict[str, Any]]:
    start, end = raw.find("["), raw.rfind("]")
    if start < 0 or end <= start:
        return []
    try:
        data = json.loads(raw[start : end + 1])
    except json.JSONDecodeError:
        return []
    return [d for d in data if isinstance(d, dict)] if isinstance(data, list) else []


def _build_user_prompt(atype: str, passage: str, questions: List[Dict[str, Any]], items: List[Dict[str, Any]]) -> str:
    lines = [TYPE_GUIDES[atype]]
    if passage.strip():
        lines += ["", "【文章 / 題組說明】", passage.strip()[:12000]]
    lines += ["", "【題目與學生作答】"]
    for q, item in zip(questions, items):
        if q.get("passage"):
            lines.append(f"【文章 / 大題說明】{q['passage']}")
        if item["verdict"] == "unanswered" or (atype == "EXAM" and item["verdict"]):
            continue
        lines.append(f"題號 {item['questionId']}（滿分 {item['maxPoints']:g}）：{q.get('prompt', '')}")
        for idx, opt in enumerate(q.get("options") or []):
            lines.append(f"  {chr(65 + idx)}. {opt}")
        if q.get("answer"):
            lines.append(f"  標準/參考答案：{q['answer']}")
        lines.append(f"  學生作答：{item['studentAnswer']}")
        if item["verdict"]:
            lines.append(f"  （系統比對：{'答對' if item['verdict'] == 'correct' else '答錯'}）")
    return "\n".join(lines)


def needs_ai(atype: str, questions: List[Dict[str, Any]], answers: Dict[str, str]) -> bool:
    """有沒有非靠 AI 不可的題目；沒有的話 AI 掛了也能回比對結果。"""
    return atype != "MULTIPLE_CHOICE" and any(i["verdict"] is None for i in _base_items(atype, questions, answers))


def assist(
    atype: str,
    passage: str,
    questions: List[Dict[str, Any]],
    answers: Dict[str, str],
    llm_config: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    if atype not in QUESTION_TYPES:
        raise ValueError(f"此題型不支援題目輔助：{atype}")
    items = _base_items(atype, questions, answers)
    answered = [i for i in items if i["verdict"] != "unanswered"]
    ai_used = False
    ai_error = None
    ai_required = needs_ai(atype, questions, answers)

    if answered and (ai_required or atype != "EXAM"):
        try:
            cfg = resolve_llm_config(llm_config)
            raw = _call_provider_chat(cfg, SYSTEM_PROMPT, _build_user_prompt(atype, passage, questions, items), max_tokens=3000, timeout=240)
            by_id = {str(d.get("id")): d for d in _parse_json_array(raw)}
            for item in answered:
                d = by_id.get(item["questionId"])
                if not d:
                    continue
                ai_used = True
                item["rationale"] = str(d.get("rationale") or "")
                item["teachingTip"] = str(d.get("teachingTip") or "")
                if item["verdict"] is None:  # 選擇題以標準答案為準，不讓 AI 改判
                    verdict = str(d.get("verdict") or "")
                    item["verdict"] = verdict if verdict in ("correct", "partial", "incorrect") else "partial"
                    try:
                        pts = float(d.get("suggestedPoints"))
                        item["suggestedPoints"] = max(0.0, min(pts, item["maxPoints"]))
                    except (TypeError, ValueError):
                        item["suggestedPoints"] = None
        except Exception as exc:  # noqa: BLE001 — 選擇題可退回純比對；其他題型由呼叫端轉 503
            if ai_required:
                raise
            logger.warning("assist fell back to answer key: %s", type(exc).__name__)
            reason = str(exc) if isinstance(exc, (ProviderRequestError, ValueError)) else "AI 分析時發生問題，請稍後再試。"
            ai_error = f"已用標準答案對完，但這次沒有 AI 說明。{reason}"

    total = sum(i["maxPoints"] for i in items)
    suggested = sum(i["suggestedPoints"] or 0 for i in items)
    return {
        "items": items,
        "summary": {
            "questionCount": len(items),
            "answeredCount": len(answered),
            "suggestedTotal": suggested,
            "maxTotal": total,
            "aiUsed": ai_used,
            "note": ai_error,
        },
    }
