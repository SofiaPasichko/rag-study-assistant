"""Контрольні та самостійні роботи.

Правильні відповіді, розв'язки й підказки зберігаються лише на сервері: учень отримує
умови без відповідей, підказку — тільки коли сам попросить (і тоді бали за завдання зменшуються),
а розбір із відповідями — після здачі роботи.
"""
from datetime import datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..config import settings
from .. import crystals
from ..db import get_db
from ..models import ExamAttempt, QuizAnswer, User
from ..rag import prompts
from ..rag.answers import fix_correct_index, normalize
from ..rag.llm import RateLimitExceeded, RequestTooLarge, get_llm, loads_latex_json
from ..schemas import ExamIn, ExamListItem, ExamOut, ExamReviewTask, ExamSubmitIn, ExamTask, QuizQuestion
from .documents import get_user_document
from .study import MIN_PART_CHARS, _ordered_chunks, _spread_sample

router = APIRouter(prefix="/api/exams", tags=["exams"])

POINTS = {"choice": 1.0, "open": 2.0}  # як на НМТ: відкрита відповідь важить більше
HINT_PENALTY = 0.5  # із підказкою завдання дає половину балів
KIND_TITLE = {"control": "Контрольна робота", "independent": "Самостійна робота"}
LEVELS = [(3, "початковий"), (6, "середній"), (9, "достатній"), (12, "високий")]


def _utc(dt: datetime | None) -> datetime | None:
    return dt if dt is None or dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def grade_12(score: float, max_score: float) -> int:
    """Оцінка за 12-бальною шкалою пропорційно до відсотка балів (мінімум 1)."""
    if max_score <= 0:
        return 1
    g = Decimal(score * 12 / max_score).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    return int(min(12, max(1, g)))


def level_of(grade: int) -> str:
    return next(name for top, name in LEVELS if grade <= top)


def _validate_task(raw: dict) -> dict | None:
    """Перевіряє завдання від моделі; повертає підготовлене завдання або None, якщо воно зіпсоване."""
    try:
        kind = raw.get("type", "choice")
        base = {
            "topic": str(raw.get("topic") or "Без теми")[:120],
            "question": str(raw["question"]),
            "explanation": str(raw.get("explanation", "")),
            "hint": str(raw.get("hint", "")),
            "answer": str(raw.get("answer", "")).strip(),
        }
        if not base["question"].strip() or not base["answer"]:
            return None
        if kind == "open":
            if not normalize(base["answer"]).startswith("num:"):
                return None  # відкрита відповідь має бути одним числом, інакше її не перевірити
            return {**base, "type": "open", "options": [], "correct_index": None}
        q = fix_correct_index(
            QuizQuestion(question=base["question"], options=list(raw.get("options") or []), correct_index=0, answer=base["answer"])
        )
        if q is None or len(q.options) < 3:
            return None
        return {**base, "type": "choice", "options": q.options, "correct_index": q.correct_index, "answer": q.options[q.correct_index]}
    except (KeyError, TypeError, ValidationError):
        return None


def _out(exam: ExamAttempt) -> ExamOut:
    started = _utc(exam.started_at)
    tasks = [
        ExamTask(
            n=i + 1,
            type=t["type"],
            topic=t["topic"],
            question=t["question"],
            options=t["options"],
            points=t["points"],
            has_hint=exam.kind == "independent" and bool(t["hint"]),
        )
        for i, t in enumerate(exam.questions)
    ]
    out = ExamOut(
        id=exam.id,
        kind=exam.kind,
        title=exam.title,
        minutes=exam.minutes,
        started_at=started,
        deadline=started + timedelta(minutes=exam.minutes) if exam.minutes else None,
        finished=exam.finished_at is not None,
        tasks=tasks,
        hints={str(n): exam.questions[n - 1]["hint"] for n in exam.hints_used},
        max_score=exam.max_score,
    )
    if exam.finished_at is None:
        return out
    review = []
    for task, t in zip(tasks, exam.questions):
        user_answer = (exam.answers or {}).get(str(task.n))
        correct = _is_correct(t, user_answer)
        hint_used = task.n in exam.hints_used
        review.append(
            ExamReviewTask(
                **task.model_dump(),
                user_answer=user_answer,
                correct=correct,
                earned=(t["points"] * (HINT_PENALTY if hint_used else 1)) if correct else 0,
                answer=t["answer"],
                correct_index=t["correct_index"],
                explanation=t["explanation"],
                hint_used=hint_used,
            )
        )
    out.review = review
    out.score = exam.score
    out.grade = exam.grade
    out.level = level_of(exam.grade)
    out.finished_at = _utc(exam.finished_at)
    out.tasks = []  # після здачі все є в розборі
    return out


def _is_correct(task: dict, user_answer) -> bool:
    if user_answer is None or user_answer == "":
        return False
    if task["type"] == "choice":
        try:
            return int(user_answer) == task["correct_index"]
        except (TypeError, ValueError):
            return False
    return normalize(str(user_answer)) == normalize(task["answer"])


def _get_exam(db: Session, user: User, exam_id: int) -> ExamAttempt:
    exam = db.get(ExamAttempt, exam_id)
    if not exam or exam.user_id != user.id:
        raise HTTPException(404, "Роботу не знайдено")
    return exam


