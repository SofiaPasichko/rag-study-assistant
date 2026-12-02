"""Налаштування застосунку з .env."""
import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()


class Settings:
    # ---- Модель для відповідей: groq | openai | mock ----
    LLM_PROVIDER: str = os.getenv("LLM_PROVIDER", "groq").lower()

    GROQ_API_KEY: str = os.getenv("GROQ_API_KEY", "")
    GROQ_MODEL: str = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")
    GROQ_BASE_URL: str = os.getenv("GROQ_BASE_URL", "https://api.groq.com/openai/v1")
    # gpt-oss — «думаюча» модель; low = швидше, high = ретельніше
    REASONING_EFFORT: str = os.getenv("REASONING_EFFORT", "low")

    # Модель, що читає фото задач (Groq часто оновлює список — актуальні: console.groq.com/docs/vision)
    VISION_MODEL: str = os.getenv("VISION_MODEL", "qwen/qwen3.8-27b")
    MAX_IMAGE_MB: int = int(os.getenv("MAX_IMAGE_MB", "10"))

    OPENAI_API_KEY: str = os.getenv("OPENAI_API_KEY", "")
    OPENAI_CHAT_MODEL: str = os.getenv("OPENAI_CHAT_MODEL", "gpt-4o-mini")

    # ---- Embeddings для пошуку: local | openai | mock ----
    # Groq не надає embeddings, тому за замовчуванням — локальна модель (без ключа)
    EMBED_PROVIDER: str = os.getenv("EMBED_PROVIDER", "local").lower()
    LOCAL_EMBED_MODEL: str = os.getenv(
        "LOCAL_EMBED_MODEL", "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
    )
    OPENAI_EMBED_MODEL: str = os.getenv("OPENAI_EMBED_MODEL", "text-embedding-3-small")

    JWT_SECRET: str = os.getenv("JWT_SECRET", "dev-secret-change-me")
    JWT_EXPIRE_MINUTES: int = int(os.getenv("JWT_EXPIRE_MINUTES", "1440"))

    DATABASE_URL: str = os.getenv("DATABASE_URL", "sqlite:///./data/app.db")
    UPLOAD_DIR: Path = Path(os.getenv("UPLOAD_DIR", "./data/uploads"))
    MAX_UPLOAD_MB: int = int(os.getenv("MAX_UPLOAD_MB", "20"))

    # Локальна модель embeddings має ліміт ~128 токенів на фрагмент,
    # тому фрагменти трохи коротші, ніж для OpenAI
    CHUNK_SIZE: int = int(os.getenv("CHUNK_SIZE", "500"))
    CHUNK_OVERLAP: int = int(os.getenv("CHUNK_OVERLAP", "100"))
    TOP_K: int = int(os.getenv("TOP_K", "6"))

    # Скільки тексту подавати моделі за один запит для конспекту/квізу (символів).
    # Безкоштовний Groq дає 8000 токенів/хв, тому шматки невеликі.
    STUDY_PART_CHARS: int = int(os.getenv("STUDY_PART_CHARS", "5000"))
    # Максимум частин для конспекту: довгий документ береться рівномірною вибіркою
    SUMMARY_MAX_PARTS: int = int(os.getenv("SUMMARY_MAX_PARTS", "4"))

    FRONTEND_ORIGIN: str = os.getenv("FRONTEND_ORIGIN", "http://localhost:5173")


settings = Settings()
