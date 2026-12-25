"""Reconciliation worker for SURYA's external integration staging table.

Processes `public.integration_inbox` rows (`PENDING -> APPLIED | FAILED`) for
Pravesh, AHEAD+, eHRMS, and PFMS feeds (plus CPS/AMS/IRINS generic validation)
using `integration_record_ingest()`, `integration_claim_next()`, and
`integration_mark_result()`.

Usage:
  python reconcile_worker.py --once
  python reconcile_worker.py --once --source PFMS
  python reconcile_worker.py --ingest feed_records.jsonl --once
  python reconcile_worker.py --poll-s 60
"""

from __future__ import annotations

import argparse
import json
import os
import time
from dataclasses import dataclass
from typing import Any, Protocol


ALLOWED_SOURCES = {"PRAVESH", "AHEAD_PLUS", "EHRMS", "PFMS", "CPS", "AMS", "IRINS"}


class RpcClient(Protocol):
    def rpc(self, fn: str, params: dict[str, Any]) -> Any: ...


@dataclass(frozen=True)
class ReconcileResult:
    processed: int
    applied: int
    failed: int


def _non_empty(payload: dict[str, Any], key: str) -> bool:
    val = payload.get(key)
    return isinstance(val, str) and bool(val.strip())


def validate_feed_record(source_system: str, payload: Any) -> str | None:
    """Validate feed payload; return error message string on failure, None when valid."""
    src = (source_system or "").strip().upper()
    if src not in ALLOWED_SOURCES:
        return f"Unsupported source_system: {source_system!r}"
    if not isinstance(payload, dict) or not payload:
        return "Payload must be a non-empty JSON object"

    if src == "PRAVESH":
        if not _non_empty(payload, "name"):
            return "PRAVESH record requires non-empty name"
        return None

    if src == "AHEAD_PLUS":
        if not (_non_empty(payload, "project_no") or _non_empty(payload, "title")):
            return "AHEAD_PLUS record requires project_no or title"
        return None

    if src == "EHRMS":
        if not (
            _non_empty(payload, "employee_id")
            or _non_empty(payload, "email")
            or _non_empty(payload, "name")
        ):
            return "EHRMS record requires employee_id, email, or name"
        return None

    if src == "PFMS":
        if not (_non_empty(payload, "project_no") or _non_empty(payload, "sanction_ref")):
            return "PFMS record requires project_no or sanction_ref"
        raw_amount = payload.get("amount")
        try:
            if isinstance(raw_amount, bool) or raw_amount is None:
                raise ValueError("missing")
            amount = float(raw_amount)
        except (TypeError, ValueError):
            return "PFMS record amount must be numeric"
        if amount < 0:
            return "PFMS record requires non-negative numeric amount"
        return None

    return None


def _execute(call: Any) -> Any:
    return call.execute().data if hasattr(call, "execute") else call


def ingest_feed_records(client: RpcClient, records: list[dict[str, Any]]) -> list[str]:
    """Stage external feed records idempotently via `integration_record_ingest()`."""
    ids: list[str] = []
    for rec in records:
        res = _execute(
            client.rpc(
                "integration_record_ingest",
                {
                    "p_source_system": str(rec["source_system"]).strip().upper(),
                    "p_entity_type": str(rec["entity_type"]).strip(),
                    "p_external_id": str(rec["external_id"]).strip(),
                    "p_payload": rec.get("payload") or {},
                },
            )
        )
        ids.append(str(res))
    return ids


def reconcile_once(
    client: RpcClient,
    source_system: str | None = None,
    max_items: int = 50,
) -> ReconcileResult:
    """Claim and process up to `max_items` pending `integration_inbox` rows."""
    processed = 0
    applied = 0
    failed = 0
    src = source_system.strip().upper() if source_system else None

    for _ in range(max(1, max_items)):
        claimed = _execute(
            client.rpc("integration_claim_next", {"p_source_system": src})
        )
        row = claimed[0] if isinstance(claimed, list) and claimed else claimed
        if not row:
            break

        processed += 1
        row_id = row["id"]
        try:
            err = validate_feed_record(row.get("source_system", ""), row.get("payload"))
        except Exception as exc:  # isolate single malformed rows
            err = str(exc)

        if err is None:
            _execute(
                client.rpc(
                    "integration_mark_result",
                    {"p_id": row_id, "p_status": "APPLIED", "p_error_message": None},
                )
            )
            applied += 1
        else:
            _execute(
                client.rpc(
                    "integration_mark_result",
                    {"p_id": row_id, "p_status": "FAILED", "p_error_message": err},
                )
            )
            failed += 1

    return ReconcileResult(processed=processed, applied=applied, failed=failed)


def _load_jsonl(path: str) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    with open(path, "r", encoding="utf-8") as fh:
        for line in fh:
            stripped = line.strip()
            if stripped:
                records.append(json.loads(stripped))
    return records


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="SURYA integration_inbox reconciliation worker")
    parser.add_argument("--ingest", help="Path to JSONL file of feed records to ingest")
    parser.add_argument("--once", action="store_true", help="Run a single reconciliation pass and exit")
    parser.add_argument("--source", default=None, help="Filter reconciliation to one source system")
    parser.add_argument("--max-items", type=int, default=50, help="Max rows per reconciliation pass")
    parser.add_argument("--poll-s", type=int, default=60, help="Polling interval in seconds")
    args = parser.parse_args(argv)

    url = os.environ.get("SUPABASE_URL", "").strip()
    key = os.environ.get("SUPABASE_SERVICE_KEY", "").strip()
    if not url or not key:
        raise SystemExit("SUPABASE_URL and SUPABASE_SERVICE_KEY are required")

    from supabase import create_client

    client = create_client(url, key)
    if args.ingest:
        ids = ingest_feed_records(client, _load_jsonl(args.ingest))
        print(f"[reconcile] staged {len(ids)} record(s)", flush=True)

    if args.once:
        res = reconcile_once(client, source_system=args.source, max_items=args.max_items)
        print(
            f"[reconcile] processed={res.processed} applied={res.applied} failed={res.failed}",
            flush=True,
        )
        return 0

    while True:
        res = reconcile_once(client, source_system=args.source, max_items=args.max_items)
        if res.processed:
            print(
                f"[reconcile] processed={res.processed} applied={res.applied} failed={res.failed}",
                flush=True,
            )
        time.sleep(max(5, args.poll_s))


if __name__ == "__main__":
    raise SystemExit(main())
