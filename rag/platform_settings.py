"""Model settings chosen in the Control Plane (Master Admin), with the env file as
the fallback.

The database holds, per use ('ask' for questions, 'ingest' for the worker), a
provider + model + base URL, and per provider an API key encrypted here with
Fernet. The Fernet key is SURYA_SECRETS_KEY in the server env and nowhere else,
so the database (and anyone who reads it) only ever sees ciphertext.

Make a key once with:
    python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
"""

import os
import threading
import time

from cryptography.fernet import Fernet, InvalidToken

from llm import PROVIDERS, make_llm

USES = ("ask", "ingest")
PROVIDER_CHOICES = (*sorted(PROVIDERS), "custom")
CACHE_S = 60


def _fernet() -> Fernet:
    key = os.environ.get("SURYA_SECRETS_KEY", "")
    if not key:
        raise RuntimeError("SURYA_SECRETS_KEY is not set on the server")
    return Fernet(key.encode())


def encryption_ready() -> bool:
    try:
        _fernet()
        return True
    except (RuntimeError, ValueError):
        return False


def encrypt(plain: str) -> str:
    return _fernet().encrypt(plain.encode()).decode()


def decrypt(token: str) -> str:
    return _fernet().decrypt(token.encode()).decode()


def last4(plain: str) -> str:
    return plain[-4:]


def llm_from_config(cfg: dict | None):
    """The model a platform_llm_config() row describes, or None when nothing is set.
    A key that cannot be decrypted (rotated SURYA_SECRETS_KEY) raises InvalidToken."""
    if not cfg:
        return None
    provider = (cfg.get("provider") or "").strip().lower()
    cipher = cfg.get("api_key_ciphertext")
    return make_llm("openllm", cfg.get("base_url") or "", cfg.get("model") or "",
                    provider="" if provider == "custom" else provider,
                    api_key=decrypt(cipher) if cipher else "")


def read_config(client, use: str) -> dict | None:
    return client.rpc("platform_llm_config", {"p_use": use}).execute().data


class LlmSource:
    """The model for one use. Reads the database at most once a minute; when
    nothing is set it uses `fallback` (the env-file model). If a read fails it
    keeps the last good model, so a database blip does not stop answers."""

    def __init__(self, use: str, fallback, ttl: float = CACHE_S, clock=time.monotonic):
        self.use, self.fallback, self.ttl, self.clock = use, fallback, ttl, clock
        self._llm, self._at = None, None
        self._lock = threading.Lock()

    def get(self, client):
        with self._lock:
            now = self.clock()
            if self._at is not None and now - self._at < self.ttl:
                return self._llm
            try:
                self._llm = llm_from_config(read_config(client, self.use)) or self.fallback
            except (InvalidToken, RuntimeError, ValueError) as e:
                print(f"[rag] platform model for '{self.use}' unusable ({type(e).__name__}: {e}); using env model",
                      flush=True)
                self._llm = self.fallback
            except Exception as e:  # network / PostgREST error: keep what worked
                print(f"[rag] could not read platform model for '{self.use}': {type(e).__name__}", flush=True)
                self._llm = self._llm or self.fallback
            self._at = now
            return self._llm


def ping(llm, timeout: int = 20) -> None:
    """One tiny request; raises on any failure. Used by the Test button."""
    if not hasattr(llm, "_chat"):
        return  # FakeLLM: nothing to reach
    llm._chat("Reply with the single word OK.", timeout=timeout)
