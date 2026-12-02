"""Інструменти для навчання: конспект, квіз, флешкартки."""
import json

from fastapi import APIRouter, Depends, HTTPException
from pydantic import ValidationError
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..config import settings
from ..db import get_db
import secrets

from ..models import Chunk, QuizSession, User
from ..rag import prompts
from ..rag.answers import fix_correct_index
from ..rag.llm import RateLimitExceeded, RequestTooLarge, get_llm, loads_latex_json
from ..rag.retriever import search
from ..schemas import Flashcard, QuizIn, QuizOut, QuizQuestion, SummaryIn, SummaryOut
from .documents import get_user_document

router = APIRouter(prefix="/api/study", tags=["study"])

PART_CHARS = settings.STUDY_PART_CHARS  # скільки тексту даємо моделі за один виклик
MIN_PART_CHARS = 1500  # менше вже немає сенсу: конспект вийде поверховим


def _ordered_chunks(doc) -> list[Chunk]:
    return sorted(doc.chunks, key=lambda c: c.idx)


def _spread_sample(chunks: list[Chunk], max_chars: int) -> str:
    """Рівномірно вибирає фрагменти з усього документа, щоб квіз покривав увесь матеріал."""
    if not chunks:
        return ""
    avg = max(1, sum(len(c.text) for c in chunks) // len(chunks))
    n = max(1, min(len(chunks), max_chars // avg))
    step = len(chunks) / n
    picked = [chunks[int(i * step)] for i in range(n)]
    return "\n\n".join(c.text for c in picked)[:max_chars]


def _summarize(text: str, part_chars: int) -> str:
    llm = get_llm()
    parts = [text[i : i + part_chars] for i in range(0, len(text), part_chars)]
    if len(parts) > settings.SUMMARY_MAX_PARTS:
        # дуже довгий документ: беремо частини рівномірно з початку, середини й кінця
        step = len(parts) / settings.SUMMARY_MAX_PARTS
        parts = [parts[int(i * step)] for i in range(settings.SUMMARY_MAX_PARTS)]
    if len(parts) == 1:
        return llm.chat(prompts.SUMMARY_FINAL_SYSTEM, f"Матеріал:\n{parts[0]}")
    # map-reduce: спершу конспект кожної частини, потім об'єднання
    partials = [llm.chat(prompts.SUMMARY_PART_SYSTEM, p) for p in parts]
    # фінальний запит теж має влізти в ліміт: обрізаємо кожен частковий конспект
    per_part = max(part_chars // len(partials), 500)
    return llm.chat(prompts.SUMMARY_FINAL_SYSTEM, "\n\n---\n\n".join(p[:per_part] for p in partials))


@router.post("/summary", response_model=SummaryOut)
def summary(data: SummaryIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    doc = get_user_document(db, user, data.document_id)
    if doc.summary and not data.regenerate:
        return SummaryOut(document_id=doc.id, summary=doc.summary)

    text = "\n\n".join(c.text for c in _ordered_chunks(doc))
    part_chars = PART_CHARS
    while True:
        try:
            result = _summarize(text, part_chars)
            break
        except RequestTooLarge as e:
            # запит не вліз у ліміт — пробуємо вдвічі меншими шматками
            part_chars //= 2
            if part_chars < MIN_PART_CHARS:
                raise HTTPException(413, str(e))
        except RateLimitExceeded as e:
            raise HTTPException(429, str(e))
        except Exception as e:
            raise HTTPException(502, f"Помилка LLM: {e}")

    doc.summary = result
    db.commit()
    return SummaryOut(document_id=doc.id, summary=result)


@router.post("/quiz", response_model=QuizOut)
def quiz(data: QuizIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    doc = get_user_document(db, user, data.document_id)

    if data.topic:
        # якщо вказана тема — беремо релевантні фрагменти через той самий пошук, що й у чаті
        hits = search(db, user.id, data.topic, k=max(settings.TOP_K, 8), document_ids=[doc.id])
        material = "\n\n".join(h.chunk.text for h in hits)[:PART_CHARS]
        topic_line = f"Зосередься на темі: {data.topic}\n\n"
    else:
        material = _spread_sample(_ordered_chunks(doc), PART_CHARS)
        topic_line = ""

    system = (prompts.QUIZ_SYSTEM if data.kind == "quiz" else prompts.FLASHCARDS_SYSTEM).format(count=data.count)
    while True:
        try:
            raw = get_llm().chat(
                system, prompts.STUDY_USER.format(topic_line=topic_line, material=material), json_mode=True, temperature=0.5
            )
            payload = loads_latex_json(raw)
            break
        except RequestTooLarge as e:
            if len(material) // 2 < MIN_PART_CHARS:
                raise HTTPException(413, str(e))
            material = material[: len(material) // 2]
        except RateLimitExceeded as e:
            raise HTTPException(429, str(e))
        except json.JSONDecodeError:
            raise HTTPException(502, "Модель повернула некоректний JSON, спробуйте ще раз")
        except Exception as e:
            raise HTTPException(502, f"Помилка LLM: {e}")

    try:
        if data.kind == "quiz":
            qs = [QuizQuestion(**q) for q in payload.get("questions", [])]
            # правильний варіант визначаємо самі за відповіддю з розв'язку, зіпсовані завдання відкидаємо
            qs = [fixed for q in qs if (fixed := fix_correct_index(q))][: data.count]
            if not qs:
                raise HTTPException(502, "Не вдалося скласти коректні задачі, спробуйте ще раз")
            session = QuizSession(id=secrets.token_hex(16), user_id=user.id, count=len(qs))
            db.add(session)
            db.commit()
            return QuizOut(kind="quiz", questions=qs, quiz_id=session.id)
        cards = [Flashcard(**c) for c in payload.get("flashcards", [])][: data.count]
        return QuizOut(kind="flashcards", flashcards=cards)
    except (ValidationError, TypeError):
        raise HTTPException(502, "Модель повернула дані в неочікуваному форматі, спробуйте ще раз")
