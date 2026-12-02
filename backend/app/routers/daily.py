"""Задача дня: щодня нова задача з бібліотеки тем, одна для всіх учнів."""
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import crystals, library
from ..auth import get_current_user
from ..db import get_db
from ..models import DailyAttempt, DailyProblem, Document, User
from ..rag import prompts
from ..rag.answers import normalize
from ..rag.llm import get_llm, loads_latex_json
from .exams import _validate_task
from .study import _ordered_chunks, _spread_sample

router = APIRouter(prefix="/api/daily", tags=["daily"])

MAX_TRIES = 3
REWARD = 5


class DailyAnswerIn(BaseModel):
    answer: str = Field(min_length=1, max_length=100)


def _today():
    return datetime.now().astimezone().date()


def _generate(db: Session) -> DailyProblem:
    day = _today()
    sys_id = library.system_user_id(db)
    docs = list(db.scalars(select(Document).where(Document.user_id == sys_id).order_by(Document.stored_path)))
    if not docs:
        raise HTTPException(503, "Теми ще готуються, задача дня з'явиться за хвилину")
    doc = docs[day.toordinal() % len(docs)]  # щодня інша тема, по колу
    system = prompts.EXAM_SYSTEM.format(
        kind_name="одну цікаву задачу дня", count=1, open_count=1,
        difficulty="середній рівень: задача має бути цікавою, але посильною за 5–10 хвилин.",
    )
    material = f"Тема: {doc.filename}\n{_spread_sample(_ordered_chunks(doc), 3000)}"
    for _ in range(2):  # одна повторна спроба, якщо модель зіпсувала задачу
        try:
            payload = loads_latex_json(get_llm().chat(system, prompts.STUDY_USER.format(topic_line="", material=material), json_mode=True, temperature=0.7))
            tasks = [t for raw in payload.get("tasks", []) if isinstance(raw, dict) and (t := _validate_task(raw)) and t["type"] == "open"]
        except Exception:
            tasks = []
        if tasks:
            break
    else:
        raise HTTPException(503, "Не вдалося скласти задачу дня, спробуйте пізніше")
    problem = DailyProblem(day=day, topic_title=doc.filename, task=tasks[0])
    try:
        db.add(problem)
        db.commit()
    except IntegrityError:  # хтось інший щойно створив задачу на сьогодні
        db.rollback()
        problem = db.scalar(select(DailyProblem).where(DailyProblem.day == day))
    return problem


def _state(problem: DailyProblem, attempt: DailyAttempt | None) -> dict:
    tries = attempt.tries if attempt else 0
    solved = bool(attempt and attempt.solved)
    reveal = solved or tries >= MAX_TRIES
    return {
        "date": problem.day.isoformat(),
        "topic": problem.topic_title,
        "question": problem.task["question"],
        "tries": tries,
        "max_tries": MAX_TRIES,
        "solved": solved,
        "reward": REWARD,
        "answer": problem.task["answer"] if reveal else None,
        "explanation": problem.task["explanation"] if reveal else None,
    }


@router.get("")
def daily(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    problem = db.scalar(select(DailyProblem).where(DailyProblem.day == _today())) or _generate(db)
    attempt = db.scalar(select(DailyAttempt).where(DailyAttempt.user_id == user.id, DailyAttempt.problem_id == problem.id))
    return _state(problem, attempt)


@router.post("/answer")
def answer_daily(data: DailyAnswerIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    problem = db.scalar(select(DailyProblem).where(DailyProblem.day == _today()))
    if not problem:
        raise HTTPException(404, "Задачу дня ще не створено")
    attempt = db.scalar(select(DailyAttempt).where(DailyAttempt.user_id == user.id, DailyAttempt.problem_id == problem.id))
    if not attempt:
        attempt = DailyAttempt(user_id=user.id, problem_id=problem.id, tries=0, solved=False)
        db.add(attempt)
    if attempt.solved or attempt.tries >= MAX_TRIES:
        return {**_state(problem, attempt), "correct": attempt.solved, "crystals": None}
    attempt.tries += 1
    correct = normalize(data.answer) == normalize(problem.task["answer"])
    attempt.solved = correct
    db.commit()
    reward = crystals.award(db, user.id, REWARD, "Задача дня", "daily", ref=f"daily:{problem.day.isoformat()}") if correct else None
    return {**_state(problem, attempt), "correct": correct, "crystals": reward}
