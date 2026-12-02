"""Інтеграційні тести в MOCK-режимі (без OpenAI-ключа).

Запуск:  cd backend && pytest -q
"""
import io
import os
import tempfile

tmp = tempfile.mkdtemp()
os.environ.update(
    LLM_PROVIDER="mock",
    EMBED_PROVIDER="mock",
    DATABASE_URL=f"sqlite:///{tmp}/test.db",
    UPLOAD_DIR=f"{tmp}/uploads",
    JWT_SECRET="test",
)

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
import app.rag.llm as _llm_module  # noqa: E402

_llm_module.MOCK_STREAM_DELAY = 0

client = TestClient(app)

LECTURE = """Фотосинтез — це процес, під час якого рослини перетворюють енергію світла на хімічну енергію.
Він відбувається у хлоропластах, які містять пігмент хлорофіл.

Світлова фаза фотосинтезу відбувається на мембранах тилакоїдів. Під час неї утворюються АТФ та НАДФН, а вода розщеплюється з виділенням кисню.

Темнова фаза, або цикл Кальвіна, відбувається у стромі хлоропласта. У ній вуглекислий газ фіксується і перетворюється на глюкозу.

Мітохондрії — це органели клітини, де відбувається клітинне дихання. Вони виробляють основну частину АТФ у клітині тварин.
"""


def auth_headers(email="student@example.com"):
    r = client.post("/api/auth/register", json={"email": email, "password": "secret123", "name": "Студент"})
    if r.status_code == 409:
        r = client.post("/api/auth/login", json={"email": email, "password": "secret123"})
    assert r.status_code in (200, 201), r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def upload(h, text=LECTURE, name="lecture.txt"):
    r = client.post("/api/documents", headers=h, files={"file": (name, io.BytesIO(text.encode()), "text/plain")})
    assert r.status_code == 201, r.text
    return r.json()


def test_auth_required():
    assert client.get("/api/documents").status_code == 401


def test_wrong_password():
    auth_headers("a@example.com")
    r = client.post("/api/auth/login", json={"email": "a@example.com", "password": "wrong-pass"})
    assert r.status_code == 401


