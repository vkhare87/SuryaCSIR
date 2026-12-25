"""Outbound operational alert hook mirroring src/components/admin/PlatformHealth.tsx.

Disabled by default: no HTTP or SMTP traffic is emitted unless
`SURYA_ALERT_WEBHOOK_URL` or both `SURYA_ALERT_SMTP_HOST` and
`SURYA_ALERT_SMTP_TO` are configured in the environment.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import smtplib
import time
import urllib.request
from dataclasses import dataclass
from datetime import datetime, timezone
from email.message import EmailMessage
from typing import Any, Mapping


@dataclass(frozen=True)
class AlertConfig:
    webhook_url: str = ""
    webhook_secret: str = ""
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = ""
    smtp_to: str = ""
    smtp_starttls: bool = True
    cooldown_s: int = 1800
    lab_code: str = "AMPRI"

    @property
    def webhook_enabled(self) -> bool:
        return bool(self.webhook_url)

    @property
    def smtp_enabled(self) -> bool:
        return bool(self.smtp_host and self.smtp_to)

    @property
    def enabled(self) -> bool:
        return self.webhook_enabled or self.smtp_enabled

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> "AlertConfig":
        source = os.environ if env is None else env
        smtp_from = source.get("SURYA_ALERT_SMTP_FROM", "").strip() or source.get("SURYA_ALERT_SMTP_USER", "").strip()
        try:
            smtp_port = int(source.get("SURYA_ALERT_SMTP_PORT", "587").strip() or "587")
        except ValueError:
            smtp_port = 587
        try:
            cooldown_s = max(0, int(source.get("SURYA_ALERT_COOLDOWN_S", "1800").strip() or "1800"))
        except ValueError:
            cooldown_s = 1800
        starttls_raw = source.get("SURYA_ALERT_SMTP_STARTTLS", "true").strip().lower()
        return cls(
            webhook_url=source.get("SURYA_ALERT_WEBHOOK_URL", "").strip(),
            webhook_secret=source.get("SURYA_ALERT_WEBHOOK_SECRET", "").strip(),
            smtp_host=source.get("SURYA_ALERT_SMTP_HOST", "").strip(),
            smtp_port=smtp_port,
            smtp_user=source.get("SURYA_ALERT_SMTP_USER", "").strip(),
            smtp_password=source.get("SURYA_ALERT_SMTP_PASSWORD", "").strip(),
            smtp_from=smtp_from or "surya-alerts@localhost",
            smtp_to=source.get("SURYA_ALERT_SMTP_TO", "").strip(),
            smtp_starttls=starttls_raw not in ("0", "false", "no"),
            cooldown_s=cooldown_s,
            lab_code=source.get("SURYA_LAB_CODE", "AMPRI").strip() or "AMPRI",
        )


def _parse_iso(iso: str | None) -> datetime | None:
    if not iso:
        return None
    normalized = iso.replace("Z", "+00:00")
    dt = datetime.fromisoformat(normalized)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def evaluate_alerts(
    health: Mapping[str, Any] | None,
    heartbeats: list[Mapping[str, Any]],
    now: datetime | None = None,
) -> list[str]:
    """Mirror `evaluateOperationalAlerts()` in src/lib/admin/operationalAlerts.ts."""
    current = now or datetime.now(timezone.utc)
    alerts: list[str] = []

    worker = next((h for h in heartbeats if h.get("service") == "rag-worker"), None)
    if worker is None:
        alerts.append("Document worker alert: Never reported")
    else:
        info = worker.get("info") or {}
        poll_s = info.get("poll_s") if isinstance(info, Mapping) else None
        stale_s = max(3 * int(poll_s or 60), 300)
        seen_at = _parse_iso(worker.get("seen_at"))
        if seen_at is None or (current - seen_at).total_seconds() > stale_s:
            model = info.get("model", "?") if isinstance(info, Mapping) else "?"
            processed = info.get("processed", 0) if isinstance(info, Mapping) else 0
            alerts.append(
                f"Document worker alert: {worker.get('seen_at') or 'never'} · {model} · {processed} doc(s) last pass"
            )

    if health is not None:
        for job in health.get("jobs") or []:
            last_status = job.get("last_status")
            if last_status and last_status != "succeeded":
                alerts.append(f"Scheduled job failed: {job.get('job', '?')} ({last_status})")

        no_rls = list(health.get("tables_without_rls") or [])
        if no_rls:
            alerts.append(f"Row-Level Security disabled on {len(no_rls)} table(s): {', '.join(no_rls)}")

    return alerts


def _send_webhook(cfg: AlertConfig, payload_bytes: bytes, opener=urllib.request.urlopen) -> None:
    headers = {"Content-Type": "application/json"}
    if cfg.webhook_secret:
        sig = hmac.new(cfg.webhook_secret.encode("utf-8"), payload_bytes, hashlib.sha256).hexdigest()
        headers["X-Surya-Signature"] = f"sha256={sig}"
    req = urllib.request.Request(cfg.webhook_url, data=payload_bytes, headers=headers, method="POST")
    with opener(req, timeout=10) as resp:  # noqa: S310
        resp.read()


def _send_smtp(cfg: AlertConfig, alerts: list[str], smtp_factory=smtplib.SMTP) -> None:
    msg = EmailMessage()
    msg["Subject"] = f"[SURYA {cfg.lab_code}] {len(alerts)} operational alert(s)"
    msg["From"] = cfg.smtp_from
    msg["To"] = cfg.smtp_to
    msg.set_content("\n".join(f"- {a}" for a in alerts))

    recipients = [r.strip() for r in cfg.smtp_to.split(",") if r.strip()]
    with smtp_factory(cfg.smtp_host, cfg.smtp_port, timeout=10) as smtp:
        if cfg.smtp_starttls:
            smtp.starttls()
        if cfg.smtp_user and cfg.smtp_password:
            smtp.login(cfg.smtp_user, cfg.smtp_password)
        smtp.send_message(msg, from_addr=cfg.smtp_from, to_addrs=recipients)


def dispatch_alerts(
    alerts: list[str],
    cfg: AlertConfig,
    *,
    last_sent: dict[str, float] | None = None,
    now_ts: float | None = None,
    webhook_opener=urllib.request.urlopen,
    smtp_factory=smtplib.SMTP,
    log=lambda msg: print(msg, flush=True),
) -> bool:
    """Send operational alerts when enabled and outside cooldown window."""
    if not alerts or not cfg.enabled:
        return False

    ts = time.time() if now_ts is None else now_ts
    fingerprint = hashlib.sha256("\n".join(sorted(alerts)).encode("utf-8")).hexdigest()
    state = last_sent if last_sent is not None else {}
    prev_ts = state.get(fingerprint)
    if prev_ts is not None and (ts - prev_ts) < cfg.cooldown_s:
        return False

    payload = json.dumps(
        {
            "service": "surya",
            "lab_code": cfg.lab_code,
            "ts": datetime.fromtimestamp(ts, tz=timezone.utc).isoformat(),
            "alerts": alerts,
        }
    ).encode("utf-8")

    delivered = False
    if cfg.webhook_enabled:
        try:
            _send_webhook(cfg, payload, opener=webhook_opener)
            delivered = True
        except Exception as exc:
            log(f"[alerts] webhook failed: {type(exc).__name__}: {exc}")

    if cfg.smtp_enabled:
        try:
            _send_smtp(cfg, alerts, smtp_factory=smtp_factory)
            delivered = True
        except Exception as exc:
            log(f"[alerts] smtp failed: {type(exc).__name__}: {exc}")

    if delivered:
        state[fingerprint] = ts
    return delivered
