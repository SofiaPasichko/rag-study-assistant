"""Векторний пошук по фрагментах користувача.

Для навчального проєкту ембеддинги зберігаються прямо в SQLite (BLOB),
а косинусна подібність рахується numpy. Для тисяч документів це швидко;
якщо даних стане дуже багато — можна замінити на ChromaDB / pgvector,
змінивши лише цей файл.
"""
from dataclasses import dataclass

import numpy as np
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Chunk, Document
from .llm import get_llm


def to_blob(vec: np.ndarray) -> bytes:
    return vec.astype(np.float32).tobytes()


def from_blob(blob: bytes) -> np.ndarray:
    return np.frombuffer(blob, dtype=np.float32)


@dataclass
class Hit:
    chunk: Chunk
    filename: str
    score: float


def search(db: Session, user_id: int, query: str, k: int, document_ids: list[int] | None = None) -> list[Hit]:
    from ..library import system_user_id  # тут, щоб уникнути циклічного імпорту

    # шукаємо у власних матеріалах учня і у вбудованій бібліотеці тем
    owners = [user_id, system_user_id(db)]
    stmt = (
        select(Chunk, Document.filename)
        .join(Document, Chunk.document_id == Document.id)
        .where(Document.user_id.in_(owners))
    )
    if document_ids:
        stmt = stmt.where(Document.id.in_(document_ids))
    rows = db.execute(stmt).all()
    if not rows:
        return []

    matrix = np.stack([from_blob(c.embedding) for c, _ in rows])
    q = get_llm().embed([query])[0]
    if q.shape[0] != matrix.shape[1]:
        raise RuntimeError(
            "Розмірність ембеддингів не збігається — документи проіндексовано іншою моделлю. "
            "Видаліть і завантажте їх знову."
        )
    scores = matrix @ q  # вектори нормалізовані → це косинусна подібність
    top = np.argsort(-scores)[:k]
    return [Hit(rows[i][0], rows[i][1], float(scores[i])) for i in top]
