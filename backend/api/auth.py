"""GET /api/auth/status (oeffentlich, immer 200)."""

from __future__ import annotations

from fastapi import APIRouter, Request

router = APIRouter(prefix="/api/auth")


@router.get("/status")
async def auth_status(request: Request) -> dict:
    required = bool(request.app.state.container.settings.auth_users())
    user = getattr(request.state, "user", None)  # von AuthMiddleware gesetzt (gueltiger Token bzw. 'local')
    return {"required": required, "authenticated": user is not None, "user": user}
