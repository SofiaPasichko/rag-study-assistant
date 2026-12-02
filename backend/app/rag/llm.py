"""Моделі: генерація відповідей (chat) і embeddings для пошуку — налаштовуються окремо.

Chat (LLM_PROVIDER):
- groq   — Groq API (OpenAI-сумісний), за замовчуванням openai/gpt-oss-120b
- openai — OpenAI API
- mock   — офлайн-«відповіді» з фрагментів тексту, для розробки й тестів

Embeddings (EMBED_PROVIDER):
- local  — локальна багатомовна модель через fastembed (без ключа; ~220 МБ, качається один раз)
- openai — OpenAI text-embedding-3-small
- mock   — хешування слів, для тестів
"""
import hashlib
import json
import re
import time
from collections.abc import Iterator
from functools import lru_cache

import numpy as np

from ..config import settings


def _normalize(m: np.ndarray) -> np.ndarray:
    m = np.asarray(m, dtype=np.float32)
    norms = np.linalg.norm(m, axis=1, keepdims=True)
    norms[norms == 0] = 1.0
    return (m / norms).astype(np.float32)


def extract_json(text: str) -> str:
    """Дістає JSON-об'єкт з відповіді моделі, навіть якщо він обгорнутий у ```json ... ``` чи текст."""
    text = text.strip()
    fenced = re.search(r"```(?:json)?\s*(\{.*\})\s*```", text, re.S)
    if fenced:
        return fenced.group(1)
    start, end = text.find("{"), text.rfind("}")
    return text[start : end + 1] if start != -1 and end > start else text


def loads_latex_json(raw: str):
    """json.loads, стійкий до LaTeX у рядках.

    Моделі часто пишуть у JSON "\\frac{1}{2}" з одним слешем. Тоді \\f, \\t, \\b, \\n, \\r
    тихо стають службовими символами (\\frac → «form feed» + "rac"), а \\s, \\p, \\( взагалі ламають розбір.
    Тому подвоюємо одиночний слеш перед командою LaTeX (2+ латинські літери) або дужкою.
    Справжні переноси рядка (\\n перед не-латинською літерою чи пробілом) лишаються як є.
    """
    fixed = re.sub(r'(?<!\\)((?:\\\\)*)\\(?=[A-Za-z]{2,}|[()\[\]{}|,;:!])', r"\1\\\\", raw)
    return json.loads(fixed, strict=False)  # strict=False: дозволяє справжні переноси рядків усередині рядків


# ======================= Embeddings =======================
class Embedder:
    def embed(self, texts: list[str]) -> np.ndarray:  # (n, dim), нормалізовані
        raise NotImplementedError


class LocalEmbedder(Embedder):
    def __init__(self):
        from fastembed import TextEmbedding

        self.model = TextEmbedding(settings.LOCAL_EMBED_MODEL)

    def embed(self, texts: list[str]) -> np.ndarray:
        return _normalize(np.array(list(self.model.embed(texts, batch_size=32))))


class OpenAIEmbedder(Embedder):
    def __init__(self):
        from openai import OpenAI

        if not settings.OPENAI_API_KEY:
            raise RuntimeError("EMBED_PROVIDER=openai, але OPENAI_API_KEY не задано")
        self.client = OpenAI(api_key=settings.OPENAI_API_KEY)

    def embed(self, texts: list[str]) -> np.ndarray:
        vectors: list[list[float]] = []
        for i in range(0, len(texts), 100):
            resp = self.client.embeddings.create(model=settings.OPENAI_EMBED_MODEL, input=texts[i : i + 100])
            vectors.extend(d.embedding for d in resp.data)
        return _normalize(np.array(vectors))


class MockEmbedder(Embedder):
    DIM = 512

    def embed(self, texts: list[str]) -> np.ndarray:
        m = np.zeros((len(texts), self.DIM), dtype=np.float32)
        for i, t in enumerate(texts):
            for word in re.findall(r"\w{3,}", t.lower()):
                h = int(hashlib.md5(word[:6].encode()).hexdigest(), 16)
                m[i, h % self.DIM] += 1.0
        return _normalize(m)


# ======================= Chat =======================
class ChatModel:
    def chat(self, system: str, user: str, json_mode: bool = False, temperature: float = 0.2) -> str:
        raise NotImplementedError

    def stream(self, system: str, user: str, temperature: float = 0.2) -> Iterator[str]:
        """Відповідь шматочками, щойно модель їх генерує (для «друкування» в чаті)."""
        yield self.chat(system, user, temperature=temperature)

    def read_image(self, prompt: str, image_b64: str, mime: str = "image/jpeg") -> str:
        """Текст із зображення (умова задачі з фото)."""
        raise NotImplementedError("Ця модель не вміє читати зображення")


