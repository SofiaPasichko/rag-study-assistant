from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field


# ---- Auth ----
class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=72)
    name: str = Field(default="", max_length=100)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class UserOut(BaseModel):
    id: int
    email: str
    name: str


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# ---- Documents ----
class DocumentOut(BaseModel):
    id: int
    filename: str
    num_chars: int
    num_chunks: int
    created_at: datetime


# ---- Chat ----
class ChatIn(BaseModel):
    question: str = Field(min_length=1, max_length=4000)
    document_ids: list[int] | None = None  # None = шукати в усіх документах


class Source(BaseModel):
    n: int
    document_id: int
    filename: str
    page: int | None
    snippet: str
    score: float


class ChatOut(BaseModel):
    answer: str
    sources: list[Source]


class ChatMessageOut(BaseModel):
    id: int
    role: str
    content: str
    sources: list[Source] | None
    created_at: datetime


# ---- Study tools ----
class SummaryIn(BaseModel):
    document_id: int
    regenerate: bool = False


class SummaryOut(BaseModel):
    document_id: int
    summary: str


class QuizIn(BaseModel):
    document_id: int
    kind: Literal["quiz", "flashcards"] = "quiz"
    count: int = Field(default=5, ge=1, le=20)
    topic: str | None = None  # необов'язково: зосередитись на темі


class QuizQuestion(BaseModel):
    question: str
    options: list[str]
    correct_index: int
    explanation: str = ""
    topic: str = ""  # коротка назва теми — для статистики прогресу
    answer: str = ""  # кінцева відповідь моделі — за нею сервер перевіряє correct_index


class Flashcard(BaseModel):
    front: str
    back: str


class QuizOut(BaseModel):
    kind: str
    questions: list[QuizQuestion] = []
    flashcards: list[Flashcard] = []
    quiz_id: str | None = None  # за результат саме цього тесту кристали дають один раз


# ---- Фото задачі ----
class ImageProblemOut(BaseModel):
    text: str


# ---- Прогрес ----
class AnswerIn(BaseModel):
    topic: str = Field(min_length=1, max_length=120)
    correct: bool


class QuizResultIn(BaseModel):
    document_id: int | None = None
    quiz_id: str | None = None
    answers: list[AnswerIn] = Field(min_length=1, max_length=50)


class TopicStat(BaseModel):
    topic: str
    total: int
    correct: int
    accuracy: int  # відсотки
    level: str  # "weak" | "learning" | "mastered"
    document_id: int | None
    last_at: datetime


class DayStat(BaseModel):
    day: str  # YYYY-MM-DD
    answers: int


class ProgressOut(BaseModel):
    total_answers: int
    correct_answers: int
    accuracy: int
    streak_days: int
    topics: list[TopicStat]
    weak_topics: list[TopicStat]
    last_days: list[DayStat]


# ---- Бібліотека тем ----
class LibraryTopicOut(BaseModel):
    id: int
    slug: str
    title: str
    grade: str
    section: str


class LibraryOut(BaseModel):
    ready: bool
    error: str | None = None
    topics: list[LibraryTopicOut]


# ---- Контрольні та самостійні роботи ----
class ExamIn(BaseModel):
    kind: Literal["control", "independent"] = "control"
    document_ids: list[int] = Field(min_length=1, max_length=3)
    count: int = Field(default=8, ge=3, le=15)
    minutes: int | None = Field(default=30, ge=5, le=120)


class ExamTask(BaseModel):
    """Завдання так, як його бачить учень до здачі: без відповіді й розв'язку."""

    n: int
    type: Literal["choice", "open"]
    topic: str
    question: str
    options: list[str] = []
    points: float
    has_hint: bool


class ExamSubmitIn(BaseModel):
    answers: dict[str, str | int | None]  # номер завдання → індекс варіанта або текст відповіді


class ExamReviewTask(ExamTask):
    user_answer: str | int | None
    correct: bool
    earned: float
    answer: str
    correct_index: int | None = None
    explanation: str
    hint_used: bool


class ExamOut(BaseModel):
    id: int
    kind: str
    title: str
    minutes: int | None
    started_at: datetime
    deadline: datetime | None
    finished: bool
    tasks: list[ExamTask] = []
    hints: dict[str, str] = {}  # уже відкриті підказки
    # після здачі:
    review: list[ExamReviewTask] = []
    score: float | None = None
    max_score: float = 0
    grade: int | None = None
    level: str | None = None
    finished_at: datetime | None = None
    crystals: dict | None = None  # нагорода, якщо роботу щойно здано


class ExamListItem(BaseModel):
    id: int
    kind: str
    title: str
    started_at: datetime
    finished: bool
    score: float | None
    max_score: float
    grade: int | None
