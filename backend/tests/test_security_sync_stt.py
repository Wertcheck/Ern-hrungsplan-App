"""Auth, CORS, Transkription, Sync."""

from __future__ import annotations

import hashlib
import io
import json
import logging
import struct
import wave
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from backend.ai.providers.base_provider import ProviderUnavailable, TranscriptionResult
from backend.ai.providers.mock_provider import MOCK_TRANSCRIPT
from backend.config.settings import Settings
from backend.main import create_app
from backend.security import redact

from .conftest import ScriptedProvider, make_settings

TOK_A = "alice-token-0123456789abcdefXYZ"
TOK_B = "bob-token-0123456789abcdefXYZW"
TOKENS = f"alice:{TOK_A},bob:{TOK_B}"
HA = {"Authorization": f"Bearer {TOK_A}"}
HB = {"Authorization": f"Bearer {TOK_B}"}
WEBM = b"\x1a\x45\xdf\xa3" + b"\x00" * 100


def client(tmp_path, **kw):
    kw.setdefault("auth_tokens", TOKENS)
    provider = kw.pop("provider", None)
    s = make_settings(tmp_path, **kw)
    app = create_app(s, (lambda n, st: provider) if provider else None)
    return TestClient(app), app.state.container


def wav_bytes(seconds: float, rate=8000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
        w.writeframes(b"\x00\x00" * int(rate * seconds))
    return buf.getvalue()


# ------------------------------------------------------------------ Settings / Auth
def test_token_validation(tmp_path):
    with pytest.raises(ValidationError) as e:
        make_settings(tmp_path, auth_tokens="alice:short")
    assert "zu kurz" in str(e.value) and "short" not in str(e.value).replace("zu kurz", "")
    for bad in ["notoken", "a b:" + "x" * 30, f"a:{TOK_A},a:{TOK_B}", f"a:{TOK_A},b:{TOK_A}", ":" + TOK_A]:
        with pytest.raises(ValidationError):
            make_settings(tmp_path, auth_tokens=bad)


def test_non_loopback_without_tokens_refused(tmp_path):
    with pytest.raises(ValidationError) as e:
        make_settings(tmp_path, host="0.0.0.0")
    assert "NUTRI_AUTH_TOKENS" in str(e.value)
    for h in ("127.0.0.1", "localhost", "::1"):
        assert make_settings(tmp_path, host=h).host == h
    assert make_settings(tmp_path, host="0.0.0.0", auth_tokens=TOKENS).host == "0.0.0.0"


def test_token_from_env(tmp_path, monkeypatch):
    monkeypatch.setenv("NUTRI_AUTH_TOKENS", f"x:{TOK_A}")
    monkeypatch.setenv("NUTRI_CORS_ORIGINS", "https://localhost, https://app.example")
    s = Settings(_env_file=None, data_dir=tmp_path)
    assert s.auth_users() == {"x": TOK_A} and s.cors_origins == ["https://localhost", "https://app.example"]


def test_auth_required_and_public_paths(tmp_path):
    c, _ = client(tmp_path)
    assert c.get("/api/health").status_code == 200
    r = c.get("/api/ai/status")
    assert r.status_code == 401
    assert r.json() == {"error": {"code": "unauthorized", "message": "Nicht angemeldet. Bitte Zugangs-Token pruefen."}}
    assert c.get("/api/ai/status", headers=HA).status_code == 200
    for h in ({"Authorization": "Bearer wrong-token-0123456789abcdefXYZ"}, {"Authorization": TOK_A},
              {"Authorization": "Basic " + TOK_A}, {"Authorization": "Bearer "}):
        assert c.get("/api/ai/status", headers=h).status_code == 401
    assert c.post("/api/ai/chat", json={}).status_code == 401
    assert c.get("/api/sync/state").status_code == 401
    assert c.get("/api/nope").status_code == 401  # keine Pfad-Enumeration ohne Token


def test_auth_status(tmp_path):
    c, _ = client(tmp_path)
    assert c.get("/api/auth/status").json() == {"required": True, "authenticated": False, "user": None}
    assert c.get("/api/auth/status", headers={"Authorization": "Bearer nope"}).json()["authenticated"] is False
    assert c.get("/api/auth/status", headers=HB).json() == {"required": True, "authenticated": True, "user": "bob"}
    c2, _ = client(tmp_path, auth_tokens="")
    assert c2.get("/api/auth/status").json() == {"required": False, "authenticated": True, "user": "local"}
    assert c2.get("/api/ai/status").status_code == 200


def test_user_in_request_state_and_log_redaction(tmp_path, caplog):
    c, ct = client(tmp_path)
    assert ct.settings.secret_values()[-2:] == [TOK_A, TOK_B]
    assert "[REDACTED]" in redact(f"x {TOK_A} y") and TOK_A not in redact(f"x {TOK_A} y")
    assert TOK_A not in redact(f"Authorization: Bearer {TOK_A}")
    from backend.api.deps import current_user
    req = SimpleNamespace(state=SimpleNamespace(user="alice"))
    assert current_user(req) == "alice" and current_user(SimpleNamespace(state=SimpleNamespace())) == "local"


def test_rate_limit_per_user(tmp_path):
    c, _ = client(tmp_path, rate_limit_per_min=1, enable_mock_provider=True)
    c.put("/api/ai/settings", json={"enabled": True, "provider": "mock"}, headers=HA)
    body = {"messages": [{"role": "user", "content": "hi"}]}
    assert c.post("/api/ai/chat", json=body, headers=HA).status_code == 200
    assert c.post("/api/ai/chat", json=body, headers=HA).status_code == 429
    assert c.post("/api/ai/chat", json=body, headers=HB).status_code == 200  # gleiche IP, anderer Nutzer


# ------------------------------------------------------------------ CORS
def test_cors_exact_origin_and_preflight_without_token(tmp_path):
    c, _ = client(tmp_path, cors_origins="https://localhost")
    pre = c.options("/api/sync/state", headers={"Origin": "https://localhost", "Access-Control-Request-Method": "PUT",
                                                "Access-Control-Request-Headers": "authorization,content-type"})
    assert pre.status_code == 200
    assert pre.headers["access-control-allow-origin"] == "https://localhost"
    assert "authorization" in pre.headers["access-control-allow-headers"].lower()
    assert "access-control-allow-credentials" not in pre.headers
    assert "*" not in pre.headers["access-control-allow-origin"]
    bad = c.options("/api/sync/state", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "PUT"})
    assert "access-control-allow-origin" not in bad.headers
    r = c.get("/api/auth/status", headers={"Origin": "https://localhost"})
    assert r.headers["access-control-allow-origin"] == "https://localhost"
    r = c.get("/api/ai/status", headers={"Origin": "https://localhost"})  # 401 traegt trotzdem CORS-Header
    assert r.status_code == 401 and r.headers["access-control-allow-origin"] == "https://localhost"
    r = c.get("/api/auth/status", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in r.headers


def test_cors_wildcard_rejected(tmp_path):
    with pytest.raises(ValidationError):
        make_settings(tmp_path, cors_origins="*")


def test_trusted_host_extension(tmp_path):
    c, _ = client(tmp_path, allowed_hosts="api.example.org")
    assert c.get("/api/health", headers={"host": "api.example.org"}).status_code == 200
    assert c.get("/api/health", headers={"host": "evil.example"}).status_code == 400


def test_private_tailnet_profile(tmp_path):
    """Konfiguration des privaten Betriebs (Windows-PC + Tailscale Serve): Loopback-Bindung, ts.net-Host, Token Pflicht, App-Origin."""
    tok = "privatetesttokenprivatetesttoken12"
    c, _ = client(tmp_path, host="127.0.0.1", auth_tokens=f"handy:{tok}", allowed_hosts="mein-pc.tail1234.ts.net,localhost,127.0.0.1", cors_origins="https://localhost")
    ts = {"host": "mein-pc.tail1234.ts.net"}
    assert c.get("/api/health", headers=ts).status_code == 200
    assert c.get("/api/health", headers={"host": "evil.example"}).status_code == 400
    assert c.get("/api/ai/status", headers=ts).status_code == 401                       # Tailnet allein reicht nicht: Token nötig
    assert c.get("/api/ai/status", headers={**ts, "Authorization": f"Bearer {tok}x"}).status_code == 401
    assert c.get("/api/ai/status", headers={**ts, "Authorization": f"Bearer {tok}"}).status_code == 200
    # Tailscale-Identitätsheader werden NICHT als Anmeldung akzeptiert (nur das Token zählt)
    assert c.get("/api/ai/status", headers={**ts, "Tailscale-User-Login": "ich@example.org"}).status_code == 401


# ------------------------------------------------------------------ Transkription
def stt_client(tmp_path, **kw):
    kw.setdefault("auth_tokens", "")
    kw.setdefault("enable_mock_provider", True)
    c, ct = client(tmp_path, **kw)
    c.put("/api/ai/settings", json={"enabled": True, "provider": "mock"})
    return c, ct


def post_audio(c, data=WEBM, ctype="audio/webm", name="a.webm", headers=None, **form):
    return c.post("/api/ai/transcribe", files={"audio": (name, data, ctype)}, data=form, headers=headers)


def test_transcribe_mock_ok_and_ledger(tmp_path):
    c, ct = stt_client(tmp_path)
    r = post_audio(c, language="de")
    assert r.status_code == 200, r.text
    assert r.json() == {"text": MOCK_TRANSCRIPT, "provider": "mock", "model": "mock-1"}
    rows = ct.ledger.recent(5)
    # Dauer unbekannt (webm) -> konservativ aus der Groesse geschaetzt, Standardpreis 0,0045 USD/min -> Kosten sind bekannt und > 0
    assert len(rows) == 1 and rows[0]["cost_usd"] is not None and rows[0]["cost_usd"] > 0
    raw = ct.ledger.path.read_text()
    assert MOCK_TRANSCRIPT not in raw and '"kind": "stt"' in raw
    assert not list((tmp_path / "data").rglob("*.webm"))  # Audio nie gespeichert


def test_transcribe_defaults_and_content_type_params(tmp_path):
    c, _ = stt_client(tmp_path)
    assert post_audio(c, ctype="audio/webm;codecs=opus").status_code == 200
    assert Settings(_env_file=None, data_dir=tmp_path).stt_model == "gpt-transcribe"


@pytest.mark.parametrize("data,fmt", [
    (b"OggS" + b"\0" * 50, "ogg"), (b"\0\0\0\x20ftypM4A " + b"\0" * 50, "mp4"),
    (b"ID3" + b"\0" * 50, "mp3"), (b"\xff\xfb\x90\x00" + b"\0" * 50, "mp3"), (wav_bytes(0.1), "wav"), (WEBM, "webm")])
def test_transcribe_formats(tmp_path, data, fmt):
    prov = ScriptedProvider([])
    seen = {}

    async def fake(req):
        seen["req"] = req
        return TranscriptionResult("ok")
    prov.transcribe = fake
    c, _ = client(tmp_path, auth_tokens="", provider=prov, openai_api_key="sk-test-xxxxxxxx")
    c.put("/api/ai/settings", json={"enabled": True, "provider": "openai"})
    r = post_audio(c, data=data, ctype="application/octet-stream")
    assert r.status_code == 200, r.text
    assert seen["req"].filename == f"audio.{fmt}" and seen["req"].model == "gpt-transcribe" and seen["req"].language == "de"


def test_transcribe_rejections(tmp_path):
    c, _ = stt_client(tmp_path)
    assert post_audio(c, data=b"not audio at all", ctype="audio/webm").status_code == 415
    assert post_audio(c, data=WEBM, ctype="text/plain").status_code == 415
    assert post_audio(c, data=b"").status_code == 422
    assert post_audio(c, data=wav_bytes(31)).status_code == 413  # >30 s (WAV-Dauer bestimmbar)
    assert post_audio(c, data=wav_bytes(5)).status_code == 200
    big = WEBM + b"\0" * (1024 * 1024)
    r = post_audio(c, data=big)
    assert r.status_code == 413 and r.json()["error"]["code"] in ("audio_too_large", "payload_too_large")
    assert c.post("/api/ai/transcribe").status_code == 422
    assert c.post("/api/ai/transcribe", files={"audio": (None, "text")}).status_code == 422
    assert post_audio(c, language="de;rm").status_code == 422


def test_transcribe_size_limit_just_below_ok_and_other_routes_keep_small_limit(tmp_path):
    c, _ = stt_client(tmp_path)
    assert post_audio(c, data=WEBM + b"\0" * (1024 * 1024 - 200)).status_code == 200
    r = c.post("/api/ai/chat", content=b"x" * 300000, headers={"content-type": "application/json"})
    assert r.status_code == 413
    r = c.post("/api/ai/test", content=b"x" * 300000, headers={"content-type": "application/json"})
    assert r.status_code == 413


def test_transcribe_requires_auth_and_enabled(tmp_path):
    c, _ = client(tmp_path, enable_mock_provider=True)
    assert post_audio(c).status_code == 401
    assert post_audio(c, headers=HA).status_code == 403  # KI deaktiviert
    c.put("/api/ai/settings", json={"enabled": True, "provider": "mock"}, headers=HA)
    assert post_audio(c, headers=HA).status_code == 200


def test_transcribe_anthropic_not_supported(tmp_path):
    c, _ = client(tmp_path, auth_tokens="", anthropic_api_key="sk-ant-test-xxxx")
    c.put("/api/ai/settings", json={"enabled": True, "provider": "anthropic"})
    r = post_audio(c)
    assert r.status_code == 501 and r.json()["error"]["code"] == "stt_not_supported"
    assert "Anthropic" in r.json()["error"]["message"]


def test_transcribe_provider_override_and_unconfigured(tmp_path):
    c, _ = stt_client(tmp_path)
    r = post_audio(c, provider="openai")
    assert r.status_code == 503 and r.json()["error"]["code"] == "provider_not_configured"
    assert post_audio(c, provider="bogus").status_code == 422


def test_transcribe_rate_and_cost_limit(tmp_path):
    c, ct = stt_client(tmp_path, rate_limit_per_min=1)
    assert post_audio(c).status_code == 200
    r = post_audio(c)
    assert r.status_code == 429 and "Retry-After" in r.headers
    c2, ct2 = stt_client(tmp_path / "x", stt_price_per_minute_usd=0.0045)
    c2.put("/api/ai/settings", json={"monthly_limit_usd": 0.001})
    ct2.ledger.record_stt("mock", "mock-1", 60, 0.0045)  # 0.0045 USD > Limit
    r = post_audio(c2)
    assert r.status_code == 402 and r.json()["error"]["code"] == "cost_limit_reached"


def test_transcribe_cost_only_with_price_and_duration(tmp_path):
    c, ct = stt_client(tmp_path, stt_price_per_minute_usd=0.006)
    assert post_audio(c, data=wav_bytes(6)).status_code == 200  # 6 s WAV -> bekannt
    assert post_audio(c).status_code == 200  # webm: Dauer unbekannt
    rows = ct.ledger.recent(5)
    assert rows[1]["cost_usd"] == pytest.approx(0.0006)          # WAV: echte Dauer (6 s)
    assert rows[0]["cost_usd"] is not None and rows[0]["cost_usd"] > 0  # webm: konservative Schaetzung aus der Groesse (Review-Befund)


def test_transcribe_provider_error_translated(tmp_path):
    prov = ScriptedProvider([])

    async def boom(req):
        raise ProviderUnavailable()
    prov.transcribe = boom
    c, _ = client(tmp_path, auth_tokens="", provider=prov, openai_api_key="sk-test-xxxxxxxx")
    c.put("/api/ai/settings", json={"enabled": True, "provider": "openai"})
    r = post_audio(c)
    assert r.status_code == 503 and r.json()["error"]["code"] == "provider_unavailable"
    assert "nicht erreichbar" in r.json()["error"]["message"]

    async def crash(req):
        raise RuntimeError("secret detail sk-abcdefghij")
    prov.transcribe = crash
    r = post_audio(c)
    assert r.status_code == 500 and "sk-" not in r.text


def test_transcribe_no_logging_of_content(tmp_path, caplog):
    c, _ = stt_client(tmp_path)
    with caplog.at_level(logging.DEBUG):
        post_audio(c)
    assert MOCK_TRANSCRIPT not in caplog.text


def test_openai_provider_transcribe_uses_sdk(tmp_path):
    import asyncio
    from backend.ai.providers.base_provider import TranscriptionRequest
    from backend.ai.providers.openai_provider import OpenAIProvider
    calls = {}

    class T:
        async def create(self, **kw):
            calls.update(kw)
            return SimpleNamespace(text=" Hallo Welt ", usage=SimpleNamespace(type="duration", seconds=4.0))
    client_ = SimpleNamespace(audio=SimpleNamespace(transcriptions=T()))
    p = OpenAIProvider(client=client_)
    res = asyncio.run(p.transcribe(TranscriptionRequest("gpt-transcribe", b"abc", "audio.webm", "audio/webm", "de", 10)))
    assert res.text == "Hallo Welt" and res.audio_seconds == 4.0
    assert calls["model"] == "gpt-transcribe" and calls["file"] == ("audio.webm", b"abc", "audio/webm") and "language" not in calls  # fuer gpt-transcribe nicht dokumentiert -> nicht gesendet
    calls.clear()
    asyncio.run(p.transcribe(TranscriptionRequest("whisper-1", b"abc", "audio.webm", "audio/webm", "de", 10)))
    assert calls["language"] == "de"  # aeltere Modelle kennen den Parameter


# ------------------------------------------------------------------ Sync
def state(**extra):
    return {"version": 2, "dataVersion": 7, "plan": {"days": []}, **extra}


def put(c, rev, st=None, headers=None, cid="dev-1"):
    return c.put("/api/sync/state", json={"base_revision": rev, "client_id": cid, "state": st if st is not None else state()},
                 headers=headers)


def test_sync_empty_and_roundtrip(tmp_path):
    c, _ = client(tmp_path)
    r = c.get("/api/sync/state", headers=HA)
    assert r.status_code == 200
    j = r.json()
    assert j["revision"] == 0 and j["state"] is None and j["data_version"] is None and isinstance(j["updated_at"], str)
    r = put(c, 0, headers=HA)
    assert r.status_code == 200 and r.json()["revision"] == 1 and isinstance(r.json()["updated_at"], str)
    g = c.get("/api/sync/state", headers=HA).json()
    assert g["revision"] == 1 and g["state"] == state() and g["data_version"] == 7
    assert put(c, 1, state(extra=1), headers=HA).json()["revision"] == 2


def test_sync_conflict(tmp_path):
    c, _ = client(tmp_path)
    put(c, 0, headers=HA)
    r = put(c, 0, state(x=1), headers=HA)
    assert r.status_code == 409
    e = r.json()["error"]
    assert e["code"] == "conflict" and e["server_revision"] == 1 and isinstance(e["server_updated_at"], str)
    assert c.get("/api/sync/state", headers=HA).json()["state"] == state()  # unveraendert
    assert put(c, 5, headers=HA).status_code == 409


def test_sync_delete(tmp_path):
    c, ct = client(tmp_path)
    for i in range(3):
        put(c, i, state(n=i), headers=HA)
    d = ct.sync.dir
    assert len(list(d.iterdir())) == 3  # main + bak1 + bak2
    r = c.delete("/api/sync/state", headers=HA)
    assert r.status_code == 204 and r.content == b""
    # Daten und Vorversionen sind weg; nur der Revisionszaehler (Tombstone, keine Nutzerdaten) bleibt
    assert [f.suffix for f in d.iterdir()] == [".rev"]
    g = c.get("/api/sync/state", headers=HA).json()
    assert g["revision"] == 3 and g["state"] is None
    assert c.delete("/api/sync/state", headers=HA).status_code == 204  # idempotent
    assert c.get("/api/sync/state", headers=HA).json()["revision"] == 3


def test_sync_backup_rotation(tmp_path):
    c, ct = client(tmp_path)
    for i in range(6):
        assert put(c, i, state(n=i), headers=HA).status_code == 200
    h = hashlib.sha256(b"alice").hexdigest()
    files = sorted(p.name for p in ct.sync.dir.iterdir())
    assert files == [f"{h}.bak1", f"{h}.bak2", f"{h}.bak3", f"{h}.json"]
    rd = lambda n: json.loads((ct.sync.dir / n).read_text())
    assert rd(f"{h}.json")["revision"] == 6
    assert [rd(f"{h}.bak{i}")["revision"] for i in (1, 2, 3)] == [5, 4, 3]
    assert not list(ct.sync.dir.glob("*.tmp"))


def test_sync_validation(tmp_path):
    c, _ = client(tmp_path)
    bad_states = [[1], "x", {"version": 1}, {"plan": {}}, {"version": "2"}, {"version": True},
                  state(api_key="x"), state(plan={"apiKey": "x"}), state(a=[{"b": {"Password": "x"}}]),
                  state(settings={"accessToken": "t"}), state(client_secret="s"), state(token="t")]
    for st in bad_states:
        r = c.put("/api/sync/state", json={"base_revision": 0, "client_id": "d", "state": st}, headers=HA)
        assert r.status_code == 422, st
    assert c.get("/api/sync/state", headers=HA).json()["revision"] == 0
    for body in [{"base_revision": -1, "client_id": "d", "state": state()}, {"base_revision": 0, "state": state()},
                 {"base_revision": 0, "client_id": "../x", "state": state()}, {"base_revision": 0, "client_id": "d", "state": state(), "x": 1},
                 {"base_revision": "a", "client_id": "d", "state": state()}]:
        assert c.put("/api/sync/state", json=body, headers=HA).status_code == 422
    assert c.put("/api/sync/state", content=b"{bad", headers={**HA, "content-type": "application/json"}).status_code == 422
    # harmlose Schluessel mit aehnlichem Namen bleiben erlaubt ("secretary" waere ein bewusster Fehlalarm: enthaelt "secret")
    assert put(c, 0, state(tokens_per_day=1, tokenCount=2), headers=HA).status_code == 200


def test_sync_size_limit(tmp_path):
    c, _ = client(tmp_path, sync_max_state_bytes=2000)
    assert put(c, 0, state(blob="x" * 1500), headers=HA).status_code == 200
    r = put(c, 1, state(blob="x" * 2500), headers=HA)
    assert r.status_code == 413
    r = put(c, 1, state(blob="x" * 100000), headers=HA)  # ueber Body-Limit des Pfads
    assert r.status_code == 413
    c2, _ = client(tmp_path / "d")
    big = state(blob="x" * (5 * 1024 * 1024 + 10))
    assert put(c2, 0, big, headers=HA).status_code == 413
    assert put(c2, 0, state(blob="x" * (4 * 1024 * 1024)), headers=HA).status_code == 200


def test_sync_isolation_two_users(tmp_path):
    c, ct = client(tmp_path)
    put(c, 0, state(owner="alice"), headers=HA)
    assert c.get("/api/sync/state", headers=HB).json()["state"] is None
    assert put(c, 0, state(owner="bob"), headers=HB).status_code == 200  # eigene Revision 0
    assert c.get("/api/sync/state", headers=HA).json()["state"]["owner"] == "alice"
    assert c.get("/api/sync/state", headers=HB).json()["state"]["owner"] == "bob"
    c.delete("/api/sync/state", headers=HB)
    assert c.get("/api/sync/state", headers=HA).json()["state"]["owner"] == "alice"
    assert c.get("/api/sync/state").status_code == 401


def test_sync_local_user_without_tokens(tmp_path):
    c, ct = client(tmp_path, auth_tokens="")
    assert put(c, 0).status_code == 200
    assert (ct.sync.dir / f"{hashlib.sha256(b'local').hexdigest()}.json").exists()


def test_sync_path_safety(tmp_path):
    _, ct = client(tmp_path)
    for user in ["../../etc/passwd", "a/b", "..", "x\0y", "ü"]:
        p = ct.sync._path(user)
        assert p.parent == ct.sync.dir and p.name.endswith(".json") and len(p.stem) == 64 and all(ch in "0123456789abcdef" for ch in p.stem)
    # Nutzernamen mit Pfadzeichen sind in der Konfiguration gar nicht erlaubt
    with pytest.raises(ValidationError):
        make_settings(tmp_path, auth_tokens=f"../evil:{TOK_A}")


def test_sync_corrupt_file_reports_error(tmp_path):
    c, ct = client(tmp_path)
    put(c, 0, headers=HA)
    (ct.sync.dir / f"{hashlib.sha256(b'alice').hexdigest()}.json").write_text("{kaputt")
    r = c.get("/api/sync/state", headers=HA)
    assert r.status_code == 500 and r.json()["error"]["code"] == "sync_corrupt"


def test_revision_survives_delete_no_stale_overwrite(tmp_path):
    """Review-Befund: nach Loeschen + Neuanlage darf dieselbe Revisionsnummer nicht wieder auftauchen."""
    c, ct = client(tmp_path)
    assert put(c, 0, state(n=1), headers=HA).json()["revision"] == 1      # Geraet A laedt hoch
    c.delete("/api/sync/state", headers=HA)                                # A loescht die Serverdaten
    r = put(c, 3 - 3 + 1, state(n=2), headers=HA)                          # Basis = Zaehler nach Loeschen (1)
    assert r.status_code == 200 and r.json()["revision"] == 2              # Zaehler laeuft weiter (nicht wieder 1)
    # ein Geraet, das noch Revision 1 kennt, erkennt jetzt Revision 2 statt faelschlich „gleich“
    assert c.get("/api/sync/state", headers=HA).json()["revision"] == 2
    assert put(c, 0, state(n=3), headers=HA).status_code == 409           # alte Basis → Konflikt
    assert not list(ct.sync.dir.glob("*.rev"))                              # Tombstone nach Neuanlage entfernt


def test_stt_cost_estimated_from_bytes_when_duration_unknown(tmp_path):
    """Review-Befund: webm/mp4 haben keine ermittelbare Dauer -> Kosten aus der Groesse schaetzen (>= 16 kbit/s), damit das Monatslimit greift."""
    c, ct = stt_client(tmp_path, stt_price_per_minute_usd=0.006)
    assert post_audio(c, data=WEBM + b"\0" * (60_000 - len(WEBM))).status_code == 200   # 60 kB / 2000 B/s = 30 s
    assert ct.ledger.recent(1)[0]["cost_usd"] == pytest.approx(0.006 * 30 / 60, rel=0.01)
