"""POST /api/ai/transcribe (multipart). Audio nur im Speicher, nie gespeichert/geloggt."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, File, Form, Request, UploadFile

from ..errors import ApiError
from .deps import current_user

router = APIRouter(prefix="/api/ai")

Language = Annotated[str, Form(pattern=r"^[A-Za-z]{2,3}(-[A-Za-z]{2,4})?$")]


@router.post("/transcribe")
async def transcribe(
    request: Request,
    audio: Annotated[UploadFile, File()],
    language: Language = "de",
    provider: Annotated[Literal["openai", "anthropic", "mock"] | None, Form()] = None,
) -> dict:
    c = request.app.state.container
    limit = c.settings.stt_max_bytes
    data = await audio.read(limit + 1)  # hart begrenzt; mehr als limit wird nie gelesen
    await audio.close()
    if len(data) > limit:
        raise ApiError(413, "audio_too_large", f"Die Audiodatei ist zu gross (max. {limit // (1024 * 1024)} MB).")
    user = current_user(request)
    key = f"user:{user}" if c.settings.auth_users() else (request.client.host if request.client else "unknown")
    return await c.service.transcribe(data, audio.content_type, language.split("-")[0].lower(), key, provider)
