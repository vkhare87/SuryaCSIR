"""Model settings chosen in the Control Plane (Master Admin), with the env file as
the fallback.

The database holds, per use ('ask' for questions, 'ingest' for the worker), a
provider + model + base URL, and per provider an API key encrypted here with
Fernet. The Fernet key is SURYA_SECRETS_KEY in the server env and nowhere else,
so the database (and anyone who reads it) only ever sees ciphertext.

Make a key once with:
    python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
"""

import ipaddress
import os
import threading
import time
from urllib.parse import urlsplit

from cryptography.fernet import Fernet, InvalidToken

from llm import PROVIDERS, OpenLLMClient, resolve_endpoint

USES = ("ask", "ingest")
PROVIDER_CHOICES = (*sorted(PROVIDERS), "custom")
CACHE_S = 60
MAX_STALE_S = 600  # after this long without a good read, go back to the env model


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


def key_allowed(provider: str, url: str) -> bool:
    """A saved key may only go to its provider's own host, or to a host the
    operator listed in SURYA_LLM_ALLOWED_HOSTS. The database row cannot widen
    this, so changing a base URL in the UI cannot send a stored key elsewhere."""
    u = urlsplit(url)
    if u.username or u.password:
        return False
    preset = urlsplit(PROVIDERS.get(provider, {}).get("base_url", ""))
    if preset.hostname and (u.scheme, u.hostname) == (preset.scheme, preset.hostname):
        return True
    allowed = {h.strip().lower() for h in os.environ.get("SURYA_LLM_ALLOWED_HOSTS", "").split(",") if h.strip()}
    return (u.hostname or "").lower() in allowed


_INTERNAL_HOSTS = frozenset({"db", "auth", "rest", "storage", "web", "metadata.google.internal"})


def _validate_base_url(url: str) -> None:
    u = urlsplit(url)
    if u.scheme not in ("http", "https") or not u.hostname:
        raise ValueError("base URL must be http(s) with a valid host")
    if u.username or u.password:
        raise ValueError("base URL must not contain credentials")
    host = u.hostname.lower()
    allowed = {h.strip().lower() for h in os.environ.get("SURYA_LLM_ALLOWED_HOSTS", "").split(",") if h.strip()}
    if host in allowed:
        return
    if host in _INTERNAL_HOSTS:
        raise ValueError("base URL host is restricted")
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return
    if ip.is_link_local or ip.is_unspecified or ip.is_multicast:
        raise ValueError("base URL IP range is restricted")


def llm_from_config(cfg: dict | None):
    """The model a platform_llm_config() row describes, or None when nothing is set.
    A key that cannot be decrypted (rotated SURYA_SECRETS_KEY) raises InvalidToken."""
    if not cfg:
        return None
    provider = (cfg.get("provider") or "").strip().lower()
    url, model = resolve_endpoint("" if provider == "custom" else provider,
                                  (cfg.get("base_url") or "").strip(), (cfg.get("model") or "").strip())
    _validate_base_url(url)
    cipher = cfg.get("api_key_ciphertext")
    key = decrypt(cipher) if cipher else ""
    if key and not key_allowed(provider, url):
        print(f"[rag] not sending the {provider} key to {urlsplit(url).hostname}: "
              "not the provider's host and not in SURYA_LLM_ALLOWED_HOSTS", flush=True)
        key = ""
    return OpenLLMClient(url, model, key)


def read_config(client, use: str) -> dict | None:
    return client.rpc("platform_llm_config", {"p_use": use}).execute().data


class LlmSource:
    """The model for one use. Reads the database at most once a minute; when
    nothing is set it uses `fallback` (the env-file model). If a read fails it
    keeps the last good model for up to MAX_STALE_S, so a database blip does
    not stop answers but a removed key does not live on forever."""

    def __init__(self, use: str, fallback, ttl: float = CACHE_S, clock=time.monotonic):
        self.use, self.fallback, self.ttl, self.clock = use, fallback, ttl, clock
        self._llm, self._at, self._ok_at = None, None, None
        self._lock = threading.Lock()

    def get(self, client):
        with self._lock:
            now = self.clock()
            if self._at is not None and now - self._at < self.ttl:
                return self._llm
            try:
                self._llm = llm_from_config(read_config(client, self.use)) or self.fallback
                self._ok_at = now
            except (InvalidToken, RuntimeError, ValueError) as e:
                print(f"[rag] platform model for '{self.use}' unusable ({type(e).__name__}: {e}); using env model",
                      flush=True)
                self._llm = self.fallback
            except Exception as e:  # network / PostgREST error: keep what worked, for a while
                print(f"[rag] could not read platform model for '{self.use}': {type(e).__name__}", flush=True)
                fresh = self._ok_at is not None and now - self._ok_at < MAX_STALE_S
                self._llm = self._llm if fresh and self._llm else self.fallback
            self._at = now
            return self._llm


def ping(llm, timeout: int = 20) -> None:
    """One tiny request; raises on any failure. Used by the Test button."""
    if not hasattr(llm, "_chat"):
        return  # FakeLLM: nothing to reach
    llm._chat("Reply with the single word OK.", timeout=timeout)
