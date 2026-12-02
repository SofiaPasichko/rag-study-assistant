"""Вбудована бібліотека тем зі шкільної програми (папка app/library/*.md).

Теми належать службовому користувачу і доступні всім учням для чату, конспекту й тренувань,
але не показуються в «Моїх матеріалах» і не видаляються. При старті сервера теми індексуються;
якщо текст теми або модель embeddings змінились — тема переіндексовується автоматично.
"""
import hashlib
import logging
import re
import secrets
import threading
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import settings
from .db import SessionLocal
from .models import Chunk, Document, User
from .rag.chunking import chunk_pages
from .rag.llm import get_llm
from .rag.retriever import to_blob

log = logging.getLogger(__name__)

LIBRARY_DIR = Path(__file__).parent / "library"
SYSTEM_EMAIL = "library@system.local"
PATH_PREFIX = "builtin:"

_state = {"ready": False, "error": None}
_system_id: int | None = None


@dataclass
class Topic:
    slug: str
    title: str
    grade: str
    section: str
    body: str

    @property
    def signature(self) -> str:
        # змінився текст, модель пошуку чи нарізка — треба переіндексувати
        key = f"{self.body}|{settings.EMBED_PROVIDER}|{settings.LOCAL_EMBED_MODEL}|{settings.CHUNK_SIZE}|{settings.CHUNK_OVERLAP}"
        return hashlib.sha1(key.encode()).hexdigest()[:12]

    @property
    def stored_path(self) -> str:
        return f"{PATH_PREFIX}{self.slug}:{self.signature}"


def load_topics() -> list[Topic]:
    topics = []
    for path in sorted(LIBRARY_DIR.glob("*.md")):
        text = path.read_text(encoding="utf-8")
        m = re.match(r"---\n(.*?)\n---\n(.*)", text, re.S)
        if not m:
            continue
        meta = dict(line.split(":", 1) for line in m.group(1).splitlines() if ":" in line)
        meta = {k.strip(): v.strip() for k, v in meta.items()}
        topics.append(Topic(path.stem, meta.get("title", path.stem), meta.get("grade", ""), meta.get("section", ""), m.group(2).strip()))
    return topics


def system_user_id(db: Session) -> int:
    global _system_id
    if _system_id is not None and db.get(User, _system_id):
        return _system_id
    user = db.scalar(select(User).where(User.email == SYSTEM_EMAIL))
    if not user:
        # пароль, під яким неможливо увійти: це не bcrypt-хеш
        user = User(email=SYSTEM_EMAIL, name="Бібліотека", password_hash=f"!disabled-{secrets.token_hex(8)}")
        db.add(user)
        db.commit()
    _system_id = user.id
    return user.id


def is_builtin(doc: Document) -> bool:
    return doc.stored_path.startswith(PATH_PREFIX)


def seed(db: Session) -> int:
    """Індексує нові та змінені теми. Повертає кількість переіндексованих."""
    sys_id = system_user_id(db)
    topics = load_topics()
    existing = {d.stored_path.split(":")[1]: d for d in db.scalars(select(Document).where(Document.user_id == sys_id))}
    changed = 0
    for t in topics:
        doc = existing.pop(t.slug, None)
        if doc and doc.stored_path == t.stored_path and doc.filename == t.title:
            continue
        chunks = chunk_pages([(None, t.body)], settings.CHUNK_SIZE, settings.CHUNK_OVERLAP)
        vectors = get_llm().embed([c.text for c in chunks])
        if doc is None:
            doc = Document(user_id=sys_id)
            db.add(doc)
        doc.filename = t.title
        doc.stored_path = t.stored_path
        doc.num_chars = len(t.body)
        doc.num_chunks = len(chunks)
        doc.summary = None
        doc.chunks = [Chunk(idx=i, page=None, text=c.text, embedding=to_blob(v)) for i, (c, v) in enumerate(zip(chunks, vectors))]
        db.commit()
        changed += 1
    for doc in existing.values():  # тему видалили з папки
        db.delete(doc)
        db.commit()
    return changed


def seed_in_background() -> None:
    """Запускається при старті сервера: перша індексація може тривати хвилину (модель пошуку)."""

    def run():
        try:
            with SessionLocal() as db:
                n = seed(db)
            log.info("Бібліотека тем готова (переіндексовано: %s)", n)
            _state["ready"] = True
        except Exception as e:  # сервер має працювати й без бібліотеки
            log.exception("Не вдалося проіндексувати бібліотеку тем")
            _state["error"] = str(e)

    threading.Thread(target=run, daemon=True).start()


def mark_ready() -> None:
    _state["ready"] = True


def status() -> dict:
    return dict(_state)
