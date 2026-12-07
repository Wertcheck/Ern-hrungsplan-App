"""Serverseitiger Geraeteabgleich pro Nutzer: <data_dir>/sync/<sha256(nutzer)>.json + Rotations-Backups (.bak1-.bak3)."""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import threading
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from ..errors import ApiError

BACKUPS = 3
EMPTY_TS = "1970-01-01T00:00:00+00:00"
_SECRET_EXACT = {"token", "secret", "password", "passwd", "authorization", "bearer"}
_SECRET_PARTS = ("apikey", "secret", "password", "passwd", "privatekey")
MAX_DEPTH = 64


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _norm(key: str) -> str:
    return re.sub(r"[^a-z0-9]", "", key.lower())


def find_secret_key(obj: Any) -> str | None:
    """Sucht (iterativ, tiefenbegrenzt) Schluesselnamen, die nach Geheimnissen aussehen. Werte werden nie gelesen/ausgegeben."""
    stack: list[tuple[Any, int]] = [(obj, 0)]
    while stack:
        cur, depth = stack.pop()
        if depth > MAX_DEPTH:
            return "<zu tief verschachtelt>"
        if isinstance(cur, dict):
            for k, v in cur.items():
                n = _norm(str(k))
                if n in _SECRET_EXACT or n.endswith("token") or any(p in n for p in _SECRET_PARTS):
                    return str(k)[:60]
                if isinstance(v, (dict, list)):
                    stack.append((v, depth + 1))
        elif isinstance(cur, list):
            stack.extend((v, depth + 1) for v in cur if isinstance(v, (dict, list)))
    return None


def validate_state(state: Any, max_bytes: int) -> int:
    """Gibt die Groesse in Bytes zurueck oder wirft ApiError."""
    if not isinstance(state, dict):
        raise ApiError(422, "invalid_state", "Der Zustand muss ein JSON-Objekt sein.")
    v = state.get("version")
    if isinstance(v, bool) or v != 2:
        raise ApiError(422, "invalid_state", "Nicht unterstuetzte Zustandsversion (erwartet: version 2).")
    bad = find_secret_key(state)
    if bad is not None:
        raise ApiError(422, "invalid_state", f"Der Zustand enthaelt einen unzulaessigen Schluesselnamen ('{bad}'). Geheimnisse werden nicht synchronisiert.")
    try:
        size = len(json.dumps(state, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    except (ValueError, RecursionError):
        raise ApiError(422, "invalid_state", "Der Zustand ist kein gueltiges JSON.") from None
    if size > max_bytes:
        raise ApiError(413, "payload_too_large", f"Der Zustand ist zu gross (max. {max_bytes // (1024 * 1024)} MB).")
    return size


class SyncStore:
    def __init__(self, data_dir: Path, max_state_bytes: int, now: Callable[[], datetime] = _utcnow):
        self.dir = Path(data_dir) / "sync"
        self.max_state_bytes = max_state_bytes
        self._now = now
        self._lock = threading.Lock()

    def _path(self, user: str) -> Path:
        # Dateiname ausschliesslich aus SHA-256 des (serverseitig konfigurierten) Nutzernamens
        return self.dir / f"{hashlib.sha256(user.encode('utf-8')).hexdigest()}.json"

    def _tomb(self, user: str) -> Path:
        p = self._path(user)
        return p.with_name(p.name[:-5] + ".rev")

    def _tomb_revision(self, user: str) -> int:
        """Revisionszaehler nach einem Loeschen (enthaelt keine Nutzerdaten): verhindert, dass nach Loeschen + Neuanlage dieselbe Revisionsnummer
        wieder auftaucht und ein anderes Geraet einen veralteten Stand fuer aktuell haelt."""
        try:
            v = json.loads(self._tomb(user).read_text(encoding="utf-8")).get("revision")
            return v if isinstance(v, int) and not isinstance(v, bool) and v >= 0 else 0
        except (OSError, ValueError, AttributeError):
            return 0

    def _read(self, user: str) -> dict | None:
        p = self._path(user)
        try:
            raw = p.read_text(encoding="utf-8")
        except FileNotFoundError:
            return None
        except OSError:
            raise ApiError(500, "sync_unavailable", "Synchronisationsspeicher nicht lesbar.") from None
        try:
            env = json.loads(raw)
            if not isinstance(env, dict) or not isinstance(env.get("revision"), int):
                raise ValueError
            return env
        except ValueError:
            raise ApiError(500, "sync_corrupt", "Der gespeicherte Zustand ist beschaedigt (Backups liegen auf dem Server).") from None

    def get(self, user: str) -> dict:
        with self._lock:
            env = self._read(user)
        if env is None:
            return {"revision": self._tomb_revision(user), "updated_at": EMPTY_TS, "data_version": None, "state": None}
        return {"revision": env["revision"], "updated_at": env.get("updated_at", EMPTY_TS),
                "data_version": env.get("data_version"), "state": env.get("state")}

    def put(self, user: str, base_revision: int, client_id: str, state: dict) -> dict:
        validate_state(state, self.max_state_bytes)
        with self._lock:
            cur = self._read(user)
            rev = cur["revision"] if cur else self._tomb_revision(user)
            if base_revision != rev:
                raise ApiError(409, "conflict",
                               "Der Serverstand wurde zwischenzeitlich geaendert. Bitte zuerst abgleichen.",
                               extra={"server_revision": rev,
                                      "server_updated_at": cur.get("updated_at", EMPTY_TS) if cur else EMPTY_TS})
            dv = state.get("dataVersion")
            env = {"revision": rev + 1, "updated_at": self._now().isoformat(timespec="seconds"), "client_id": client_id,
                   "data_version": dv if isinstance(dv, int) and not isinstance(dv, bool) else None, "state": state}
            p = self._path(user)
            p.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            if cur is not None:
                self._rotate(p)
            tmp = p.with_name(p.name + ".tmp")
            fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(env, f, ensure_ascii=False, separators=(",", ":"))
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, p)
            try:
                self._tomb(user).unlink()
            except FileNotFoundError:
                pass
            return {"revision": env["revision"], "updated_at": env["updated_at"]}

    @staticmethod
    def _bak(p: Path, i: int) -> Path:
        return p.with_name(f"{p.name[:-5]}.bak{i}")

    def _rotate(self, p: Path) -> None:
        for i in range(BACKUPS, 1, -1):
            src = self._bak(p, i - 1)
            if src.exists():
                os.replace(src, self._bak(p, i))
        shutil.copy2(p, self._bak(p, 1))

    def delete(self, user: str) -> None:
        """Loescht Daten und Vorversionen. Zurueck bleibt nur der Revisionszaehler (Tombstone, 0600)."""
        with self._lock:
            p = self._path(user)
            cur = None
            try:
                cur = self._read(user)
            except ApiError:
                pass  # beschaedigt: trotzdem loeschen
            rev = max(cur["revision"] if cur else 0, self._tomb_revision(user))
            for f in [p, p.with_name(p.name + ".tmp"), *(self._bak(p, i) for i in range(1, BACKUPS + 1))]:
                try:
                    f.unlink()
                except FileNotFoundError:
                    pass
            if rev > 0:
                t = self._tomb(user)
                t.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
                fd = os.open(t, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    json.dump({"revision": rev}, f)
