from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .db import Base, engine
from . import library
from .routers import auth, chat, crystals, daily, documents, exams, progress, study
from .routers import library as library_router

Base.metadata.create_all(engine)
settings.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="RAG Study Assistant API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.FRONTEND_ORIGIN],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(documents.router)
app.include_router(chat.router)
app.include_router(study.router)
app.include_router(progress.router)
app.include_router(library_router.router)
app.include_router(exams.router)
app.include_router(crystals.router)
app.include_router(daily.router)


@app.on_event("startup")
def index_library():
    library.seed_in_background()


@app.get("/api/health")
def health():
    return {"status": "ok", "llm_provider": settings.LLM_PROVIDER, "embed_provider": settings.EMBED_PROVIDER}
