"""Ask SURYA query endpoint (T5). Thin FastAPI shell over query_service.py — all query
logic lives there so it stays testable where fastapi native wheels are blocked.

Security: every read uses the caller's JWT via a scoped client, so RLS is the only
doc-scoping gate. Structured questions run only whitelisted analytics functions."""

import dataclasses
from typing import Literal
import http.client
import json
import os
import time
import urllib.error

from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from auth import verify_token, scoped_client, close_scoped_client
from query_service import parse_bearer, handle_query, stream_query, log_query, find_similar
from llm import make_llm
from mapping_service import suggest_mapping
import platform_settings as ps

app = FastAPI(title="Ask SURYA")

# Same-origin in prod (nginx proxies /rag/ under the SPA's own origin) so this is a
# no-op there. Laptop/demo runs the Vite dev server and uvicorn on different ports,
# so CORS_ORIGINS enables that split without touching the prod deploy.
_cors_origins = [o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()]
if _cors_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=_cors_origins,
        allow_methods=["*"],
        allow_headers=["*"],
    )

_ANON_URL = os.environ["SUPABASE_URL"]
_ANON_KEY = os.environ["SUPABASE_ANON_KEY"]
_LLM = make_llm(
    os.environ.get("LLM_BACKEND", "fake"),
    os.environ.get("OPENLLM_BASE_URL", ""),
    os.environ.get("OPENLLM_MODEL", ""),
    provider=os.environ.get("LLM_PROVIDER", ""),
    api_key=os.environ.get("OPENLLM_API_KEY", ""),
)
# The model chosen in the Control Plane for questions; _LLM when none is chosen.
_ASK = ps.LlmSource("ask", _LLM)


MAX_QUESTION_CHARS = 2000
MAX_HISTORY_TURNS = 6


class HistoryTurn(BaseModel):
    question: str = Field(max_length=MAX_QUESTION_CHARS)
    answer: str = Field(max_length=8000)


class ContextEntity(BaseModel):
    type: Literal["project", "staff", "division", "instrument"]
    id: str = Field(min_length=1, max_length=100)


class QueryIn(BaseModel):
    question: str = Field(max_length=MAX_QUESTION_CHARS)
    history: list[HistoryTurn] | None = Field(default=None, max_length=MAX_HISTORY_TURNS)
    # EI3: the record the question was asked from; read with the caller's RLS.
    context_entity: ContextEntity | None = None


def _gate_open(client, fn: str) -> bool:
    """True only when the database says so. Deny on any error: this is the
    authorization path, so an RPC failure must not fall open."""
    try:
        return client.rpc(fn, {}).execute().data is True
    except Exception:
        return False


def _scoped(authorization, gate: str):
    """Scoped client for a caller the database lets through `gate` (SEC-02).
    401 for a missing or bad token, 403 when the gate is closed."""
    try:
        jwt = parse_bearer(authorization)
    except ValueError:
        raise HTTPException(status_code=401, detail="missing bearer token")
    try:
        verify_token(jwt, _ANON_URL, _ANON_KEY)
    except PermissionError:
        raise HTTPException(status_code=401, detail="invalid token")
    client = scoped_client(_ANON_URL, _ANON_KEY, jwt)
    if not _gate_open(client, gate):
        close_scoped_client(client)
        raise HTTPException(status_code=403, detail="forbidden")
    return client


def _authed_client(body_question: str, authorization):
    question = (body_question or "").strip()
    if not question:
        raise HTTPException(status_code=400, detail="empty question")
    return question, _scoped(authorization, "can_use_ask_surya")


@app.post("/query")
def query(body: QueryIn, authorization: str | None = Header(default=None)):
    question, client = _authed_client(body.question, authorization)
    try:
        started = time.perf_counter()
        history = [t.model_dump() for t in body.history] if body.history else None
        entity = body.context_entity.model_dump() if body.context_entity else None
        try:
            answer = handle_query(question, client, _ASK.get(client), history=history, entity=entity)
        except LookupError:
            raise HTTPException(status_code=404, detail="record not found")
        except urllib.error.HTTPError as e:
            raise HTTPException(status_code=502, detail=f"upstream model error ({e.code})")
        except (TimeoutError, urllib.error.URLError, http.client.IncompleteRead):
            raise HTTPException(status_code=504, detail="model timeout")
        latency_ms = int((time.perf_counter() - started) * 1000)
        payload = dataclasses.asdict(answer)
        payload["query_id"] = log_query(client, question, answer, latency_ms=latency_ms)
        return payload
    finally:
        close_scoped_client(client)


@app.post("/query/stream")
def query_stream(body: QueryIn, authorization: str | None = Header(default=None)):
    question, client = _authed_client(body.question, authorization)
    history = [t.model_dump() for t in body.history] if body.history else None
    entity = body.context_entity.model_dump() if body.context_entity else None

    def events():
        started = time.perf_counter()
        try:
            for kind, value in stream_query(question, client, _ASK.get(client), history=history, entity=entity):
                if kind == "token":
                    yield f"data: {json.dumps({'token': value})}\n\n"
                else:
                    latency_ms = int((time.perf_counter() - started) * 1000)
                    payload = dataclasses.asdict(value)
                    payload["query_id"] = log_query(client, question, value,
                                                    latency_ms=latency_ms)
                    yield f"data: {json.dumps({'done': payload})}\n\n"
        except LookupError:
            yield f"data: {json.dumps({'error': 'record not found'})}\n\n"
        except urllib.error.HTTPError as e:
            yield f"data: {json.dumps({'error': f'upstream model error ({e.code})'})}\n\n"
        except (TimeoutError, urllib.error.URLError, http.client.IncompleteRead):
            yield f"data: {json.dumps({'error': 'model timeout'})}\n\n"
        finally:
            close_scoped_client(client)

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"X-Accel-Buffering": "no", "Cache-Control": "no-cache"},
    )


