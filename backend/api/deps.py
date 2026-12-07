from __future__ import annotations

from fastapi import Request


def current_user(request: Request) -> str:
    """Nutzername aus der Authentifizierung; ohne konfigurierte Tokens (Loopback-Entwicklung): 'local'."""
    return getattr(request.state, "user", None) or "local"
