from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from .. import crystals
from ..auth import get_current_user
from ..db import get_db
from ..models import User

router = APIRouter(prefix="/api/crystals", tags=["crystals"])

LAB_REWARD = 3
# Завдання лабораторії, за які можна отримати кристали (сервер приймає лише відомі)
LAB_CHALLENGES = {
    "triangle": {"right", "iso", "obtuse120", "area12", "equi", "hout"},
    "pythagoras": {"c25", "c65", "c75", "iso"},
    "inscribed": {"right", "c120", "obtuse"},
    "unit": {"m1", "tg", "c120", "eq3"},
    "parabola": {"none", "one", "vertex", "down"},
}


class LabIn(BaseModel):
    lab: str
    challenge: str


class UnlockIn(BaseModel):
    theme: str


@router.get("")
def my_crystals(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    earned = crystals.total_earned(db, user.id)
    return {
        "balance": crystals.balance(db, user.id),
        "earned": earned,
        "level": crystals.level_info(earned),
        "events": crystals.recent_events(db, user.id),
        "themes": [{"id": k, **v} for k, v in crystals.THEMES.items()],
        "unlocked": crystals.unlocked_items(db, user.id),
    }


@router.post("/lab")
def lab_challenge(data: LabIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if data.challenge not in LAB_CHALLENGES.get(data.lab, set()):
        raise HTTPException(400, "Невідоме завдання")
    return crystals.award(db, user.id, LAB_REWARD, "Завдання в лабораторії", "lab", ref=f"lab:{data.lab}:{data.challenge}")


@router.post("/unlock")
def unlock_theme(data: UnlockIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    theme = crystals.THEMES.get(data.theme)
    if not theme:
        raise HTTPException(404, "Такого оформлення немає")
    if data.theme in crystals.unlocked_items(db, user.id):
        return {"ok": True, "balance": crystals.balance(db, user.id)}
    if not crystals.spend(db, user.id, theme["price"], f"Оформлення «{theme['title']}»", ref=f"theme:{data.theme}"):
        need = theme["price"] - crystals.balance(db, user.id)
        raise HTTPException(400, f"Не вистачає {need} кристалів")
    return {"ok": True, "balance": crystals.balance(db, user.id)}
