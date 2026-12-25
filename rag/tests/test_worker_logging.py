import json
import sys
import types


def _load_worker():
    """Import worker without requiring optional native wheels (PyMuPDF/PIL)."""
    stubs = {
        "parse": {"parse_pdf": lambda *a, **k: None},
        "pageindex": {"build_tree": lambda *a, **k: None, "tree_is_empty": lambda *a, **k: True},
        "ocr": {"make_ocr": lambda *a, **k: None},
        "llm": {"make_llm": lambda *a, **k: None},
        "platform_settings": {"LlmSource": object},
        "corpus": {"build_collection_summaries": lambda *a, **k: []},
    }
    saved = {}
    for mod_name, attrs in stubs.items():
        if mod_name not in sys.modules:
            saved[mod_name] = None
            m = types.ModuleType(mod_name)
            for k, v in attrs.items():
                setattr(m, k, v)
            sys.modules[mod_name] = m
    try:
        sys.modules.pop("worker", None)
        import worker
        return worker
    finally:
        for mod_name in saved:
            sys.modules.pop(mod_name, None)


def test_log_json_format_includes_lab_code(monkeypatch, capsys):
    worker = _load_worker()
    monkeypatch.setenv("RAG_LOG_FORMAT", "json")
    monkeypatch.setenv("SURYA_LAB_CODE", "NCL")

    worker._log("processed", "processed 2 document(s)", processed=2, model="qwen3:8b")

    line = capsys.readouterr().out.strip()
    payload = json.loads(line)
    assert payload["service"] == "rag-worker"
    assert payload["event"] == "processed"
    assert payload["message"] == "processed 2 document(s)"
    assert payload["lab_code"] == "NCL"
    assert payload["processed"] == 2
    assert payload["model"] == "qwen3:8b"
    assert payload["ts"]


def test_log_plain_format_default(monkeypatch, capsys):
    worker = _load_worker()
    monkeypatch.delenv("RAG_LOG_FORMAT", raising=False)

    worker._log("processed", "processed 0 document(s)", processed=0)

    assert capsys.readouterr().out.strip() == "[rag] processed 0 document(s)"


def test_beat_includes_lab_code(monkeypatch):
    worker = _load_worker()
    monkeypatch.setenv("SURYA_LAB_CODE", "  NCL ")

    calls = []

    class _DB:
        def heartbeat(self, service, info):
            calls.append((service, info))

    llm = types.SimpleNamespace(model="qwen3:8b")
    worker.beat(_DB(), "rag-worker", llm, processed=3, poll_s=30)

    assert calls == [
        ("rag-worker", {"model": "qwen3:8b", "lab_code": "NCL", "processed": 3, "poll_s": 30})
    ]
