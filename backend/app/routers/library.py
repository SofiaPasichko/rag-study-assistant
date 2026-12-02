from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import library
from ..auth import get_current_user
from ..db import get_db
from ..models import Document, User
from ..schemas import LibraryOut, LibraryTopicOut

router = APIRouter(prefix="/api/library", tags=["library"])


@router.get("", response_model=LibraryOut)
def list_topics(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Теми шкільної програми, вбудовані в застосунок (у порядку від 5 до 11 класу)."""
    sys_id = library.system_user_id(db)
    docs = {d.stored_path: d for d in db.scalars(select(Document).where(Document.user_id == sys_id))}
    topics = [
        LibraryTopicOut(id=docs[t.stored_path].id, slug=t.slug, title=t.title, grade=t.grade, section=t.section)
        for t in library.load_topics()
        if t.stored_path in docs
    ]
    st = library.status()
    return LibraryOut(ready=st["ready"] or bool(topics), error=st["error"], topics=topics)