class SimilarIn(BaseModel):
    text: str = Field(max_length=MAX_QUESTION_CHARS)


@app.post("/similar")
def similar(body: SimilarIn, authorization: str | None = Header(default=None)):
    text = (body.text or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="empty text")
    client = _scoped(authorization, "can_use_ask_surya")
    try:
        return {"matches": find_similar(text, client, _ASK.get(client))}
    finally:
        close_scoped_client(client)


class TargetField(BaseModel):
    column: str = Field(max_length=256)
    label: str = Field(max_length=256)


class MapColumnsIn(BaseModel):
    raw_headers: list[str]
    target_fields: list[TargetField]


@app.post("/map-columns")
def map_columns(body: MapColumnsIn, authorization: str | None = Header(default=None)):
    """Phase C: propose raw-header -> canonical-column mappings for an import
    file with unrecognized headers. Advisory only — the caller (ImportFlow)
    still requires a human confirm before anything writes to HR tables.
    Gated like the import page itself (/data is DATA_ADMINS = caller_is_admin),
    not by the Ask SURYA switch."""
    client = _scoped(authorization, "caller_is_admin")
    try:
        if not body.raw_headers or not body.target_fields:
            raise HTTPException(status_code=400, detail="raw_headers and target_fields required")
        if len(body.raw_headers) > 400 or len(body.target_fields) > 400:
            raise HTTPException(status_code=400, detail="too many headers/fields (max 400)")
        if any(len(h) > 256 for h in body.raw_headers):
            raise HTTPException(status_code=400, detail="header too long (max 256 chars)")

        target_fields = [f.model_dump() for f in body.target_fields]
        mapping = suggest_mapping(_ASK.get(client), body.raw_headers, target_fields)
        return {"mapping": mapping}
    finally:
        close_scoped_client(client)


# --- Control Plane: AI model admin (MasterAdmin only) ---
# Settings themselves are plain rows the SPA writes through RLS. Only two things
# need this server: encrypting a key (the Fernet key never leaves it) and calling
# the model to test it.

class KeyIn(BaseModel):
    provider: Literal[ps.PROVIDER_CHOICES]  # type: ignore[valid-type]
    api_key: str = Field(min_length=8, max_length=500)


class TestIn(BaseModel):
    use: Literal[ps.USES]  # type: ignore[valid-type]


@app.get("/health")
def health():
    """Liveness for the Control Plane Health tab. No secrets, no database call."""
    return {"ok": True, "env_model": getattr(_LLM, "model", "fake")}


@app.get("/admin/llm")
def admin_llm(authorization: str | None = Header(default=None)):
    client = _scoped(authorization, "caller_is_master_admin")
    close_scoped_client(client)
    return {
        "encryption_ready": ps.encryption_ready(),
        "providers": {**{k: v for k, v in ps.PROVIDERS.items()}, "custom": {"base_url": "", "model": ""}},
        "env_model": getattr(_LLM, "model", "fake"),
    }


@app.put("/admin/llm/key")
def admin_llm_key(body: KeyIn, authorization: str | None = Header(default=None)):
    client = _scoped(authorization, "caller_is_master_admin")
    try:
        if not ps.encryption_ready():
            raise HTTPException(status_code=503, detail="SURYA_SECRETS_KEY is not set on the server")
        key = body.api_key.strip()
        client.rpc("platform_set_secret", {"p_name": f"llm.{body.provider}",
                                           "p_ciphertext": ps.encrypt(key),
                                           "p_last4": ps.last4(key)}).execute()
        return {"provider": body.provider, "last4": ps.last4(key)}
    finally:
        close_scoped_client(client)


@app.post("/admin/llm/test")
def admin_llm_test(body: TestIn, authorization: str | None = Header(default=None)):
    """Calls the saved model for one use with a one-word prompt. Returns only ok,
    latency and the error type/status, never the provider's response body, so the
    button cannot be used to read pages from inside the network."""
    client = _scoped(authorization, "caller_is_master_admin")
    try:
        try:
            llm = ps.llm_from_config(ps.read_config(client, body.use)) or _LLM
        except Exception as e:
            return {"ok": False, "error": f"settings unusable ({type(e).__name__})"}
        started = time.perf_counter()
        try:
            ps.ping(llm)
        except urllib.error.HTTPError as e:
            return {"ok": False, "model": getattr(llm, "model", ""), "error": f"HTTP {e.code}"}
        except Exception as e:
            return {"ok": False, "model": getattr(llm, "model", ""), "error": type(e).__name__}
        return {"ok": True, "model": getattr(llm, "model", ""),
                "latency_ms": int((time.perf_counter() - started) * 1000)}
    finally:
        close_scoped_client(client)
