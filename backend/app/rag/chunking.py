"""Розбиття тексту на фрагменти (chunks) з перекриттям.

Намагаємось різати по межах абзаців/речень, щоб фрагменти були осмисленими.
"""
import re
from dataclasses import dataclass


@dataclass
class TextChunk:
    text: str
    page: int | None


def _clean(text: str) -> str:
    text = text.replace("\x00", "")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _split_units(text: str, max_len: int) -> list[str]:
    """Абзаци; задовгі абзаци — на речення; задовгі речення — жорстко по символах."""
    units: list[str] = []
    for para in re.split(r"\n\s*\n", text):
        para = para.strip()
        if not para:
            continue
        if len(para) <= max_len:
            units.append(para)
            continue
        for sent in re.split(r"(?<=[.!?…])\s+", para):
            while len(sent) > max_len:
                units.append(sent[:max_len])
                sent = sent[max_len:]
            if sent.strip():
                units.append(sent.strip())
    return units


def chunk_pages(pages: list[tuple[int | None, str]], size: int = 1000, overlap: int = 200) -> list[TextChunk]:
    chunks: list[TextChunk] = []
    for page_no, raw in pages:
        units = _split_units(_clean(raw), size)
        current = ""
        for unit in units:
            if current and len(current) + len(unit) + 1 > size:
                chunks.append(TextChunk(current, page_no))
                # перекриття: хвіст попереднього фрагмента, обрізаний по слову
                tail = current[-overlap:] if overlap else ""
                if " " in tail:
                    tail = tail[tail.index(" ") + 1 :]
                current = (tail + " " + unit).strip()
            else:
                current = f"{current}\n{unit}" if current else unit
        if current.strip():
            chunks.append(TextChunk(current, page_no))
    return chunks
