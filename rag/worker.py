import json
import os
import sys
import time
import uuid
from datetime import datetime, timezone

from config import load_config
from parse import parse_pdf
from pageindex import build_tree, tree_is_empty
from ocr import make_ocr
from llm import make_llm
from platform_settings import LlmSource
from corpus import build_collection_summaries


CHECKPOINT_INTERVAL = 5


def _lab_code() -> str:
    return os.environ.get("SURYA_LAB_CODE", "AMPRI").strip() or "AMPRI"


def _log(event: str, message: str, **fields) -> None:
    if os.environ.get("RAG_LOG_FORMAT", "").lower() == "json":
        payload = {
            "ts": datetime.now(timezone.utc).isoformat(),
            "service": "rag-worker",
            "event": event,
            "message": message,
            "lab_code": _lab_code(),
            **fields,
        }
        print(json.dumps(payload, default=str), flush=True)
    else:
        print(f"[rag] {message}", flush=True)


def process_document(doc, db, ocr, llm) -> None:
    checkpoint = {}
    unsaved_leaves = 0
    model = getattr(llm, "model", "unknown")
    page_count = 0
    try:
        if doc.mime_type != "application/pdf":
            db.mark(doc.id, "skipped")
            return
        data = db.download(doc.storage_bucket, doc.storage_path)
        parsed = parse_pdf(data, ocr)
        page_count = len(parsed.pages)
        db.save_pages(doc.id, parsed.pages)  # pages before index: an indexed doc always has its pages
        checkpoint = db.load_checkpoint(doc.id, model) if hasattr(db, "load_checkpoint") else {}

        def on_leaf(key: str, summary: str) -> None:
            nonlocal unsaved_leaves
            checkpoint[key] = summary
            unsaved_leaves += 1
            if unsaved_leaves >= CHECKPOINT_INTERVAL and hasattr(db, "save_checkpoint"):
                db.save_checkpoint(doc.id, model, checkpoint, page_count)
                unsaved_leaves = 0

        tree = build_tree(parsed, llm, doc.title, cached_summaries=checkpoint,
                          on_leaf_summarized=on_leaf)
        if tree_is_empty(tree):
            db.mark(doc.id, "failed", "no extractable text — scanned PDF with OCR disabled?")
            return
        db.save_index(doc.id, tree, model, page_count)
        db.mark(doc.id, "indexed")
    except Exception as e:  # per-doc isolation: never halt the loop
        if unsaved_leaves > 0 and page_count > 0 and hasattr(db, "save_checkpoint"):
            try:
                db.save_checkpoint(doc.id, model, checkpoint, page_count)
            except Exception:
                pass
        try:
            db.mark(doc.id, "failed", str(e))
        except Exception as mark_err:
            _log("mark_failed", f"failed to mark {doc.id} as failed: {mark_err}", doc_id=str(doc.id), error=str(mark_err))


def run_once(db, ocr, llm) -> int:
    count = 0
    while True:
        doc = db.claim_pending()
        if doc is None:
            return count
        process_document(doc, db, ocr, llm)
        count += 1


def build_collections(db, llm) -> int:
    """Rebuild collection_indexes from the current doc_indexes root summaries."""
    rows = db.fetch_index_summaries()
    collections = build_collection_summaries(rows, llm)
    db.save_collections(collections, getattr(llm, "model", "unknown"))
    return len(collections)


def brief_client_factory(cfg, db, log=lambda line: print(line, flush=True)):
    """client_for(owner) for run_briefs: a scoped client on a fresh 5-minute
    token minted as the owner. One log line per mint, with the token's jti, is
    the record of every token the worker made (SEC-10)."""
    from auth import mint_user_token, scoped_client

    def client_for(owner):
        jti = uuid.uuid4().hex
        token = mint_user_token(cfg.supabase_jwt_secret, owner, db.user_email(owner), jti=jti)
        log(f"[rag] brief token minted owner={owner} jti={jti}")
        return scoped_client(cfg.supabase_url, cfg.supabase_anon_key, token)

    return client_for


def beat(db, service, llm, **info):
    """Tell the Control Plane this service is alive. Never stops the worker."""
    try:
        db.heartbeat(service, {"model": getattr(llm, "model", "fake"), "lab_code": _lab_code(), **info})
    except Exception as e:
        _log("heartbeat_failed", f"heartbeat failed: {type(e).__name__}", service=service, error=type(e).__name__)


def main():
    cfg = load_config(os.environ)
    ocr = make_ocr(cfg.ocr_backend)
    env_llm = make_llm(cfg.llm_backend, cfg.openllm_base_url, cfg.openllm_model,
                       provider=cfg.llm_provider, api_key=cfg.openllm_api_key)
    from db import SupabaseDB
    db = SupabaseDB(cfg)
    # The Control Plane may pick another model per use; the env model is the fallback.
    ingest_source = LlmSource("ingest", env_llm)
    llm = ingest_source.get(db.c)
    if "--build-collections" in sys.argv:
        n = build_collections(db, llm)
        _log("built", f"built {n} collection index(es)", collections=n)
        return
    if "--briefs" in sys.argv:
        # One pass, then exit — the host scheduler runs it hourly (deploy/README.md).
        if not cfg.supabase_jwt_secret:
            raise SystemExit("--briefs needs SUPABASE_JWT_SECRET to answer as each owner")
        from briefs import run_briefs

        brief_llm = LlmSource("ask", env_llm).get(db.c)
        n = run_briefs(db, brief_llm, brief_client_factory(cfg, db))
        _log("briefs_posted", f"posted {n} brief(s)", posted=n)
        beat(db, "rag-briefs", brief_llm, posted=n)
        return
    if "--reindex-model" in sys.argv:
        model = sys.argv[sys.argv.index("--reindex-model") + 1]
        n = db.requeue_stale_model(model)
        _log("requeued_model", f"requeued {n} document(s) not built by {model}", requeued=n, model=model)
        return
    if "--check-alerts" in sys.argv:
        from alerts import AlertConfig, dispatch_alerts, evaluate_alerts

        alert_cfg = AlertConfig.from_env()
        health = db.c.rpc("platform_health").execute().data
        heartbeats = db.c.table("platform_heartbeats").select("service, seen_at, info").execute().data or []
        alerts = evaluate_alerts(health, heartbeats)
        sent = dispatch_alerts(alerts, alert_cfg, log=lambda m: _log("alert", m))
        _log("alerts_checked", f"{len(alerts)} alert(s) found, sent={sent}", count=len(alerts), sent=sent)
        return
    once = "--once" in sys.argv
    while True:
        try:
            # Before draining, take back anything a dead worker left mid-flight;
            # otherwise those documents are never retried and never surface as failed.
            stale = db.requeue_stale_processing()
            if stale:
                _log("requeued", f"requeued {stale} stalled document(s)", requeued=stale)
            llm = ingest_source.get(db.c)  # picks up a Control Plane change within a minute
            n = run_once(db, ocr, llm)
            _log("processed", f"processed {n} document(s)", processed=n, model=getattr(llm, "model", "unknown"))
            beat(db, "rag-worker", llm, processed=n, poll_s=cfg.poll_interval_s)
            if n:  # keep collection summaries fresh for the collection-stage pick
                c = build_collections(db, llm)
                _log("built", f"built {c} collection index(es)", collections=c)
        except Exception as e:
            if once:
                raise
            _log("worker_pass_failed", f"worker pass failed ({type(e).__name__}: {e}); retrying next interval", error=f"{type(e).__name__}: {e}")
        if once:
            return
        time.sleep(cfg.poll_interval_s)


if __name__ == "__main__":
    main()