class OpenAICompatibleChat(ChatModel):
    """Працює і з OpenAI, і з Groq (у Groq OpenAI-сумісне API)."""

    def __init__(
        self,
        api_key: str,
        model: str,
        base_url: str | None = None,
        reasoning_effort: str | None = None,
        vision_model: str | None = None,
    ):
        from openai import OpenAI

        # повтори при перевищенні ліміту робимо самі (див. _create), щоб чекати рівно скільки просить сервер
        self.client = OpenAI(api_key=api_key, base_url=base_url, max_retries=0, timeout=120)
        self.model = model
        self.reasoning_effort = reasoning_effort
        self.vision_model = vision_model or model

    def _create(self, **kwargs):
        """Запит до моделі з очікуванням при 429 (ліміт токенів/запитів на хвилину, напр. безкоштовний Groq)."""
        waited = 0.0
        for attempt in range(MAX_RATE_LIMIT_RETRIES + 1):
            try:
                return self.client.chat.completions.create(**kwargs)
            except Exception as e:
                status = getattr(e, "status_code", None)
                if status == 413:
                    raise RequestTooLarge(
                        "Запит завеликий для ліміту безкоштовного тарифу Groq. Зменште STUDY_PART_CHARS у .env."
                    ) from e
                if status not in (429, 503) or attempt == MAX_RATE_LIMIT_RETRIES or waited > MAX_RATE_LIMIT_WAIT:
                    if status == 429:
                        raise RateLimitExceeded(
                            "Перевищено ліміт безкоштовного тарифу Groq (токенів за хвилину). "
                            "Зачекайте хвилину й спробуйте ще раз або зменште REASONING_EFFORT / розмір документа."
                        ) from e
                    raise
                delay = _retry_delay(str(e), attempt)
                waited += delay
                time.sleep(delay)

    def chat(self, system: str, user: str, json_mode: bool = False, temperature: float = 0.2) -> str:
        kwargs: dict = {"model": self.model, "temperature": temperature}
        if json_mode:
            kwargs["response_format"] = {"type": "json_object"}
        if self.reasoning_effort:
            kwargs["reasoning_effort"] = self.reasoning_effort
        kwargs["messages"] = [{"role": "system", "content": system}, {"role": "user", "content": user}]
        try:
            resp = self._create(**kwargs)
        except (RateLimitExceeded, RequestTooLarge):
            raise
        except Exception as e:
            # якщо модель не прийняла JSON-режим — пробуємо без нього, JSON дістанемо з тексту
            if json_mode and "response_format" in str(e):
                kwargs.pop("response_format")
                resp = self._create(**kwargs)
            else:
                raise
        content = resp.choices[0].message.content or ""
        return extract_json(content) if json_mode else content.strip()

    def stream(self, system: str, user: str, temperature: float = 0.2) -> Iterator[str]:
        kwargs: dict = {"model": self.model, "temperature": temperature, "stream": True}
        if self.reasoning_effort:
            kwargs["reasoning_effort"] = self.reasoning_effort
        kwargs["messages"] = [{"role": "system", "content": system}, {"role": "user", "content": user}]
        for chunk in self._create(**kwargs):  # ліміти й повтори — як і для звичайного запиту
            if not chunk.choices:
                continue
            # у gpt-oss «роздуми» йдуть окремим полем reasoning — студенту показуємо лише відповідь
            text = getattr(chunk.choices[0].delta, "content", None)
            if text:
                yield text

    def read_image(self, prompt: str, image_b64: str, mime: str = "image/jpeg") -> str:
        resp = self._create(
            model=self.vision_model,
            temperature=0.1,
            messages=[
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": prompt},
                        {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{image_b64}"}},
                    ],
                }
            ],
        )
        content = resp.choices[0].message.content or ""
        # деякі моделі (Qwen) можуть повернути «роздуми» в <think>…</think> — прибираємо
        return re.sub(r"<think>.*?</think>", "", content, flags=re.S).strip()


MAX_RATE_LIMIT_RETRIES = 8
MAX_RATE_LIMIT_WAIT = 90  # секунд сумарного очікування на один запит


class RateLimitExceeded(RuntimeError):
    pass


class RequestTooLarge(RuntimeError):
    """Один запит більший за хвилинний ліміт токенів — треба подати менше тексту."""


def _retry_delay(message: str, attempt: int) -> float:
    """Groq пише, скільки чекати: «try again in 172.5ms», «in 7.3s», «in 1m2.5s»."""
    m = re.search(r"try again in\s+(?:(\d+)m)?\s*([\d.]+)\s*(ms|s)", message)
    if m:
        minutes = int(m.group(1) or 0)
        value = float(m.group(2))
        seconds = minutes * 60 + (value / 1000 if m.group(3) == "ms" else value)
        return min(max(seconds + 0.5, 1.0), 60.0)
    return min(2.0 * (2**attempt), 30.0)  # 2, 4, 8, 16, 30…


