from __future__ import annotations

import hashlib
import hmac
import json
from datetime import datetime, timedelta, timezone

from alerts import AlertConfig, dispatch_alerts, evaluate_alerts


NOW = datetime(2026, 12, 25, 12, 0, 0, tzinfo=timezone.utc)


def _fresh_beat():
    return {
        "service": "rag-worker",
        "seen_at": (NOW - timedelta(seconds=45)).isoformat(),
        "info": {"model": "qwen", "processed": 3, "poll_s": 60},
    }


def test_disabled_by_default():
    cfg = AlertConfig.from_env({})
    assert cfg.enabled is False
    assert dispatch_alerts(["Document worker alert: Never reported"], cfg) is False


def test_evaluate_alerts_healthy():
    health = {
        "tables_without_rls": [],
        "jobs": [{"job": "refresh-analytics-views", "last_status": "succeeded"}],
    }
    assert evaluate_alerts(health, [_fresh_beat()], now=NOW) == []


def test_evaluate_alerts_detects_missing_stale_failed_job_and_rls():
    stale_beat = {
        "service": "rag-worker",
        "seen_at": (NOW - timedelta(seconds=301)).isoformat(),
        "info": {"model": "qwen", "processed": 0, "poll_s": 60},
    }
    health = {
        "tables_without_rls": ["tmp_bad"],
        "jobs": [
            {"job": "archive-operational-logs", "last_status": "failed"},
            {"job": "refresh-analytics-views", "last_status": None},
        ],
    }
    alerts = evaluate_alerts(health, [stale_beat], now=NOW)
    assert any("Document worker alert:" in a for a in alerts)
    assert "Scheduled job failed: archive-operational-logs (failed)" in alerts
    assert "Row-Level Security disabled on 1 table(s): tmp_bad" in alerts
    assert len(alerts) == 3

    missing_alerts = evaluate_alerts({"tables_without_rls": [], "jobs": []}, [], now=NOW)
    assert missing_alerts == ["Document worker alert: Never reported"]


def test_webhook_dispatch_hmac_and_cooldown():
    sent: list = []

    class _Resp:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self):
            return b"ok"

    def _opener(req, timeout=10):
        sent.append((req.full_url, req.data, dict(req.header_items())))
        return _Resp()

    cfg = AlertConfig.from_env(
        {
            "SURYA_ALERT_WEBHOOK_URL": "https://hooks.example.org/surya",
            "SURYA_ALERT_WEBHOOK_SECRET": "topsecret",
            "SURYA_ALERT_COOLDOWN_S": "600",
            "SURYA_LAB_CODE": "AMPRI",
        }
    )
    state: dict[str, float] = {}
    alerts = ["Document worker alert: Never reported"]

    assert dispatch_alerts(alerts, cfg, last_sent=state, now_ts=1000.0, webhook_opener=_opener) is True
    assert len(sent) == 1
    url, body, headers = sent[0]
    assert url == "https://hooks.example.org/surya"
    expected = hmac.new(b"topsecret", body, hashlib.sha256).hexdigest()
    assert headers["X-surya-signature"] == f"sha256={expected}"
    assert json.loads(body)["alerts"] == alerts

    # Within cooldown window: suppressed.
    assert dispatch_alerts(alerts, cfg, last_sent=state, now_ts=1100.0, webhook_opener=_opener) is False
    assert len(sent) == 1

    # After cooldown expires: dispatches again.
    assert dispatch_alerts(alerts, cfg, last_sent=state, now_ts=1601.0, webhook_opener=_opener) is True
    assert len(sent) == 2


def test_smtp_dispatch():
    messages: list = []

    class _FakeSMTP:
        def __init__(self, host, port, timeout=10):
            self.host = host
            self.port = port
            self.started = False
            self.logged_in = False

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def starttls(self):
            self.started = True

        def login(self, user, password):
            self.logged_in = True

        def send_message(self, msg, from_addr=None, to_addrs=None):
            messages.append((self.host, self.port, self.started, self.logged_in, msg["Subject"], to_addrs))

    cfg = AlertConfig.from_env(
        {
            "SURYA_ALERT_SMTP_HOST": "smtp.lab.local",
            "SURYA_ALERT_SMTP_PORT": "587",
            "SURYA_ALERT_SMTP_USER": "surya",
            "SURYA_ALERT_SMTP_PASSWORD": "pw",
            "SURYA_ALERT_SMTP_TO": "ops@lab.local, admin@lab.local",
        }
    )
    assert dispatch_alerts(["Scheduled job failed: x (failed)"], cfg, smtp_factory=_FakeSMTP) is True
    assert len(messages) == 1
    host, port, started, logged_in, subject, to_addrs = messages[0]
    assert (host, port, started, logged_in) == ("smtp.lab.local", 587, True, True)
    assert "AMPRI" in subject
    assert to_addrs == ["ops@lab.local", "admin@lab.local"]
