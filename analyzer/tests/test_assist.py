"""依題型 AI 輔助：選擇題比對不依賴 AI、AI 不得改判選擇題、開放題套用 AI 判斷並夾在滿分內。"""

from app import assist as assist_mod
from app.llm_providers import ProviderRequestError

MC = [
    {"id": "q1", "prompt": "She ___ to school.", "options": ["go", "goes", "going"], "answer": "B", "points": 5},
    {"id": "q2", "prompt": "I ___ a book.", "options": ["has", "have"], "answer": "B", "points": 5},
    {"id": "q3", "prompt": "skip", "options": ["x", "y"], "answer": "A", "points": 5},
]


def test_mc_falls_back_to_key_when_ai_down(monkeypatch):
    def boom(*_a, **_k):
        raise ProviderRequestError("down")

    monkeypatch.setattr(assist_mod, "_call_provider_chat", boom)
    out = assist_mod.assist("MULTIPLE_CHOICE", "", MC, {"q1": "b", "q2": "A"})
    verdicts = [i["verdict"] for i in out["items"]]
    assert verdicts == ["correct", "incorrect", "unanswered"]
    assert out["summary"]["suggestedTotal"] == 5 and out["summary"]["maxTotal"] == 15
    assert out["summary"]["aiUsed"] is False and out["summary"]["note"]


def test_ai_cannot_override_mc_key(monkeypatch):
    monkeypatch.setattr(
        assist_mod,
        "_call_provider_chat",
        lambda *_a, **_k: '[{"id":"q2","verdict":"correct","suggestedPoints":5,"rationale":"r","teachingTip":"t"}]',
    )
    out = assist_mod.assist("MULTIPLE_CHOICE", "", MC, {"q2": "A"})
    q2 = out["items"][1]
    assert q2["verdict"] == "incorrect" and q2["suggestedPoints"] == 0 and q2["teachingTip"] == "t"


def test_open_question_uses_ai_and_clamps_points(monkeypatch):
    qs = [{"id": "s1", "prompt": "What does 'reluctant' mean?", "answer": "unwilling", "points": 4}]
    monkeypatch.setattr(
        assist_mod,
        "_call_provider_chat",
        lambda *_a, **_k: '好的：[{"id":"s1","verdict":"partial","suggestedPoints":99,"rationale":"r","teachingTip":"t"}]',
    )
    out = assist_mod.assist("SEMANTIC", "", qs, {"s1": "not happy"})
    assert out["items"][0]["verdict"] == "partial" and out["items"][0]["suggestedPoints"] == 4


def test_open_question_raises_when_ai_down(monkeypatch):
    def boom(*_a, **_k):
        raise ProviderRequestError("down")

    monkeypatch.setattr(assist_mod, "_call_provider_chat", boom)
    try:
        assist_mod.assist("PRAGMATIC", "", [{"id": "p1", "prompt": "x"}], {"p1": "y"})
    except ProviderRequestError:
        return
    raise AssertionError("expected ProviderRequestError")


def test_exam_scores_choices_without_ai_and_sends_only_open_questions(monkeypatch):
    prompts = []

    def fake(_cfg, _system, prompt, **_k):
        prompts.append(prompt)
        return '[{"id":"o1","verdict":"partial","suggestedPoints":3,"rationale":"r","teachingTip":"t"}]'

    monkeypatch.setattr(assist_mod, "_call_provider_chat", fake)
    out = assist_mod.assist("EXAM", "", MC, {"q1": "B", "q2": "A"})
    assert prompts == [] and out["summary"]["suggestedTotal"] == 5

    essay = {"id": "o1", "passage": "A long story.", "prompt": "Why did he leave?", "answer": "He was late", "points": 5}
    out = assist_mod.assist("EXAM", "", [*MC, essay], {"q1": "B", "o1": "late"})
    assert "A long story." in prompts[0] and "Why did he leave?" in prompts[0] and "She ___ to school." not in prompts[0]
    assert out["summary"]["suggestedTotal"] == 8


def test_listening_choices_survive_ai_outage_but_open_answers_do_not(monkeypatch):
    def boom(*_a, **_k):
        raise ProviderRequestError("down")

    monkeypatch.setattr(assist_mod, "_call_provider_chat", boom)
    out = assist_mod.assist("LISTENING", "", MC, {"q1": "B"})
    assert out["items"][0]["verdict"] == "correct" and out["summary"]["note"]
    assert assist_mod.needs_ai("LISTENING", [{"id": "l1", "prompt": "x", "answer": "y"}], {"l1": "z"})