class MockChat(ChatModel):
    def chat(self, system: str, user: str, json_mode: bool = False, temperature: float = 0.2) -> str:
        sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n+", user) if len(s.strip()) > 40]
        sentences = [s for s in sentences if not s.startswith(("[", "Питання", "Запит", "Документ"))] or sentences
        if json_mode and '"tasks"' in system:  # контрольна / самостійна
            tasks = []
            for i in range(1, 13):
                if i % 3 == 0:
                    tasks.append({"type": "open", "topic": "Обчислення", "question": f"MOCK: обчисліть ${i} + {i}$. Запишіть відповідь числом.",
                                  "hint": "Додайте числа.", "explanation": f"1) ${i} + {i} = {2 * i}$", "answer": str(2 * i)})
                else:
                    tasks.append({"type": "choice", "topic": "Множення", "question": f"MOCK: скільки буде ${i} \\cdot 2$?",
                                  "hint": "Помножте на 2.", "explanation": f"1) ${i} \\cdot 2 = {2 * i}$", "answer": str(2 * i),
                                  "options": [str(2 * i + 1), str(2 * i), str(2 * i + 3), str(2 * i - 3)]})
            return json.dumps({"tasks": tasks}, ensure_ascii=False)
        if json_mode:
            items = sentences[:5] or ["У матеріалі недостатньо тексту."]
            return json.dumps(
                {
                    "questions": [
                        {
                            "question": f"Яке твердження є в матеріалі? ({i + 1})",
                            "options": [s[:120], "Протилежне твердження", "Не згадується", "Жодне з наведених"],
                            "correct_index": 0,
                            "answer": s[:120],
                            "explanation": "MOCK-режим: перше твердження взято з тексту.",
                        }
                        for i, s in enumerate(items)
                    ],
                    "flashcards": [{"front": f"Ключова думка {i + 1}", "back": s[:200]} for i, s in enumerate(items)],
                },
                ensure_ascii=False,
            )
        body = " ".join(sentences[:3]) if sentences else "контексту немає"
        answer = f"[MOCK-відповідь — задайте LLM_PROVIDER=groq для справжніх відповідей]\n\nЗа матеріалами [1]: {body}"
        question = user.rsplit("Питання учня:", 1)[-1].lower()
        if "графік" in question:  # щоб у тестовому режимі було видно графіки й креслення
            answer += "\n\n```graph\ny = x^2 - 4x + 3\ny = x - 1\nx: -1..5\n```"
        if "трикутник" in question:
            answer += '\n\n```geometry\nA = (0, 0)\nB = (4, 0)\nC = (0, 3)\npolygon A B C\nangle B A C right\nangle A B C "37°"\nlabel A B "4"\nlabel A C "3"\nlabel B C "5"\n```'
        return answer

    def read_image(self, prompt: str, image_b64: str, mime: str = "image/jpeg") -> str:
        return "Розв'яжіть рівняння $x^2 - 5x + 6 = 0$."

    def stream(self, system: str, user: str, temperature: float = 0.2) -> Iterator[str]:
        for word in re.split(r"(?<=\s)", self.chat(system, user, temperature=temperature)):
            time.sleep(MOCK_STREAM_DELAY)
            yield word


MOCK_STREAM_DELAY = 0.02  # тести ставлять 0


# ======================= Фабрика =======================
@lru_cache
def _make_chat() -> ChatModel:
    p = settings.LLM_PROVIDER
    if p == "groq":
        if not settings.GROQ_API_KEY:
            raise RuntimeError("GROQ_API_KEY не задано в .env (ключ: https://console.groq.com/keys)")
        return OpenAICompatibleChat(
            settings.GROQ_API_KEY, settings.GROQ_MODEL, settings.GROQ_BASE_URL,
            reasoning_effort=settings.REASONING_EFFORT if "gpt-oss" in settings.GROQ_MODEL else None,
            vision_model=settings.VISION_MODEL,
        )
    if p == "openai":
        if not settings.OPENAI_API_KEY:
            raise RuntimeError("OPENAI_API_KEY не задано в .env")
        return OpenAICompatibleChat(settings.OPENAI_API_KEY, settings.OPENAI_CHAT_MODEL)
    if p == "mock":
        return MockChat()
    raise RuntimeError(f"Невідомий LLM_PROVIDER: {p}")


@lru_cache
def _make_embedder() -> Embedder:
    p = settings.EMBED_PROVIDER
    if p == "local":
        return LocalEmbedder()
    if p == "openai":
        return OpenAIEmbedder()
    if p == "mock":
        return MockEmbedder()
    raise RuntimeError(f"Невідомий EMBED_PROVIDER: {p}")


class LLM:
    """Один об'єкт з двома вміннями, щоб роутерам було байдуже, які провайдери під капотом.
    Моделі створюються при першому використанні (локальна вантажиться кілька секунд)."""

    def chat(self, system: str, user: str, json_mode: bool = False, temperature: float = 0.2) -> str:
        return _make_chat().chat(system, user, json_mode=json_mode, temperature=temperature)

    def stream(self, system: str, user: str, temperature: float = 0.2) -> Iterator[str]:
        return _make_chat().stream(system, user, temperature=temperature)

    def read_image(self, prompt: str, image_b64: str, mime: str = "image/jpeg") -> str:
        return _make_chat().read_image(prompt, image_b64, mime)

    def embed(self, texts: list[str]) -> np.ndarray:
        return _make_embedder().embed(texts)


_llm = LLM()


def get_llm() -> LLM:
    return _llm
