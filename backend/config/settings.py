"""Konfiguration (pydantic-settings). Liest backend/.env; Schluessel sind SecretStr."""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Annotated

from pydantic import AliasChoices, Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent


def env_file_candidates() -> list[Path]:
    """Suchreihenfolge: $ENV_FILE, <Repo-Root>/.env, backend/.env (erste existierende gewinnt)."""
    cands: list[Path] = []
    explicit = os.environ.get("ENV_FILE", "").strip()
    if explicit:
        cands.append(Path(explicit).expanduser())
    cands += [REPO_ROOT / ".env", BACKEND_DIR / ".env"]
    return cands


def resolve_env_file() -> Path | None:
    for c in env_file_candidates():
        try:
            if c.is_file():
                return c
        except OSError:
            continue
    return None
DEFAULT_PRICING_PATH = Path(__file__).resolve().parent / "pricing.json"
DEFAULT_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
]


LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1", "[::1]"}
MIN_TOKEN_LEN = 24
_USER_RE = re.compile(r"^[A-Za-z0-9_.\-]{1,32}$")
STT_DEFAULT_MODEL = "gpt-transcribe"  # laut OpenAI-Guide empfohlen, siehe docs/STT_PROVIDER_RECHERCHE.md


def _a(name: str, plain: bool = False) -> AliasChoices:
    return AliasChoices(f"NUTRI_{name.upper()}", name.upper()) if plain else AliasChoices(f"NUTRI_{name.upper()}")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file_encoding="utf-8",
        extra="ignore",
        validate_by_name=True,
        validate_by_alias=True,
    )

    host: str = Field("127.0.0.1", validation_alias=_a("host"))
    port: int = Field(8787, validation_alias=_a("port"))
    allowed_origins: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: list(DEFAULT_ORIGINS), validation_alias=_a("allowed_origins", True)
    )

    allowed_hosts: Annotated[list[str], NoDecode] = Field(default_factory=list, validation_alias=_a("allowed_hosts"))
    cors_origins: Annotated[list[str], NoDecode] = Field(default_factory=list, validation_alias=_a("cors_origins"))
    auth_tokens: SecretStr = Field(SecretStr(""), validation_alias=_a("auth_tokens"))

    openai_api_key: SecretStr = Field(SecretStr(""), validation_alias=AliasChoices("OPENAI_API_KEY"))
    anthropic_api_key: SecretStr = Field(SecretStr(""), validation_alias=AliasChoices("ANTHROPIC_API_KEY"))
    openai_default_model: str = Field("", validation_alias=AliasChoices("OPENAI_DEFAULT_MODEL"))
    anthropic_default_model: str = Field("claude-opus-5-5", validation_alias=AliasChoices("ANTHROPIC_DEFAULT_MODEL"))

    request_timeout_s: float = Field(60.0, gt=0, validation_alias=_a("request_timeout_s"))
    rate_limit_per_min: int = Field(20, ge=0, validation_alias=_a("rate_limit_per_min"))
    max_body_bytes: int = Field(262144, gt=0, validation_alias=_a("max_body_bytes"))
    max_history_cap: int = Field(30, ge=2, validation_alias=_a("max_history_cap"))
    max_output_tokens_cap: int = Field(4096, ge=64, validation_alias=_a("max_output_tokens_cap"))
    data_dir: Path = Field(BACKEND_DIR / "data", validation_alias=_a("data_dir"))
    pricing_path: Path = Field(DEFAULT_PRICING_PATH, validation_alias=_a("pricing_path"))
    stt_model: str = Field(STT_DEFAULT_MODEL, validation_alias=_a("stt_model"))
    stt_max_bytes: int = Field(3 * 1024 * 1024, gt=0, validation_alias=_a("stt_max_bytes"))
    stt_max_seconds: float = Field(30.0, gt=0, validation_alias=_a("stt_max_seconds"))
    # Nur mit belegtem Preis (USD je Audiominute) werden STT-Kosten berechnet; sonst bleibt cost_usd null.
    # Standardpreis gilt fuer das Standardmodell gpt-transcribe: 0,0045 USD pro Minute (Quelle: developers.openai.com/api/docs/models/gpt-transcribe, abgerufen 2026-12-07).
    # Bei anderem NUTRI_STT_MODEL den Preis selbst setzen (NUTRI_STT_PRICE_PER_MINUTE_USD), sonst ist er fuer dieses Modell nicht belegt.
    stt_price_per_minute_usd: float | None = Field(0.0045, ge=0, validation_alias=_a("stt_price_per_minute_usd"))
    sync_max_state_bytes: int = Field(5 * 1024 * 1024, gt=0, validation_alias=_a("sync_max_state_bytes"))
    enable_mock_provider: bool = Field(False, validation_alias=_a("enable_mock_provider", True))

    def __init__(self, **kwargs):
        if "_env_file" not in kwargs:
            kwargs["_env_file"] = resolve_env_file()  # nie veraendert, nur gelesen
        super().__init__(**kwargs)

    @field_validator("allowed_origins", "cors_origins", "allowed_hosts", mode="before")
    @classmethod
    def _split_origins(cls, v):
        if isinstance(v, str):
            return [o.strip() for o in v.split(",") if o.strip()]
        return v

    @field_validator("allowed_origins", "cors_origins", mode="after")
    @classmethod
    def _no_wildcard_origin(cls, v):
        for o in v:
            if "*" in o:
                raise ValueError("CORS-Origins muessen exakt angegeben werden (kein '*').")
        return v

    @field_validator("stt_model")
    @classmethod
    def _stt_model(cls, v):
        v = v.strip()
        if not re.match(r"^[A-Za-z0-9][A-Za-z0-9._:/@\-]{0,99}$", v):
            raise ValueError("Ungueltige NUTRI_STT_MODEL-ID.")
        return v

    @model_validator(mode="after")
    def _check_auth(self):
        users = self.auth_users()  # wirft ValueError bei ungueltigem Format (ohne Token im Text)
        if not users and self.host.strip().lower() not in LOOPBACK_HOSTS:
            raise ValueError(
                "NUTRI_AUTH_TOKENS ist nicht gesetzt: Ohne Authentifizierung darf das Backend nur an "
                "127.0.0.1/localhost/::1 lauschen. Setze NUTRI_AUTH_TOKENS (name:token) oder NUTRI_HOST auf Loopback."
            )
        return self

    def auth_users(self) -> dict[str, str]:
        """Name -> Token aus NUTRI_AUTH_TOKENS (`name:token,name2:token2`). Leer = Auth aus."""
        raw = self.auth_tokens.get_secret_value().strip()
        users: dict[str, str] = {}
        if not raw:
            return users
        for i, part in enumerate(p.strip() for p in raw.split(",")):
            name, sep, token = part.partition(":")
            name, token = name.strip(), token.strip()
            if not sep or not _USER_RE.match(name):
                raise ValueError(f"NUTRI_AUTH_TOKENS: Eintrag {i + 1} hat nicht das Format name:token (Name: A-Z a-z 0-9 _ . -, max. 32).")
            if len(token) < MIN_TOKEN_LEN or any(c.isspace() for c in token):
                raise ValueError(f"NUTRI_AUTH_TOKENS: Token von '{name}' ist zu kurz (mind. {MIN_TOKEN_LEN} Zeichen, ohne Leerzeichen).")
            if name in users:
                raise ValueError(f"NUTRI_AUTH_TOKENS: Name '{name}' kommt doppelt vor.")
            if token in users.values():
                raise ValueError("NUTRI_AUTH_TOKENS: Ein Token wird mehrfach verwendet.")
            users[name] = token
        return users

    # --- Hilfen (geben nie Schluesselteile aus) ---
    def has_key(self, provider: str) -> bool:
        if provider == "openai":
            return bool(self.openai_api_key.get_secret_value().strip())
        if provider == "anthropic":
            return bool(self.anthropic_api_key.get_secret_value().strip())
        return False

    def default_model(self, provider: str) -> str | None:
        if provider == "openai":
            return self.openai_default_model.strip() or None
        if provider == "anthropic":
            return self.anthropic_default_model.strip() or None
        if provider == "mock":
            return "mock-1"
        return None

    def secret_values(self) -> list[str]:
        try:
            tokens = list(self.auth_users().values())
        except ValueError:
            tokens = []
        return [self.openai_api_key.get_secret_value(), self.anthropic_api_key.get_secret_value(), *tokens]