def test_full_flow():
    h = auth_headers()
    doc = upload(h)
    assert doc["num_chunks"] >= 1

    assert any(d["id"] == doc["id"] for d in client.get("/api/documents", headers=h).json())

    r = client.post("/api/chat", headers=h, json={"question": "Де відбувається цикл Кальвіна?"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["sources"] and body["sources"][0]["filename"] == "lecture.txt"
    assert len(client.get("/api/chat/history", headers=h).json()) == 2

    r = client.post("/api/study/summary", headers=h, json={"document_id": doc["id"]})
    assert r.status_code == 200 and r.json()["summary"]

    r = client.post("/api/study/quiz", headers=h, json={"document_id": doc["id"], "kind": "quiz", "count": 3})
    assert r.status_code == 200 and 1 <= len(r.json()["questions"]) <= 3

    r = client.post("/api/study/quiz", headers=h, json={"document_id": doc["id"], "kind": "flashcards", "count": 2, "topic": "мітохондрії"})
    assert r.status_code == 200 and r.json()["flashcards"]

    assert client.delete(f"/api/documents/{doc['id']}", headers=h).status_code == 204


def test_users_isolated():
    h1 = auth_headers("one@example.com")
    h2 = auth_headers("two@example.com")
    doc = upload(h1)
    assert client.post("/api/study/summary", headers=h2, json={"document_id": doc["id"]}).status_code == 404
    assert client.delete(f"/api/documents/{doc['id']}", headers=h2).status_code == 404


def test_bad_extension():
    h = auth_headers()
    r = client.post("/api/documents", headers=h, files={"file": ("x.exe", io.BytesIO(b"MZ"), "application/octet-stream")})
    assert r.status_code == 400


def test_docx_upload():
    import docx

    h = auth_headers()
    d = docx.Document()
    for para in LECTURE.split("\n\n"):
        d.add_paragraph(para)
    buf = io.BytesIO()
    d.save(buf)
    r = client.post("/api/documents", headers=h, files={"file": ("bio.docx", io.BytesIO(buf.getvalue()), "application/octet-stream")})
    assert r.status_code == 201, r.text


def test_extract_json():
    from app.rag.llm import extract_json
    import json
    assert json.loads(extract_json('```json\n{"a": 1}\n```')) == {"a": 1}
    assert json.loads(extract_json('Ось результат: {"b": [1, 2]} готово')) == {"b": [1, 2]}


def test_summary_shrinks_when_request_too_large(monkeypatch):
    """Якщо Groq каже «запит завеликий» (413), конспект робиться меншими шматками."""
    from app.rag import llm as L

    h = auth_headers("big@example.com")
    doc = upload(h, LECTURE * 30, "big.txt")  # ~14 тис. символів
    real_chat = L.LLM.chat
    sizes = []

    def limited_chat(self, system, user, **kw):
        sizes.append(len(user))
        if len(user) > 3000:
            raise L.RequestTooLarge("too large")
        return real_chat(self, system, user, **kw)

    monkeypatch.setattr(L.LLM, "chat", limited_chat)
    r = client.post("/api/study/summary", headers=h, json={"document_id": doc["id"]})
    assert r.status_code == 200, r.text
    assert max(sizes) > 3000 and sizes[-1] <= 3000


def test_rate_limit_returns_429(monkeypatch):
    from app.rag import llm as L

    h = auth_headers("rl@example.com")
    doc = upload(h)

    def busy(self, *a, **kw):
        raise L.RateLimitExceeded("Перевищено ліміт")

    monkeypatch.setattr(L.LLM, "chat", busy)
    r = client.post("/api/study/summary", headers=h, json={"document_id": doc["id"]})
    assert r.status_code == 429 and "ліміт" in r.json()["detail"]


def _read_sse(response) -> list[dict]:
    import json

    return [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")]


def test_chat_stream():
    h = auth_headers("stream@example.com")
    upload(h)
    r = client.post("/api/chat/stream", headers=h, json={"question": "Що таке цикл Кальвіна?"})
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/event-stream")
    events = _read_sse(r)
    assert events[0]["type"] == "sources" and events[0]["sources"]
    tokens = [e["text"] for e in events if e["type"] == "token"]
    assert len(tokens) > 3  # відповідь прийшла шматками
    assert events[-1]["type"] == "done"
    # відповідь збережена в історію повністю
    hist = client.get("/api/chat/history", headers=h).json()
    assert hist[-1]["role"] == "assistant" and hist[-1]["content"] == "".join(tokens).strip()
    assert hist[-1]["sources"]


def test_chat_stream_followup_uses_previous_question(monkeypatch):
    """Коротке уточнення шукає разом із попереднім питанням."""
    from app.routers import chat as chat_router

    h = auth_headers("followup@example.com")
    upload(h)
    client.post("/api/chat/stream", headers=h, json={"question": "Де відбувається цикл Кальвіна?"})
    queries = []
    real_search = chat_router.search
    monkeypatch.setattr(chat_router, "search", lambda db, uid, q, *a, **kw: queries.append(q) or real_search(db, uid, q, *a, **kw))
    client.post("/api/chat/stream", headers=h, json={"question": "Поясни простіше"})
    assert "Кальвіна" in queries[0] and "Поясни простіше" in queries[0]


def test_chat_stream_error_event(monkeypatch):
    from app.rag import llm as L

    h = auth_headers("streamerr@example.com")
    upload(h)

    def busy(self, *a, **kw):
        raise L.RateLimitExceeded("Перевищено ліміт")
        yield  # noqa

    monkeypatch.setattr(L.LLM, "stream", busy)
    events = _read_sse(client.post("/api/chat/stream", headers=h, json={"question": "Що таке АТФ?"}))
    assert events[-1] == {"type": "error", "status": 429, "detail": "Перевищено ліміт"}


def test_chat_stream_nothing_found(monkeypatch):
    """Якщо пошук нічого не знайшов (немає ні своїх матеріалів, ні бібліотеки) — зрозуміла помилка."""
    from app.routers import chat as chat_router

    monkeypatch.setattr(chat_router, "search", lambda *a, **kw: [])
    h = auth_headers("nodocs@example.com")
    r = client.post("/api/chat/stream", headers=h, json={"question": "Привіт"})
    assert r.status_code == 400


def test_latex_json_repair():
    """Формули в JSON від моделі не ламаються, навіть якщо слеш не подвоєно."""
    from app.rag.llm import loads_latex_json

    raw = '{"q": "Обчисли $\\frac{1}{2} \\times \\sqrt{16}$, де \\(x \\neq 0\\)\nКрок 1", "ok": "$\\\\beta$"}'
    data = loads_latex_json(raw)
    assert data["q"] == "Обчисли $\\frac{1}{2} \\times \\sqrt{16}$, де \\(x \\neq 0\\)\nКрок 1"
    assert data["ok"] == "$\\beta$"  # уже подвоєний слеш не чіпаємо
    # без ремонту \f і \t тихо зіпсували б формулу
    import json
    assert "\f" in json.loads(raw.replace("\\sqrt", "sqrt").replace("\\(", "(").replace("\\)", ")"), strict=False)["q"]


# ---------- Фото задачі ----------
def _png_bytes(size=(2400, 1200)):
    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", size, "white").save(buf, format="PNG")
    return buf.getvalue()


def test_image_problem_recognized(monkeypatch):
    from app.rag import llm as L

    seen = {}

    def fake_read(self, prompt, image_b64, mime="image/jpeg"):
        import base64
        from PIL import Image

        img = Image.open(io.BytesIO(base64.b64decode(image_b64)))
        seen["size"] = img.size
        return "№ 5. Розв'яжіть рівняння $x^2 - 9 = 0$."

    monkeypatch.setattr(L.LLM, "read_image", fake_read)
    h = auth_headers("photo@example.com")
    r = client.post("/api/chat/image", headers=h, files={"file": ("task.png", _png_bytes(), "image/png")})
    assert r.status_code == 200, r.text
    assert "x^2 - 9" in r.json()["text"]
    assert max(seen["size"]) <= 1600  # фото стиснуте перед відправкою


def test_image_not_a_problem(monkeypatch):
    from app.rag import llm as L

    monkeypatch.setattr(L.LLM, "read_image", lambda self, *a, **kw: "НЕ_ЗАДАЧА")
    h = auth_headers("photo2@example.com")
    r = client.post("/api/chat/image", headers=h, files={"file": ("cat.png", _png_bytes((100, 100)), "image/png")})
    assert r.status_code == 422


def test_image_bad_type():
    h = auth_headers("photo3@example.com")
    r = client.post("/api/chat/image", headers=h, files={"file": ("x.gif", b"GIF89a", "image/gif")})
    assert r.status_code == 400


# ---------- Прогрес ----------
def test_progress_flow():
    h = auth_headers("progress@example.com")
    doc = upload(h)
    empty = client.get("/api/progress", headers=h).json()
    assert empty["total_answers"] == 0 and empty["topics"] == [] and empty["streak_days"] == 0

    answers = (
        [{"topic": "Дискримінант", "correct": True}] * 4
        + [{"topic": "Теорема Вієта", "correct": False}] * 2
        + [{"topic": "теорема вієта", "correct": True}]  # та сама тема, інший регістр
    )
    r = client.post("/api/progress/quiz", headers=h, json={"document_id": doc["id"], "answers": answers})
    assert r.status_code == 201

    p = client.get("/api/progress", headers=h).json()
    assert p["total_answers"] == 7 and p["correct_answers"] == 5 and p["accuracy"] == 71
    assert p["streak_days"] == 1 and p["last_days"][-1]["answers"] == 7 and len(p["last_days"]) == 14
    topics = {t["topic"].lower(): t for t in p["topics"]}
    assert topics["дискримінант"]["level"] == "mastered"
    assert topics["теорема вієта"]["level"] == "weak" and topics["теорема вієта"]["total"] == 3
    assert [t["topic"].lower() for t in p["weak_topics"]] == ["теорема вієта"]

    assert client.delete("/api/progress", headers=h).status_code == 204
    assert client.get("/api/progress", headers=h).json()["total_answers"] == 0


def test_progress_other_users_document():
    h1 = auth_headers("p1@example.com")
    h2 = auth_headers("p2@example.com")
    doc = upload(h1)
    r = client.post("/api/progress/quiz", headers=h2, json={"document_id": doc["id"], "answers": [{"topic": "x", "correct": True}]})
    assert r.status_code == 404


# ---------- Вбудована бібліотека тем ----------
def _seed_library():
    from app import library
    from app.db import SessionLocal

    with SessionLocal() as db:
        return library.seed(db)


def test_library_topics_files_are_valid():
    from app import library

    topics = library.load_topics()
    assert len(topics) >= 17
    for t in topics:
        assert t.title and t.grade and t.section in {"Арифметика", "Алгебра", "Геометрія"}, t.slug
        assert "## Розібраний приклад" in t.body and "## Типові помилки" in t.body, t.slug
        assert t.body.count("$") % 2 == 0, f"незакритий $ у {t.slug}"


def test_library_seed_and_use():
    from app import library

    _seed_library()
    assert _seed_library() == 0  # повторний запуск нічого не переіндексовує

    h = auth_headers("libuser@example.com")  # учень без власних матеріалів
    lib = client.get("/api/library", headers=h).json()
    assert lib["ready"] and len(lib["topics"]) == len(library.load_topics())
    assert lib["topics"][0]["grade"].startswith("5")
    assert client.get("/api/documents", headers=h).json() == []  # теми не змішуються з «Моїми матеріалами»

    quad = next(t for t in lib["topics"] if t["title"] == "Квадратні рівняння")
    events = _read_sse(client.post("/api/chat/stream", headers=h, json={"question": "Що таке дискримінант?", "document_ids": [quad["id"]]}))
    assert events[0]["sources"] and all(s["filename"] == "Квадратні рівняння" for s in events[0]["sources"])

    assert client.post("/api/study/summary", headers=h, json={"document_id": quad["id"]}).status_code == 200
    assert client.post("/api/study/quiz", headers=h, json={"document_id": quad["id"], "count": 2}).status_code == 200
    r = client.post("/api/progress/quiz", headers=h, json={"document_id": quad["id"], "answers": [{"topic": "Дискримінант", "correct": True}]})
    assert r.status_code == 201
    assert client.delete(f"/api/documents/{quad['id']}", headers=h).status_code == 404  # не можна видалити


def test_library_reindexes_changed_topic(monkeypatch):
    from app import library

    _seed_library()
    original = library.load_topics

    def changed():
        topics = original()
        topics[0].body += "\n\nДодатковий абзац."
        return topics

    monkeypatch.setattr(library, "load_topics", changed)
    assert _seed_library() == 1


def test_library_account_cannot_login():
    _seed_library()
    r = client.post("/api/auth/login", json={"email": "library@system.local", "password": "anything"})
    assert r.status_code in (401, 422)  # 422: службова адреса навіть не проходить перевірку email
    from app.auth import verify_password

    assert verify_password("anything", "!disabled-123") is False  # не падає з помилкою 500


# ---------- Перевірка правильних відповідей у тестах ----------
def test_answer_normalization():
    from app.rag.answers import normalize

    assert normalize("6") == normalize("$6$") == normalize("x = 6") == normalize("6,0") == normalize("Відповідь: 6")
    assert normalize("$0{,}5$") == normalize("$\\frac{1}{2}$") == normalize("0,5") == normalize("1/2") == normalize("$\\dfrac{1}{2}$")
    assert normalize("-\\frac{3}{4}") == normalize("−0.75")
    assert normalize("Два") == normalize("два") and normalize("6") != normalize("-6")


def test_quiz_fixes_wrong_correct_index(monkeypatch):
    """Випадок зі скріншота: розв'язок дає 6, а модель позначила правильним «4»."""
    import json
    from app.rag import llm as L

    payload = {"questions": [
        {"topic": "Прості рівняння", "question": "Розв'яжіть $2x - 7 = 5$",
         "explanation": "1) $2x = 12$\n2) $x = 6$", "answer": "6",
         "options": ["6", "5", "4", "3"], "correct_index": 2},
        {"topic": "Дроби", "question": "Обчисліть $\\frac{1}{4} + \\frac{1}{4}$", "explanation": "...",
         "answer": "$\\frac{1}{2}$", "options": ["$\\frac{1}{8}$", "$0{,}5$", "$\\frac{2}{8}$", "$1$"], "correct_index": 0},
        {"topic": "Зіпсоване", "question": "?", "explanation": "...", "answer": "7",
         "options": ["1", "2", "3", "4"], "correct_index": 0},
    ]}
    monkeypatch.setattr(L.LLM, "chat", lambda self, *a, **kw: json.dumps(payload))
    h = auth_headers("fixquiz@example.com")
    doc = upload(h)
    qs = client.post("/api/study/quiz", headers=h, json={"document_id": doc["id"], "count": 5}).json()["questions"]
    assert len(qs) == 2  # завдання без правильного варіанта відкинуто
    assert qs[0]["options"][qs[0]["correct_index"]] == "6"
    assert qs[1]["correct_index"] == 1  # «0,5» = ½, хоч записано інакше


def test_chat_prompt_explains_graphs_and_drawings():
    from app.rag import prompts

    assert "```graph" in prompts.CHAT_SYSTEM and "```geometry" in prompts.CHAT_SYSTEM
    assert "angle B A C right" in prompts.CHAT_SYSTEM


# ---------- Контрольні та самостійні ----------
def test_grade_scale():
    from app.routers.exams import grade_12, level_of

    assert grade_12(0, 12) == 1 and grade_12(12, 12) == 12 and grade_12(6, 12) == 6
    assert grade_12(11.5, 12) == 12 and grade_12(9, 13) == 8  # 8,31 → 8
    assert [level_of(g) for g in (1, 4, 7, 10, 12)] == ["початковий", "середній", "достатній", "високий", "високий"]


def test_control_work_flow():
    h = auth_headers("exam@example.com")
    doc = upload(h)
    r = client.post("/api/exams", headers=h, json={"kind": "control", "document_ids": [doc["id"]], "count": 6, "minutes": 30})
    assert r.status_code == 201, r.text
    exam = r.json()
    assert len(exam["tasks"]) == 6 and exam["deadline"] and not exam["finished"]
    raw = r.text
    # до здачі в браузер не потрапляють ні відповіді, ні розв'язки, ні підказки
    assert '"answer"' not in raw and "explanation" not in raw and "Помножте" not in raw
    types = {t["type"] for t in exam["tasks"]}
    assert types == {"choice", "open"}
    # у контрольній підказок немає
    assert client.post(f"/api/exams/{exam['id']}/hint/1", headers=h).status_code == 400

    answers = {}
    for t in exam["tasks"]:
        n = t["n"]
        if t["type"] == "choice":
            answers[str(n)] = t["options"].index(str(2 * n))  # правильний варіант
        else:
            answers[str(n)] = f"{2 * n},0"  # правильна відповідь в іншому записі
    answers["1"] = 0  # одна помилка (варіант 2n+1)
    res = client.post(f"/api/exams/{exam['id']}/submit", headers=h, json={"answers": answers}).json()
    assert res["finished"] and res["max_score"] == 8  # 4 тестові по 1 + 2 відкриті по 2
    assert res["score"] == 7 and res["grade"] == 11 and res["level"] == "високий"
    assert res["review"][0]["correct"] is False and res["review"][0]["explanation"]
    assert all(t["correct"] for t in res["review"][1:])
    # повторна здача нічого не змінює
    again = client.post(f"/api/exams/{exam['id']}/submit", headers=h, json={"answers": {}}).json()
    assert again["score"] == 7
    hist = client.get("/api/exams", headers=h).json()
    assert hist[0]["grade"] == 11 and hist[0]["finished"]
    # результат потрапив у «Прогрес»
    assert client.get("/api/progress", headers=h).json()["total_answers"] == 6


def test_independent_work_hints():
    h = auth_headers("indep@example.com")
    doc = upload(h)
    exam = client.post("/api/exams", headers=h, json={"kind": "independent", "document_ids": [doc["id"]], "count": 3, "minutes": None}).json()
    assert exam["deadline"] is None and all(t["has_hint"] for t in exam["tasks"])
    hint = client.post(f"/api/exams/{exam['id']}/hint/1", headers=h).json()
    assert hint["hint"] and hint["points_now"] == 0.5
    assert client.get(f"/api/exams/{exam['id']}", headers=h).json()["hints"] == {"1": hint["hint"]}
    answers = {str(t["n"]): (t["options"].index(str(2 * t["n"])) if t["type"] == "choice" else str(2 * t["n"])) for t in exam["tasks"]}
    res = client.post(f"/api/exams/{exam['id']}/submit", headers=h, json={"answers": answers}).json()
    assert res["score"] == res["max_score"] - 0.5  # за завдання з підказкою — половина балів
    assert res["review"][0]["hint_used"] and res["review"][0]["earned"] == 0.5
    # після здачі підказки вже не видаються
    assert client.post(f"/api/exams/{exam['id']}/hint/2", headers=h).status_code == 409


def test_independent_single_topic_and_isolation():
    h = auth_headers("indep2@example.com")
    d1 = upload(h)
    d2 = upload(h, name="second.txt")
    r = client.post("/api/exams", headers=h, json={"kind": "independent", "document_ids": [d1["id"], d2["id"]], "count": 3})
    assert r.status_code == 400
    exam = client.post("/api/exams", headers=h, json={"kind": "control", "document_ids": [d1["id"], d2["id"]], "count": 4}).json()
    other = auth_headers("intruder@example.com")
    assert client.get(f"/api/exams/{exam['id']}", headers=other).status_code == 404
    assert client.post(f"/api/exams/{exam['id']}/submit", headers=other, json={"answers": {}}).status_code == 404


def test_exam_drops_broken_tasks(monkeypatch):
    import json as _json
    from app.rag import llm as L

    good = {"type": "choice", "topic": "Т", "question": "1+1?", "explanation": "2", "answer": "2", "options": ["1", "2", "3", "4"]}
    broken = [
        {"type": "choice", "topic": "Т", "question": "?", "explanation": "", "answer": "7", "options": ["1", "2", "3", "4"]},  # відповіді немає серед варіантів
        {"type": "open", "topic": "Т", "question": "?", "explanation": "", "answer": "x = 1 або x = 2"},  # не одне число
    ]
    monkeypatch.setattr(L.LLM, "chat", lambda self, *a, **kw: _json.dumps({"tasks": [good, good, good, *broken]}))
    h = auth_headers("broken@example.com")
    doc = upload(h)
    exam = client.post("/api/exams", headers=h, json={"document_ids": [doc["id"]], "count": 5}).json()
    assert len(exam["tasks"]) == 3



def _quiz_and_save(h, doc_id, correct=True):
    """Генерує тест (mock: 5 питань) і зберігає результат; повертає відповідь сервера."""
    quiz = client.post("/api/study/quiz", headers=h, json={"document_id": doc_id, "count": 5}).json()
    answers = [{"topic": "т", "correct": correct}] * len(quiz["questions"])
    return client.post("/api/progress/quiz", headers=h, json={"document_id": doc_id, "quiz_id": quiz["quiz_id"], "answers": answers}).json(), quiz

# ---------- Кристали ----------
def test_crystals_for_quiz_exam_and_lab():
    h = auth_headers("gems@example.com")
    doc = upload(h)
    start = client.get("/api/crystals", headers=h).json()
    assert start["balance"] == 0 and start["level"]["name"] == "Новачок" and start["unlocked"] == ["grid"]

    quiz = client.post("/api/study/quiz", headers=h, json={"document_id": doc["id"], "count": 4}).json()
    answers = [{"topic": "т", "correct": True}] * 3 + [{"topic": "т", "correct": False}]
    r = client.post("/api/progress/quiz", headers=h, json={"document_id": doc["id"], "quiz_id": quiz["quiz_id"], "answers": answers})
    c = r.json()["crystals"]
    assert c["awarded"] == 5 and [x["amount"] for x in c["reasons"]] == [3, 2]  # 3 правильні + бонус за перше заняття дня

    # лабораторія: нагорода одноразова, невідомі завдання не приймаються
    assert client.post("/api/crystals/lab", headers=h, json={"lab": "triangle", "challenge": "right"}).json()["awarded"] == 3
    assert client.post("/api/crystals/lab", headers=h, json={"lab": "triangle", "challenge": "right"}).json()["awarded"] == 0
    assert client.post("/api/crystals/lab", headers=h, json={"lab": "triangle", "challenge": "hack"}).status_code == 400

    # контрольна: кристали = оцінка, один раз
    exam = client.post("/api/exams", headers=h, json={"document_ids": [doc["id"]], "count": 3, "minutes": None}).json()
    answers = {str(t["n"]): (t["options"].index(str(2 * t["n"])) if t["type"] == "choice" else str(2 * t["n"])) for t in exam["tasks"]}
    res = client.post(f"/api/exams/{exam['id']}/submit", headers=h, json={"answers": answers}).json()
    assert res["grade"] == 12 and res["crystals"]["awarded"] == 17  # 12 + 5 бонус за «12»
    again = client.post(f"/api/exams/{exam['id']}/submit", headers=h, json={"answers": answers}).json()
    assert again["crystals"] is None

    me = client.get("/api/crystals", headers=h).json()
    assert me["balance"] == 25 and me["level"]["name"] == "Учень" and me["events"][0]["amount"] == 17


def test_quiz_crystals_daily_cap():
    from app import crystals

    h = auth_headers("farmer@example.com")
    doc = upload(h)
    total = 0
    for _ in range(10):  # 10 різних тестів по 5 правильних = 50, але ліміт 40
        res, _quiz = _quiz_and_save(h, doc["id"])
        total += res["crystals"]["awarded"]
    assert total == crystals.QUIZ_DAILY_CAP + crystals.STREAK_BONUS


def test_unlock_theme():
    h = auth_headers("shopper@example.com")
    r = client.post("/api/crystals/unlock", headers=h, json={"theme": "lines"})
    assert r.status_code == 400 and "Не вистачає 25" in r.json()["detail"]
    doc = upload(h)
    for _ in range(6):  # 6 тестів × 5 = 30 + 2 за перше заняття = 32
        _quiz_and_save(h, doc["id"])
    assert client.post("/api/crystals/unlock", headers=h, json={"theme": "lines"}).json()["balance"] == 32 - 25
    me = client.get("/api/crystals", headers=h).json()
    assert "lines" in me["unlocked"] and me["balance"] == 7
    # повторна покупка не списує вдруге
    assert client.post("/api/crystals/unlock", headers=h, json={"theme": "lines"}).json()["balance"] == 7


# ---------- Задача дня ----------
def test_daily_problem():
    _seed_library()
    h = auth_headers("daily@example.com")
    d = client.get("/api/daily", headers=h).json()
    assert d["question"] and d["answer"] is None and d["tries"] == 0
    # та сама задача для іншого учня
    h2 = auth_headers("daily2@example.com")
    assert client.get("/api/daily", headers=h2).json()["question"] == d["question"]

    wrong = client.post("/api/daily/answer", headers=h, json={"answer": "-999"}).json()
    assert wrong["correct"] is False and wrong["tries"] == 1 and wrong["answer"] is None
    import re
    n = int(re.search(r"\$(\d+) \+", d["question"]).group(1))
    ok = client.post("/api/daily/answer", headers=h, json={"answer": f"{2 * n},0"}).json()
    assert ok["correct"] and ok["solved"] and ok["answer"] and ok["crystals"]["awarded"] >= 5
    # після розв'язання нових нагород немає
    assert client.post("/api/daily/answer", headers=h, json={"answer": str(2 * n)}).json()["crystals"] is None

    # три невдалі спроби — показуємо розв'язок
    for _ in range(3):
        last = client.post("/api/daily/answer", headers=h2, json={"answer": "0"}).json()
    assert last["tries"] == 3 and last["answer"] and last["explanation"] and not last["solved"]



def test_same_quiz_gives_crystals_once():
    """Повторне проходження того самого тесту — статистика оновлюється, кристалів немає."""
    h = auth_headers("retake@example.com")
    doc = upload(h)
    first, quiz = _quiz_and_save(h, doc["id"])
    assert first["crystals"]["awarded"] > 0 and first["crystals"]["repeat"] is False
    again = client.post("/api/progress/quiz", headers=h, json={"document_id": doc["id"], "quiz_id": quiz["quiz_id"], "answers": [{"topic": "т", "correct": True}] * 5}).json()
    assert again["crystals"]["awarded"] == 0 and again["crystals"]["repeat"] is True
    assert client.get("/api/progress", headers=h).json()["total_answers"] == 10  # статистика оновилась

    # без quiz_id, з вигаданим чи чужим — кристалів немає
    no_id = client.post("/api/progress/quiz", headers=h, json={"document_id": doc["id"], "answers": [{"topic": "т", "correct": True}]}).json()
    fake = client.post("/api/progress/quiz", headers=h, json={"document_id": doc["id"], "quiz_id": "deadbeef", "answers": [{"topic": "т", "correct": True}]}).json()
    assert no_id["crystals"] is None and fake["crystals"] is None
    other = auth_headers("thief@example.com")
    # чужий документ взагалі не приймається, а чужий тест без документа не дає кристалів
    assert client.post("/api/progress/quiz", headers=other, json={"document_id": doc["id"], "quiz_id": quiz["quiz_id"], "answers": [{"topic": "т", "correct": True}]}).status_code == 404
    stolen = client.post("/api/progress/quiz", headers=other, json={"quiz_id": quiz["quiz_id"], "answers": [{"topic": "т", "correct": True}]}).json()
    assert stolen["crystals"] is None


def test_quiz_crystals_capped_by_question_count():
    h = auth_headers("inflate@example.com")
    doc = upload(h)
    quiz = client.post("/api/study/quiz", headers=h, json={"document_id": doc["id"], "count": 2}).json()
    n = len(quiz["questions"])
    res = client.post("/api/progress/quiz", headers=h, json={"document_id": doc["id"], "quiz_id": quiz["quiz_id"], "answers": [{"topic": "т", "correct": True}] * 40}).json()
    assert res["crystals"]["reasons"][0]["amount"] == n  # не більше, ніж питань у тесті
