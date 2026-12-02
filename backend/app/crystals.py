"""Кристали: нагороди за навчання, рівні та покупки оформлення.

Нараховує лише сервер — за подіями, які він сам бачить (здана контрольна, збережені відповіді
тренування, виконане завдання лабораторії, задача дня). Поле ref робить нагороду одноразовою.
"""
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .models import CrystalEvent

LEVELS = [
    (0, "Новачок"),
    (20, "Учень"),
    (60, "Дослідник"),
    (150, "Знавець"),
    (300, "Майстер"),
    (600, "Геній математики"),
]
QUIZ_DAILY_CAP = 40  # максимум кристалів за тренування на день — щоб не «фармили» одне й те саме
STREAK_BONUS = 2  # перше заняття за день

# Оформлення, яке можна відкрити за кристали
THEMES = {
    "grid": {"title": "Зошит у клітинку", "price": 0},
    "lines": {"title": "Зошит у лінійку", "price": 25},
    "millimeter": {"title": "Міліметрівка", "price": 60},
    "chalkboard": {"title": "Крейдяна дошка", "price": 150},
}


def _today_start() -> datetime:
    now = datetime.now().astimezone()
    return now.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)


def total_earned(db: Session, user_id: int) -> int:
    return db.scalar(select(func.coalesce(func.sum(CrystalEvent.amount), 0)).where(CrystalEvent.user_id == user_id, CrystalEvent.amount > 0)) or 0


def balance(db: Session, user_id: int) -> int:
    return db.scalar(select(func.coalesce(func.sum(CrystalEvent.amount), 0)).where(CrystalEvent.user_id == user_id)) or 0


def level_info(earned: int) -> dict:
    idx = max(i for i, (need, _) in enumerate(LEVELS) if earned >= need)
    cur_need, name = LEVELS[idx]
    nxt = LEVELS[idx + 1] if idx + 1 < len(LEVELS) else None
    return {
        "index": idx + 1,
        "name": name,
        "current_at": cur_need,
        "next_at": nxt[0] if nxt else None,
        "next_name": nxt[1] if nxt else None,
    }


def _add(db: Session, user_id: int, amount: int, reason: str, kind: str, ref: str | None) -> int:
    if amount == 0:
        return 0
    if ref is not None and db.scalar(select(CrystalEvent.id).where(CrystalEvent.user_id == user_id, CrystalEvent.ref == ref)):
        return 0
    try:
        with db.begin_nested():
            db.add(CrystalEvent(user_id=user_id, amount=amount, reason=reason, kind=kind, ref=ref))
    except IntegrityError:  # два одночасні запити з тим самим ref
        return 0
    return amount


def award(db: Session, user_id: int, amount: int, reason: str, kind: str, ref: str | None = None) -> dict:
    """Нараховує кристали (і бонус за перше заняття дня). Повертає, що побачить учень."""
    before = total_earned(db, user_id)
    if kind == "quiz":
        got_today = db.scalar(
            select(func.coalesce(func.sum(CrystalEvent.amount), 0)).where(
                CrystalEvent.user_id == user_id, CrystalEvent.kind == "quiz", CrystalEvent.created_at >= _today_start()
            )
        ) or 0
        amount = max(0, min(amount, QUIZ_DAILY_CAP - got_today))
    reasons = []
    # нагороду за цю подію вже отримано (той самий тест, контрольна, завдання)
    repeat = ref is not None and db.scalar(select(CrystalEvent.id).where(CrystalEvent.user_id == user_id, CrystalEvent.ref == ref)) is not None
    awarded = 0 if repeat else _add(db, user_id, amount, reason, kind, ref)
    if awarded:
        reasons.append({"amount": awarded, "reason": reason})
        day_ref = f"streak:{datetime.now().astimezone().date().isoformat()}"
        bonus = _add(db, user_id, STREAK_BONUS, "Перше заняття сьогодні", "streak", day_ref)
        if bonus:
            reasons.append({"amount": bonus, "reason": "Перше заняття сьогодні"})
            awarded += bonus
    db.commit()
    after = before + awarded
    lvl_before, lvl_after = level_info(before), level_info(after)
    return {
        "awarded": awarded,
        "reasons": reasons,
        "balance": balance(db, user_id),
        "level": lvl_after,
        "level_up": lvl_after["index"] > lvl_before["index"],
        "repeat": repeat,
    }


def spend(db: Session, user_id: int, amount: int, reason: str, ref: str) -> bool:
    """Списує кристали за покупку. Повторна покупка того самого (той самий ref) нічого не списує."""
    if amount <= 0:
        return True
    if balance(db, user_id) < amount:
        return False
    ok = _add(db, user_id, -amount, reason, "unlock", ref)
    db.commit()
    return bool(ok)


def unlocked_items(db: Session, user_id: int) -> list[str]:
    refs = db.scalars(select(CrystalEvent.ref).where(CrystalEvent.user_id == user_id, CrystalEvent.kind == "unlock"))
    return ["grid", *[r.split(":", 1)[1] for r in refs if r and r.startswith("theme:")]]


def recent_events(db: Session, user_id: int, limit: int = 12) -> list[dict]:
    events = db.scalars(
        select(CrystalEvent).where(CrystalEvent.user_id == user_id, CrystalEvent.amount != 0).order_by(CrystalEvent.id.desc()).limit(limit)
    )
    return [{"amount": e.amount, "reason": e.reason, "kind": e.kind, "at": e.created_at.isoformat()} for e in events]
