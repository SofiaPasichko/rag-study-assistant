import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..config import settings
from ..db import get_db
from ..library import is_builtin
from ..models import Chunk, Document, User
from ..rag.chunking import chunk_pages
from ..rag.llm import get_llm
from ..rag.parsing import SUPPORTED_EXTENSIONS, extract_pages
from ..rag.retriever import to_blob
from ..schemas import DocumentOut

router = APIRouter(prefix="/api/documents", tags=["documents"])


def _out(d: Document) -> DocumentOut:
    return DocumentOut(id=d.id, filename=d.filename, num_chars=d.num_chars, num_chunks=d.num_chunks, created_at=d.created_at)


def get_user_document(db: Session, user: User, document_id: int, allow_builtin: bool = True) -> Document:
    """Документ учня або (якщо дозволено) тема з вбудованої бібліотеки."""
    doc = db.get(Document, document_id)
    if not doc or not (doc.user_id == user.id or (allow_builtin and is_builtin(doc))):
        raise HTTPException(404, "Документ не знайдено")
    return doc


@router.get("", response_model=list[DocumentOut])
def list_documents(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    docs = db.scalars(select(Document).where(Document.user_id == user.id).order_by(Document.created_at.desc()))
    return [_out(d) for d in docs]


@router.post("", response_model=DocumentOut, status_code=201)
async def upload_document(
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    filename = Path(file.filename or "file").name
    ext = Path(filename).suffix.lower()
    if ext not in SUPPORTED_EXTENSIONS:
        raise HTTPException(400, f"Підтримуються лише: {', '.join(sorted(SUPPORTED_EXTENSIONS))}")

    content = await file.read()
    if len(content) > settings.MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(413, f"Файл більший за {settings.MAX_UPLOAD_MB} МБ")

    # 1. Зберігаємо файл
    user_dir = settings.UPLOAD_DIR / str(user.id)
    user_dir.mkdir(parents=True, exist_ok=True)
    stored = user_dir / f"{uuid.uuid4().hex}{ext}"
    stored.write_bytes(content)

    # 2. Витягуємо текст і ріжемо на фрагменти
    try:
        pages = extract_pages(stored)
    except Exception as e:  # пошкоджений файл тощо
        stored.unlink(missing_ok=True)
        raise HTTPException(400, f"Не вдалося прочитати файл: {e}")
    chunks = chunk_pages(pages, settings.CHUNK_SIZE, settings.CHUNK_OVERLAP)
    if not chunks:
        stored.unlink(missing_ok=True)
        raise HTTPException(400, "У файлі не знайдено тексту (можливо, це скан без OCR)")

    # 3. Рахуємо embeddings і зберігаємо
    try:
        vectors = get_llm().embed([c.text for c in chunks])
    except Exception as e:
        stored.unlink(missing_ok=True)
        raise HTTPException(502, f"Помилка сервісу embeddings: {e}")

    doc = Document(
        user_id=user.id,
        filename=filename,
        stored_path=str(stored),
        num_chars=sum(len(t) for _, t in pages),
        num_chunks=len(chunks),
    )
    doc.chunks = [Chunk(idx=i, page=c.page, text=c.text, embedding=to_blob(v)) for i, (c, v) in enumerate(zip(chunks, vectors))]
    db.add(doc)
    db.commit()
    return _out(doc)


@router.delete("/{document_id}", status_code=204)
def delete_document(document_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    doc = get_user_document(db, user, document_id, allow_builtin=False)  # теми бібліотеки не видаляються
    Path(doc.stored_path).unlink(missing_ok=True)
    db.delete(doc)
    db.commit()
