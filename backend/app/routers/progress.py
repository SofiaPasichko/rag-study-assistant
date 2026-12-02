"""Прогрес учня: які теми засвоєні, а які треба потренувати."""
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..auth import get_current_user
from .. import crystals
from ..db import get_db
from ..library import is_builtin
from ..models import Document, QuizAnswer, QuizSession, User
from ..schemas import DayStat, ProgressOut, QuizResultIn, TopicStat

router = APIRouter(prefix="/api/progress", tags=["progress"])

WEAK_BELOW = 60  # % правильних — тема «слабка»
MASTERED_FROM = 85  # % правильних (і щонайменше MIN_FOR_MASTERED відповідей) — «засвоєна»
MIN_FOR_MASTERED = 3
RECENT_PER_TOPIC = 10  # рівень теми рахуємо за останніми відповідями: важливо, як учень знає її зараз
DAYS_SHOWN = 14


def _level(accuracy: int, total: int) -> str:
    if accuracy < WEAK_BELOW:
        return "weak"
    if accuracy >= MASTERED_FROM and total >= MIN_FOR_MASTERED:
        return "mastered"
    return "learning"


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


@router.post("/quiz", status_code=201)
def save_quiz_result(data: QuizResultIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if data.document_id is not None:
        doc = db.get(Document, data.document_id)
        if not doc or not (doc.user_id == user.id or is_builtin(doc)):
            raise HTTPException(404, "Документ не знайдено")
    for a in data.answers:
        db.add(QuizAnswer(user_id=user.id, document_id=data.document_id, topic=a.topic.strip()[:120], correct=a.correct))
    db.commit()
    # кристали — лише за тест, який сервер справді згенерував для цього учня, і лише один раз
    session = db.get(QuizSession, data.quiz_id) if data.quiz_id else None
    if not session or session.user_id != user.id:
        return {"saved": len(data.answers), "crystals": None}
    correct = min(sum(a.correct for a in data.answers), session.count)
    reward = crystals.award(db, user.id, correct, f"Тренування: {correct} правильних", "quiz", ref=f"quiz:{session.id}")
    return {"saved": len(data.answers), "crystals": reward}


@router.get("", response_model=ProgressOut)
def get_progress(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    answers = list(db.scalars(select(QuizAnswer).where(QuizAnswer.user_id == user.id).order_by(QuizAnswer.id)))

    by_topic: dict[str, list[QuizAnswer]] = defaultdict(list)
    for a in answers:
        by_topic[a.topic.strip().lower()].append(a)

    topics = []
    for items in by_topic.values():
        recent = items[-RECENT_PER_TOPIC:]
        correct = sum(a.correct for a in recent)
        acc = round(100 * correct / len(recent))
        last = items[-1]
        topics.append(
            TopicStat(
                topic=last.topic,
                total=len(items),
                correct=sum(a.correct for a in items),
                accuracy=acc,
                level=_level(acc, len(recent)),
                document_id=last.document_id,
                last_at=_as_utc(last.created_at),
            )
        )
    topics.sort(key=lambda t: (t.accuracy, -t.total))
    weak = [t for t in topics if t.level == "weak"][:3]

    # дні з тренуваннями: графік за 2 тижні і «серія» днів поспіль
    per_day: dict[date, int] = defaultdict(int)
    for a in answers:
        per_day[_as_utc(a.created_at).astimezone().date()] += 1
    today = datetime.now().astimezone().date()
    last_days = [
        DayStat(day=(today - timedelta(days=i)).isoformat(), answers=per_day.get(today - timedelta(days=i), 0))
        for i in range(DAYS_SHOWN - 1, -1, -1)
    ]
    streak = 0
    day = today if per_day.get(today) else today - timedelta(days=1)  # сьогодні ще можна встигнути
    while per_day.get(day):
        streak += 1
        day -= timedelta(days=1)

    total = len(answers)
    correct_total = sum(a.correct for a in answers)
    return ProgressOut(
        total_answers=total,
        correct_answers=correct_total,
        accuracy=round(100 * correct_total / total) if total else 0,
        streak_days=streak,
        topics=topics,
        weak_topics=weak,
        last_days=last_days,
    )


@router.delete("", status_code=204)
def reset_progress(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.execute(delete(QuizAnswer).where(QuizAnswer.user_id == user.id))
    db.commit()
