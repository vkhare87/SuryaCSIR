"""7.2: query_log.doc_nodes and verified answers."""
from answer import Answer, Citation
from llm import FakeLLM, NOT_FOUND, REFUSAL_TEXT
from query_service import handle_query, stream_query, log_query, normalize_question, verified_answer
from retrieval import traverse
from tests.test_query_service import _FakeClient, _tree


class _Capture(_FakeClient):
    def __init__(self):
        super().__init__({"query_log": [{"id": "q1"}]})
        self.inserts = []

    def table(self, name):
        q = super().table(name)
        orig = q.insert

        def insert(row):
            self.inserts.append(row)
            return orig(row)
        q.insert = insert
        return q


def test_normalize_question_matches_sql_rule():
    assert normalize_question("  What is the  TA rule?? ") == "what is the ta rule"
    assert normalize_question("Who heads MSD.") == "who heads msd"


def test_log_query_writes_doc_nodes_from_citations():
    client = _Capture()
    log_query(client, "q", Answer("a", "document", [Citation("d1", "Rules", "TA", 2, 3)]))
    assert client.inserts[0]["doc_nodes"] == [
        {"document_id": "d1", "node_title": "TA", "page_start": 2, "page_end": 3}]


def test_refusal_keeps_the_nodes_it_read():
    docs = [{"id": "d1", "title": "Rules", "storage_path": "", "tree": _tree("Rules")}]
    llm = FakeLLM()
    llm.answer = lambda question, context: NOT_FOUND
    ans = traverse(docs, "q", llm)
    assert ans.text == REFUSAL_TEXT and ans.citations == []
    assert ans.trace["nodes"][0]["document_id"] == "d1"


class _NoLLM:
    def __getattr__(self, name):
        raise AssertionError("the model must not run for a verified answer")


def test_verified_answer_short_circuits_before_the_model():
    client = _FakeClient({"verified_answers": [{
        "answer": "Up to 3 days.", "verified_at": "2026-12-01T00:00:00Z", "expires_on": "2027-03-01",
        "citations": [{"document_id": "d1", "title": "Rules", "node_title": "TA", "page_start": 2, "page_end": 2}],
    }]})
    ans = handle_query("What is the TA rule?", client, _NoLLM())
    assert ans.text == "Up to 3 days."
    assert ans.trace["route"] == "verified" and ans.trace["expires_on"] == "2027-03-01"
    assert ans.citations[0].document_id == "d1"
    events = list(stream_query("What is the TA rule?", client, _NoLLM()))
    assert events[-1][1].trace["route"] == "verified"


def test_no_verified_answer_when_none_or_db_fails():
    assert verified_answer(_FakeClient({}), "x") is None
    assert verified_answer(_FakeClient(raise_on_execute=True), "x") is None
