"""Pruefung von Audio-Uploads (Magic-Bytes, Groesse, Dauer wenn bestimmbar). Audio wird nie gespeichert."""

from __future__ import annotations

import io
import wave
from dataclasses import dataclass

from ..errors import ApiError

# Content-Types ohne Parameter (z. B. "audio/webm;codecs=opus" -> "audio/webm")
ALLOWED_CONTENT_TYPES = {
    "audio/webm", "video/webm", "audio/ogg", "application/ogg", "audio/mp4", "video/mp4", "audio/x-m4a", "audio/m4a",
    "audio/aac", "audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave",
    "application/octet-stream",
}


@dataclass
class AudioInfo:
    fmt: str  # webm|ogg|mp4|mp3|wav
    content_type: str
    filename: str
    seconds: float | None


def sniff_format(data: bytes) -> str | None:
    if data[:4] == b"\x1a\x45\xdf\xa3":
        return "webm"
    if data[:4] == b"OggS":
        return "ogg"
    if len(data) >= 12 and data[4:8] == b"ftyp":
        return "mp4"
    if data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        return "wav"
    if data[:3] == b"ID3" or (len(data) >= 2 and data[0] == 0xFF and data[1] & 0xE0 == 0xE0):
        return "mp3"
    return None


_CT = {"webm": "audio/webm", "ogg": "audio/ogg", "mp4": "audio/mp4", "mp3": "audio/mpeg", "wav": "audio/wav"}


def _wav_seconds(data: bytes) -> float | None:
    try:
        with wave.open(io.BytesIO(data)) as w:
            rate = w.getframerate()
            return w.getnframes() / rate if rate else None
    except (wave.Error, EOFError):
        return None


def inspect_audio(data: bytes, declared_content_type: str | None, max_bytes: int, max_seconds: float) -> AudioInfo:
    if not data:
        raise ApiError(422, "audio_empty", "Die Audiodatei ist leer.")
    if len(data) > max_bytes:
        raise ApiError(413, "audio_too_large", f"Die Audiodatei ist zu gross (max. {max_bytes // (1024 * 1024)} MB).")
    ct = (declared_content_type or "").split(";")[0].strip().lower()
    if ct and ct not in ALLOWED_CONTENT_TYPES:
        raise ApiError(415, "audio_unsupported_type", "Audioformat nicht erlaubt (webm, ogg, mp4/m4a, mp3, wav).")
    fmt = sniff_format(data)
    if fmt is None:
        raise ApiError(415, "audio_unsupported_type", "Audioformat nicht erkannt (erlaubt: webm, ogg, mp4/m4a, mp3, wav).")
    seconds = _wav_seconds(data) if fmt == "wav" else None
    if seconds is not None and seconds > max_seconds:
        raise ApiError(413, "audio_too_long", f"Die Aufnahme ist zu lang (max. {int(max_seconds)} Sekunden).")
    return AudioInfo(fmt, _CT[fmt], f"audio.{fmt}", seconds)
