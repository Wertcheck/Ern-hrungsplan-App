"""Geraeteabgleich pro Nutzer: GET/PUT/DELETE /api/sync/state."""

from __future__ import annotations

import asyncio
from typing import Any

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from .deps import current_user

router = APIRouter(prefix="/api/sync")


class SyncPut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    base_revision: int = Field(ge=0)
    client_id: str = Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9._:\-]+$")
    state: dict[str, Any]


def _store(request: Request):
    return request.app.state.container.sync


@router.get("/state")
async def get_state(request: Request) -> dict:
    return await asyncio.to_thread(_store(request).get, current_user(request))


@router.put("/state")
async def put_state(body: SyncPut, request: Request) -> dict:
    return await asyncio.to_thread(_store(request).put, current_user(request), body.base_revision, body.client_id, body.state)


@router.delete("/state", status_code=204)
async def delete_state(request: Request) -> Response:
    await asyncio.to_thread(_store(request).delete, current_user(request))
    return Response(status_code=204)