@router.post("", response_model=ExamOut, status_code=201)
def create_exam(data: ExamIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    docs = [get_user_document(db, user, i) for i in dict.fromkeys(data.document_ids)]
    if data.kind == "independent" and len(docs) > 1:
        raise HTTPException(400, "Самостійна робота — з однієї теми")

    per_doc = settings.STUDY_PART_CHARS // len(docs)
    open_count = max(1, round(data.count * (0.3 if data.kind == "independent" else 0.4)))
    kind_name, difficulty = prompts.EXAM_KIND[data.kind]
    system = prompts.EXAM_SYSTEM.format(kind_name=kind_name, count=data.count, open_count=open_count, difficulty=difficulty)

    while True:
        material = "\n\n---\n\n".join(f"Тема: {d.filename}\n{_spread_sample(_ordered_chunks(d), per_doc)}" for d in docs)
        try:
            raw = get_llm().chat(system, prompts.STUDY_USER.format(topic_line="", material=material), json_mode=True, temperature=0.5)
            payload = loads_latex_json(raw)
            break
        except RequestTooLarge as e:
            per_doc //= 2
            if per_doc < MIN_PART_CHARS // 2:
                raise HTTPException(413, str(e))
        except RateLimitExceeded as e:
            raise HTTPException(429, str(e))
        except ValueError:  # некоректний JSON
            raise HTTPException(502, "Модель повернула некоректні завдання, спробуйте ще раз")
        except Exception as e:
            raise HTTPException(502, f"Помилка LLM: {e}")

    tasks = [t for raw_task in (payload.get("tasks") or []) if isinstance(raw_task, dict) and (t := _validate_task(raw_task))][: data.count]
    if len(tasks) < max(3, data.count // 2):
        raise HTTPException(502, "Не вдалося скласти достатньо коректних завдань, спробуйте ще раз")
    for t in tasks:
        t["points"] = POINTS[t["type"]]

    exam = ExamAttempt(
        user_id=user.id,
        kind=data.kind,
        title=f"{KIND_TITLE[data.kind]}: {', '.join(d.filename for d in docs)}"[:300],
        document_ids=[d.id for d in docs],
        questions=tasks,
        minutes=data.minutes,
        hints_used=[],
        max_score=sum(t["points"] for t in tasks),
    )
    db.add(exam)
    db.commit()
    return _out(exam)


@router.get("", response_model=list[ExamListItem])
def list_exams(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    exams = db.scalars(select(ExamAttempt).where(ExamAttempt.user_id == user.id).order_by(ExamAttempt.id.desc()))
    return [
        ExamListItem(
            id=e.id, kind=e.kind, title=e.title, started_at=_utc(e.started_at), finished=e.finished_at is not None,
            score=e.score, max_score=e.max_score, grade=e.grade,
        )
        for e in exams
    ]


@router.get("/{exam_id}", response_model=ExamOut)
def get_exam(exam_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _out(_get_exam(db, user, exam_id))


@router.post("/{exam_id}/hint/{n}")
def get_hint(exam_id: int, n: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    exam = _get_exam(db, user, exam_id)
    if exam.kind != "independent":
        raise HTTPException(400, "У контрольній роботі підказок немає")
    if exam.finished_at is not None:
        raise HTTPException(409, "Роботу вже здано")
    if not 1 <= n <= len(exam.questions) or not exam.questions[n - 1]["hint"]:
        raise HTTPException(404, "Підказки до цього завдання немає")
    if n not in exam.hints_used:
        exam.hints_used = [*exam.hints_used, n]  # новий список, щоб SQLAlchemy побачив зміну
        db.commit()
    return {"hint": exam.questions[n - 1]["hint"], "points_now": exam.questions[n - 1]["points"] * HINT_PENALTY}


@router.post("/{exam_id}/submit", response_model=ExamOut)
def submit_exam(exam_id: int, data: ExamSubmitIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    exam = _get_exam(db, user, exam_id)
    if exam.finished_at is not None:
        return _out(exam)  # повторна здача (напр. таймер і кнопка одночасно) нічого не змінює

    answers = {str(k): v for k, v in data.answers.items() if v is not None and str(v).strip() != ""}
    score = 0.0
    for i, t in enumerate(exam.questions, start=1):
        ok = _is_correct(t, answers.get(str(i)))
        if ok:
            score += t["points"] * (HINT_PENALTY if i in exam.hints_used else 1)
        # кожне завдання — у статистику «Прогресу» по підтемах
        db.add(QuizAnswer(user_id=user.id, document_id=exam.document_ids[0] if exam.document_ids else None, topic=t["topic"], correct=ok))

    exam.answers = answers
    exam.score = score
    exam.grade = grade_12(score, exam.max_score)
    exam.finished_at = datetime.now(timezone.utc)
    db.commit()
    out = _out(exam)
    # кристали: стільки, яка оцінка; за «12» — ще 5 бонусних
    bonus = 5 if exam.grade == 12 else 0
    name = "Контрольна" if exam.kind == "control" else "Самостійна"
    out.crystals = crystals.award(db, user.id, exam.grade + bonus, f"{name}: оцінка {exam.grade}", "exam", ref=f"exam:{exam.id}")
    return out
