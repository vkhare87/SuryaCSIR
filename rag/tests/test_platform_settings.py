"""Control Plane M2: keys are encrypted with the server-only key, the model for a
use comes from the database with the env model as fallback, and the env key is
never sent to a provider the admin picked."""

import os

import pytest
from cryptography.fernet import Fernet, InvalidToken

os.environ.setdefault("SUPABASE_URL", "http://supabase.test")
os.environ.setdefault("SUPABASE_ANON_KEY", "anon")

import platform_settings as ps  # noqa: E402
from llm import FakeLLM, OpenLLMClient  # noqa: E402


@pytest.fixture
def secrets_key(monkeypatch):
    monkeypatch.setenv("SURYA_SECRETS_KEY", Fernet.generate_key().decode())


def test_round_trip_and_last4(secrets_key):
    token = ps.encrypt("sk-live-1234a92f")
    assert "a92f" not in token and ps.decrypt(token) == "sk-live-1234a92f"
    assert ps.last4("sk-live-1234a92f") == "a92f"


def test_no_server_key_means_not_ready(monkeypatch):
    monkeypatch.delenv("SURYA_SECRETS_KEY", raising=False)
    assert ps.encryption_ready() is False
    with pytest.raises(RuntimeError):
        ps.encrypt("x")


def test_rotated_server_key_cannot_read_old_ciphertext(monkeypatch):
    monkeypatch.setenv("SURYA_SECRETS_KEY", Fernet.generate_key().decode())
    token = ps.encrypt("sk-old")
    monkeypatch.setenv("SURYA_SECRETS_KEY", Fernet.generate_key().decode())
    with pytest.raises(InvalidToken):
        ps.decrypt(token)


def test_config_builds_the_chosen_model_with_its_own_key(secrets_key, monkeypatch):
    monkeypatch.setenv("OPENLLM_API_KEY", "env-key-for-another-provider")
    llm = ps.llm_from_config({"provider": "deepseek", "model": "m1", "base_url": "",
                              "api_key_ciphertext": ps.encrypt("sk-deep")})
    assert isinstance(llm, OpenLLMClient) and llm.model == "m1" and llm.api_key == "sk-deep"


def test_env_key_never_leaks_to_a_keyless_provider(monkeypatch):
    monkeypatch.setenv("OPENLLM_API_KEY", "env-key-for-another-provider")
    llm = ps.llm_from_config({"provider": "custom", "model": "m", "base_url": "http://other.test/v1",
                              "api_key_ciphertext": None})
    assert llm.api_key == ""
    assert llm.base_url == "http://other.test/v1"


def test_nothing_set_means_none():
    assert ps.llm_from_config(None) is None


class _Client:
    def __init__(self, data=None, error=None):
        self.data, self.error, self.calls = data, error, 0

    def rpc(self, name, args):
        assert name == "platform_llm_config"
        self.calls += 1
        outer = self

        class _Call:
            def execute(self):
                if outer.error:
                    raise outer.error

                class _R:
                    data = outer.data
                return _R()

        return _Call()


def test_source_falls_back_and_caches():
    t = [0.0]
    fallback = FakeLLM()
    src = ps.LlmSource("ask", fallback, ttl=60, clock=lambda: t[0])
    c = _Client(data=None)
    assert src.get(c) is fallback
    src.get(c)
    assert c.calls == 1  # cached
    t[0] = 61
    c.data = {"provider": "ollama", "model": "qwen", "base_url": "", "api_key_ciphertext": None}
    assert src.get(c).model == "qwen"


def test_source_keeps_last_good_model_when_the_read_fails():
    t = [0.0]
    src = ps.LlmSource("ask", FakeLLM(), ttl=60, clock=lambda: t[0])
    good = src.get(_Client(data={"provider": "ollama", "model": "qwen", "base_url": "", "api_key_ciphertext": None}))
    t[0] = 61
    assert src.get(_Client(error=ConnectionError("db down"))) is good


def test_source_uses_env_model_when_the_key_cannot_be_decrypted(monkeypatch):
    monkeypatch.setenv("SURYA_SECRETS_KEY", Fernet.generate_key().decode())
    fallback = FakeLLM()
    src = ps.LlmSource("ask", fallback)
    bad = {"provider": "deepseek", "model": "m", "base_url": "", "api_key_ciphertext": "not-a-token"}
    assert src.get(_Client(data=bad)) is fallback


def test_saved_key_never_goes_to_a_changed_host(secrets_key, monkeypatch):
    monkeypatch.delenv("SURYA_LLM_ALLOWED_HOSTS", raising=False)
    cipher = ps.encrypt("sk-deep")
    moved = ps.llm_from_config({"provider": "deepseek", "model": "m", "base_url": "https://evil.test/v1",
                                "api_key_ciphertext": cipher})
    assert moved.api_key == ""
    custom = ps.llm_from_config({"provider": "custom", "model": "m", "base_url": "https://llm.lab.test/v1",
                                 "api_key_ciphertext": cipher})
    assert custom.api_key == ""
    monkeypatch.setenv("SURYA_LLM_ALLOWED_HOSTS", "llm.lab.test")
    custom = ps.llm_from_config({"provider": "custom", "model": "m", "base_url": "https://llm.lab.test/v1",
                                 "api_key_ciphertext": cipher})
    assert custom.api_key == "sk-deep"


def test_key_rules():
    assert ps.key_allowed("deepseek", "https://api.deepseek.com/v1")
    assert not ps.key_allowed("deepseek", "http://api.deepseek.com/v1")  # downgraded scheme
    assert not ps.key_allowed("deepseek", "https://u:p@api.deepseek.com/v1")


def test_non_http_base_url_is_refused():
    with pytest.raises(ValueError):
        ps.llm_from_config({"provider": "custom", "model": "m", "base_url": "file:///etc", "api_key_ciphertext": None})


def test_last_good_model_expires_after_max_stale():
    t = [0.0]
    fallback = FakeLLM()
    src = ps.LlmSource("ask", fallback, ttl=60, clock=lambda: t[0])
    src.get(_Client(data={"provider": "ollama", "model": "qwen", "base_url": "", "api_key_ciphertext": None}))
    t[0] = ps.MAX_STALE_S + 1
    assert src.get(_Client(error=ConnectionError("db down"))) is fallback
