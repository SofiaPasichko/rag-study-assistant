import json
from dataclasses import dataclass

import base64
import io

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..config import settings
from ..db import SessionLocal, get_db
from ..models import ChatMessage, User
from ..rag import prompts
from ..rag.llm import RateLimitExceeded, RequestTooLarge, get_llm
from ..rag.retriever import search
from ..schemas import ChatIn, ChatMessageOut, ChatOut, ImageProblemOut, Source

router = APIRouter(prefix="/api/chat", tags=["chat"])

HISTORY_TURNS = 6  # скільки останніх повідомлень передавати моделі
FOLLOWUP_MAX_LEN = 80  # коротке питання на кшталт «поясни простіше» вважаємо уточненням


@dataclass
class Prepared:
    sources: list[Source]
    user_prompt: str


def _prepare(data: ChatIn, user: User, db: Session) -> Prepared:
    """Retrieval + збирання промпту. Спільне для звичайного і потокового чату."""
    recent = list(
        db.scalars(
            select(ChatMessage).where(ChatMessage.user_id == user.id).order_by(ChatMessage.id.desc()).limit(HISTORY_TURNS)
        )
    )[::-1]

    # Для коротких уточнень («дай приклад», «поясни простіше») шукаємо разом із попереднім питанням,
    # інакше пошук не знайде, про що йдеться
    query = data.question
    last_question = next((m.content for m in reversed(recent) if m.role == "user"), None)
    if last_question and len(data.question) < FOLLOWUP_MAX_LEN:
        query = f"{last_question}\n{data.question}"

    try:
        hits = search(db, user.id, query, settings.TOP_K, data.document_ids)
    except RuntimeError as e:
        raise HTTPException(400, str(e))
    if not hits:
        raise HTTPException(400, "Спочатку завантажте хоча б один документ")

    sources = [
        Source(
            n=i + 1,
            document_id=h.chunk.document_id,
            filename=h.filename,
            page=h.chunk.page,
            snippet=h.chunk.text[:300],
            score=round(h.score, 3),
        )
        for i, h in enumerate(hits)
    ]
    context = "\n\n".join(
        f"[{s.n}] (Документ: {s.filename}{f', с. {s.page}' if s.page else ''})\n{h.chunk.text}" for s, h in zip(sources, hits)
    )
    history = "\n".join(f"{'Студент' if m.role == 'user' else 'Асистент'}: {m.content[:500]}" for m in recent) or "(немає)"
    return Prepared(sources, prompts.CHAT_USER.format(history=history, context=context, question=data.question))


def _save(db: Session, user_id: int, question: str, answer: str, sources: list[Source]) -> int:
    db.add(ChatMessage(user_id=user_id, role="user", content=question))
    msg = ChatMessage(user_id=user_id, role="assistant", content=answer, sources=[s.model_dump() for s in sources])
    db.add(msg)
    db.commit()
    return msg.id


def _llm_error(e: Exception) -> tuple[int, str]:
    if isinstance(e, RateLimitExceeded):
        return 429, str(e)
    if isinstance(e, RequestTooLarge):
        return 413, str(e)
    return 502, f"Помилка LLM: {e}"


@router.post("", response_model=ChatOut)
def ask(data: ChatIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    prep = _prepare(data, user, db)
    try:
        answer = get_llm().chat(prompts.CHAT_SYSTEM, prep.user_prompt)
    except Exception as e:
        raise HTTPException(*_llm_error(e))
    _save(db, user.id, data.question, answer, prep.sources)
    return ChatOut(answer=answer, sources=prep.sources)


@router.post("/stream")
def ask_stream(data: ChatIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Те саме, що POST /api/chat, але відповідь приходить шматочками (Server-Sent Events).

    Події (кожна — рядок `data: {json}`):
      {"type": "sources", "sources": [...]}   — одразу, ще до відповіді
      {"type": "token", "text": "..."}        — черговий шматок відповіді
      {"type": "done", "message_id": 42}      — кінець, відповідь збережено в історію
      {"type": "error", "status": 429, "detail": "..."}
    """
    prep = _prepare(data, user, db)  # помилки пошуку повертаються звичайним HTTP-кодом
    user_id = user.id

    def sse(payload: dict) -> str:
        return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"

    def events():
        yield sse({"type": "sources", "sources": [s.model_dump() for s in prep.sources]})
        parts: list[str] = []
        try:
            for text in get_llm().stream(prompts.CHAT_SYSTEM, prep.user_prompt):
                parts.append(text)
                yield sse({"type": "token", "text": text})
        except Exception as e:
            status, detail = _llm_error(e)
            yield sse({"type": "error", "status": status, "detail": detail})
            return
        # сесія запиту вже закрита, коли йде потік, тому для збереження відкриваємо нову
        with SessionLocal() as session:
            message_id = _save(session, user_id, data.question, "".join(parts).strip(), prep.sources)
        yield sse({"type": "done", "message_id": message_id})

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp"}
IMAGE_MAX_SIDE = 1600  # більше не потрібно для тексту, а запит стає легшим


def _prepare_image(raw: bytes) -> str:
    """Зменшує фото з телефона і перетворює на JPEG base64."""
    from PIL import Image, ImageOps

    try:
        img = Image.open(io.BytesIO(raw))
        img = ImageOps.exif_transpose(img)  # фото з телефона часто «лежить на боці»
    except Exception:
        raise HTTPException(400, "Не вдалося відкрити зображення. Підійде JPG, PNG або WEBP.")
    img = img.convert("RGB")
    img.thumbnail((IMAGE_MAX_SIDE, IMAGE_MAX_SIDE))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=88)
    return base64.b64encode(buf.getvalue()).decode()


@router.post("/image", response_model=ImageProblemOut)
async def read_problem_from_image(file: UploadFile = File(...), user: User = Depends(get_current_user)):
    """Фото задачі → текст умови (з формулами в LaTeX). Розв'язує вже звичайний чат,
    щоб учень встиг перевірити, чи правильно розпізнано умову."""
    if file.content_type not in IMAGE_TYPES:
        raise HTTPException(400, "Підійде фото у форматі JPG, PNG або WEBP")
    raw = await file.read()
    if len(raw) > settings.MAX_IMAGE_MB * 1024 * 1024:
        raise HTTPException(413, f"Фото більше за {settings.MAX_IMAGE_MB} МБ")
    image_b64 = _prepare_image(raw)
    try:
        text = get_llm().read_image(prompts.IMAGE_PROBLEM, image_b64)
    except NotImplementedError as e:
        raise HTTPException(400, str(e))
    except Exception as e:
        raise HTTPException(*_llm_error(e))
    if not text or "НЕ_ЗАДАЧА" in text:
        raise HTTPException(422, "На фото не видно математичного завдання. Сфотографуйте умову ближче й рівніше.")
    return ImageProblemOut(text=text)


@router.get("/history", response_model=list[ChatMessageOut])
def history(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    msgs = db.scalars(select(ChatMessage).where(ChatMessage.user_id == user.id).order_by(ChatMessage.id))
    return [
        ChatMessageOut(id=m.id, role=m.role, content=m.content, sources=m.sources, created_at=m.created_at) for m in msgs
    ]


@router.delete("/history", status_code=204)
def clear_history(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.execute(delete(ChatMessage).where(ChatMessage.user_id == user.id))
    db.commit()
