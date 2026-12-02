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


# ---- Фото задачі ----
class ImageProblemOut(BaseModel):
    text: str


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
