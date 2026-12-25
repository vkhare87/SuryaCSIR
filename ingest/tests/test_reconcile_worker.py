from __future__ import annotations

import pytest

from reconcile_worker import (
    ReconcileResult,
    ingest_feed_records,
    reconcile_once,
    validate_feed_record,
)


class _FakeCall:
    def __init__(self, data):
        self._data = data

    def execute(self):
        return self

    @property
    def data(self):
        return self._data


class _FakeClient:
    def __init__(self, rows=None):
        self.rows = list(rows or [])
        self.calls: list[tuple[str, dict]] = []
        self.results: dict[str, tuple[str, str | None]] = {}

    def rpc(self, fn: str, params: dict):
        self.calls.append((fn, params))
        if fn == "integration_record_ingest":
            row_id = f"id-{len(self.rows) + 1}"
            self.rows.append(
                {
                    "id": row_id,
                    "source_system": params["p_source_system"],
                    "entity_type": params["p_entity_type"],
                    "external_id": params["p_external_id"],
                    "payload": params["p_payload"],
                    "status": "PENDING",
                }
            )
            return _FakeCall(row_id)
        if fn == "integration_claim_next":
            src = params.get("p_source_system")
            for row in self.rows:
                if row["status"] == "PENDING" and (not src or row["source_system"] == src):
                    row["status"] = "CLAIMED"
                    return _FakeCall([row])
            return _FakeCall([])
        if fn == "integration_mark_result":
            row_id = params["p_id"]
            self.results[row_id] = (params["p_status"], params["p_error_message"])
            for row in self.rows:
                if row["id"] == row_id:
                    row["status"] = params["p_status"]
            return _FakeCall(None)
        raise AssertionError(f"Unexpected RPC {fn}")


@pytest.mark.parametrize(
    ("source", "payload", "expect_err"),
    [
        ("PRAVESH", {"name": "Asha Verma"}, None),
        ("PRAVESH", {"name": "  "}, "name"),
        ("AHEAD_PLUS", {"project_no": "GAP-01"}, None),
        ("AHEAD_PLUS", {"title": "Solar Materials"}, None),
        ("AHEAD_PLUS", {"budget": 100}, "project_no or title"),
        ("EHRMS", {"employee_id": "E101"}, None),
        ("EHRMS", {"email": "a@csir.res.in"}, None),
        ("EHRMS", {}, "non-empty"),
        ("PFMS", {"project_no": "GAP-01", "amount": 250000}, None),
        ("PFMS", {"sanction_ref": "SAN/1", "amount": "120.50"}, None),
        ("PFMS", {"project_no": "GAP-01", "amount": -5}, "non-negative"),
        ("PFMS", {"project_no": "GAP-01", "amount": "abc"}, "numeric"),
        ("PFMS", {"amount": 10}, "project_no or sanction_ref"),
        ("PFMS", {"project_no": "GAP-01", "amount": True}, "numeric"),
        ("UNKNOWN", {"x": 1}, "Unsupported"),
    ],
)
def test_validate_feed_record(source, payload, expect_err):
    err = validate_feed_record(source, payload)
    if expect_err is None:
        assert err is None
    else:
        assert err is not None and expect_err in err


def test_ingest_and_reconcile_once_transitions_applied_and_failed():
    client = _FakeClient()
    ids = ingest_feed_records(
        client,
        [
            {"source_system": "pravesh", "entity_type": "candidate", "external_id": "P-1", "payload": {"name": "Ravi"}},
            {"source_system": "pfms", "entity_type": "receipt", "external_id": "F-1", "payload": {"project_no": "GAP-1", "amount": 5000}},
            {"source_system": "pfms", "entity_type": "receipt", "external_id": "F-2", "payload": {"project_no": "GAP-1", "amount": -10}},
        ],
    )
    assert len(ids) == 3

    res = reconcile_once(client, max_items=10)
    assert res == ReconcileResult(processed=3, applied=2, failed=1)
    assert client.results[ids[0]] == ("APPLIED", None)
    assert client.results[ids[1]] == ("APPLIED", None)
    assert client.results[ids[2]][0] == "FAILED"
    assert "non-negative" in (client.results[ids[2]][1] or "")
