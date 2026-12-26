"""portal_lookup: one general count / list / total over the allowed portal tables."""
from datetime import date, timedelta

import pytest

from analytics import run_analytics, AGGREGATE, CATALOG, PORTAL, _TABLE_ORDER_KEY
from llm import FakeLLM, REFUSAL_TEXT
from query_service import handle_query

D = lambda n: (date.today() + timedelta(days=n)).isoformat()  # noqa: E731

CONTRACT = [
    {"Name": "Asha", "Division": "FMCD", "service": "Security", "contractor": "M/s Alpha", "ends_on": D(90)},
    {"Name": "Binod", "Division": "Facility", "service": "Security", "contractor": "M/s Alpha", "ends_on": None},
    {"Name": "Chitra", "Division": "FMCD", "service": "Cleaning", "contractor": "M/s Beta", "ends_on": D(400)},
    {"Name": "Gone", "Division": "FMCD", "service": "Security", "contractor": "M/s Alpha", "ends_on": D(-1)},
]
DIVISIONS = [{"divCode": "FMCD", "divName": "Functional Materials and Composites Division"},
             {"divCode": "Facility", "divName": "Central Engineering & Facility Group"}]


class _Q:
    def __init__(self, rows, log):
        self._rows, self._log = rows, log

    def select(self, columns):
        self._log.append(columns)
        return self

    def execute(self):
        return type("R", (), {"data": self._rows})()


class _C:
    """No filter methods, so the lookup must filter by itself."""
    def __init__(self, tables, sees_all=True):
        self.tables, self.sees_all, self.selected = tables, sees_all, []

    def table(self, name):
        return _Q(self.tables.get(name, []), self.selected)

    def rpc(self, name, _params):
        return _Q({"caller_sees_all_personnel": self.sees_all,
                   "caller_roles": [{"role": "Director", "division_code": None}]}.get(name), [])


def ask(params, sees_all=True, **tables):
    return run_analytics("portal_lookup", params, _C({"contract_staff": CONTRACT, "divisions": DIVISIONS, **tables}, sees_all))


def test_count_by_contractor_skips_ended_contracts():
    a = ask({"table": "contract_staff", "group_by": ["contractor"]})
    assert a.text.startswith("Contract staff: 3.")
    assert "- M/s Alpha: 2\n- M/s Beta: 1" in a.text
    assert "contract_staff table" in a.text and a.mode == "structured"


def test_division_name_is_matched_to_its_code():
    a = ask({"table": "contract_staff", "filters": {"Division": "functional materials"}})
    assert "Contract staff where Division is FMCD: 2." in a.text


def test_list_shows_rows():
    a = ask({"table": "contract_staff", "filters": {"service": "security"}, "show": "list"})
    assert "- Asha · FMCD · Security" in a.text and "Binod" in a.text and "Chitra" not in a.text


def test_filter_names_the_values_it_matched():
    a = ask({"table": "equipment", "filters": {"WorkingStatus": "working"}},
            equipment=[{"WorkingStatus": "Working"}, {"WorkingStatus": "Not working"}])
    assert "matched: Not working, Working" in a.text


def test_starts_with_and_not_and_date_range():
    eq = [{"WorkingStatus": "Working, no AMC"}, {"WorkingStatus": "Not working"}]
    assert ": 1." in ask({"table": "equipment", "filters": {"WorkingStatus": "^working"}}, equipment=eq).text
    assert ": 1." in ask({"table": "equipment", "filters": {"WorkingStatus": "!not working"}}, equipment=eq).text
    assert ": 1." in ask({"table": "contract_staff", "filters": {"ends_on": f">{D(100)}"}}).text
    assert ": 1." in ask({"table": "contract_staff", "filters": {"ends_on": f"<{D(100)}"}}).text


def test_short_last_word_must_match_whole():
    rows = [{"CurrentStatus": "DAC I Completed"}, {"CurrentStatus": "DAC III Completed"}]
    assert ": 1." in ask({"table": "phd_students", "filters": {"CurrentStatus": "dac-i"}}, phd_students=rows).text


def test_sum_and_sort():
    posts = [{"section": "Tech", "post": "TA", "vacant": 3}, {"section": "Sci", "post": "B", "vacant": 27}]
    a = ask({"table": "cadre_strength", "sum": "vacant", "group_by": "section"}, cadre_strength=posts)
    assert "total vacant 30" in a.text and "- Sci: 27\n- Tech: 3" in a.text
    b = ask({"table": "projects", "show": "list", "sort_by": "sanctioned_cost"}, projects=[
        {"ProjectNo": "P1", "sanctioned_cost": 900}, {"ProjectNo": "P2", "sanctioned_cost": 12000}])
    assert b.text.index("P2") < b.text.index("P1")


@pytest.mark.parametrize("params", [
    {"table": "pms_past_scores"}, {"table": "contract_staff_private"}, {},
    {"table": "contract_staff", "filters": {"DateOfBirth": "1990"}},
    {"table": "staff", "group_by": "Cat"},
    {"table": "contract_staff", "filters": "all"},
    {"table": "contract_staff", "filters": {"service": "&"}},
    {"table": "contract_staff", "sum": "Name"},
    {"table": "contract_staff", "sort_by": "born_on"},
])
def test_anything_off_the_list_is_an_error_not_a_wrong_number(params):
    with pytest.raises(ValueError):
        ask(params)


def test_never_reads_private_columns_or_marks():
    private = {"dob", "dob_date", "dateofbirth", "born_on", "cat", "category", "gender", "level", "email", "mobile",
               "user_id", "emoluments"}
    for table, t in PORTAL.items():
        cols = {c.lower() for c in t["columns"]}
        assert table == "forms_shelf" or not cols & private, table
        assert not table.startswith("pms_") and not table.endswith("_private")
        assert table in _TABLE_ORDER_KEY and table in CATALOG["portal_lookup"]
    c = _C({"contract_staff": CONTRACT})
    run_analytics("portal_lookup", {"table": "contract_staff"}, c)
    assert "DateOfBirth" not in c.selected[0] and "*" not in c.selected[0]


def test_limited_login_is_told_the_count_is_partial():
    note = "Only records that your login can open are counted."
    assert note in ask({"table": "contract_staff"}, sees_all=False).text
    assert note not in ask({"table": "contract_staff"}).text
    # Everybody may read all adverts, so there is nothing to warn about.
    assert note not in ask({"table": "vacancy_advertisements"}, sees_all=False).text
    # Not an all-same-for-everyone number, so never served under a 'totals' verdict.
    assert "portal_lookup" not in AGGREGATE


def _llm(route, params):
    class L(FakeLLM):
        def route(self, question, catalog, examples=None):
            import json
            return json.dumps({"route": route, "function": "portal_lookup", "params": params,
                               "topic": "staff_directory", "subject": "lab"})
    return L()


def _docs():
    return {"doc_indexes": [{"document_id": "d1", "documents": {"id": "d1", "title": "Contract file"},
                             "tree": {"root": {"title": "T", "nodes": [
                                 {"title": "Intro", "summary": "s", "page_start": 1, "page_end": 1, "nodes": []}]}}}],
            "doc_pages": [{"page": 1, "text": "Guards work in three shifts."}]}


class _Full(_C):
    def table(self, name):
        q = super().table(name)
        for m in ("eq", "in_", "order", "limit", "range", "is_"):
            setattr(q, m, lambda *_a, _q=q, **_k: _q)
        q.select = lambda *_a: q
        return q


def test_no_portal_match_also_searches_the_documents():
    ans = handle_query("night guards", _Full({"contract_staff": CONTRACT, **_docs()}),
                       _llm("structured", {"table": "contract_staff", "filters": {"service": "night guard"}}))
    assert "Guards work in three shifts." in ans.text and ans.citations


def test_no_match_anywhere_says_the_portal_was_checked():
    ans = handle_query("night guards", _Full({"contract_staff": CONTRACT}),
                       _llm("structured", {"table": "contract_staff", "filters": {"service": "night guard"}}))
    assert ans.text != REFUSAL_TEXT and "'night guard': 0." in ans.text


def test_portal_half_alone_is_labelled_as_portal_records():
    ans = handle_query("contract staff", _Full({"contract_staff": CONTRACT}),
                       _llm("hybrid", {"table": "contract_staff"}))
    assert ans.mode == "structured" and "Contract staff: 3." in ans.text


def test_filter_that_matches_nothing_shows_the_recorded_values():
    a = ask({"table": "contract_staff", "filters": {"service": "gardening"}})
    assert ": 0." in a.text and "Recorded service: Cleaning, Security." in a.text


def test_vacant_posts_uses_cadre_strength_when_the_post_register_is_empty():
    a = run_analytics("vacant_posts", {}, _C({"cadre_strength": [
        {"section": "Scientific", "post": "B", "vacant": 27}, {"section": "Technical", "post": "TA", "vacant": 3}]}))
    assert "- Scientific: 27" in a.text and "cadre_strength table" in a.text


def test_empty_table_says_nothing_is_recorded():
    a = ask({"table": "ip_intelligence", "filters": {"type": "patent"}}, ip_intelligence=[])
    assert a.text.startswith("No ip records are recorded in the portal that your login can open.") and a.data["rows"] == 0


def test_money_is_shown_with_commas_and_years_are_not():
    assert "sanctioned_cost 85,668,800" in ask({"table": "projects", "show": "list"}, projects=[{"sanctioned_cost": 85668800}]).text
    assert "· 2025" in ask({"table": "scientific_outputs", "show": "list"},
                           scientific_outputs=[{"title": "T", "year": 2025}]).text


def test_a_function_that_returns_a_list_of_data_still_answers(monkeypatch):
    import query_service
    from answer import Answer
    monkeypatch.setattr(query_service, "run_analytics", lambda *_a: Answer("Dr A", "structured", [], data=[{"id": 1}]))
    assert handle_query("who", _Full({}), _llm("structured", {})).text == "Dr A"


def test_blank_column_is_reported_as_not_filled_in():
    a = ask({"table": "contract_staff", "filters": {"ends_on": "<2030-01-01"}},
            contract_staff=[{"Name": "Asha", "ends_on": None}])
    assert "ends_on is not filled in for these records." in a.text


def test_portal_rows_in_an_earlier_answer_never_reach_the_model():
    from query_service import _with_history
    portal = "Contract staff: 1.\n- Asha · FMCD\n(source: contract_staff table)"
    q = _with_history("and in reports?", [{"question": "who?", "answer": portal},
                                          {"question": "both?", "answer": portal + "\n\nGuards work in shifts."}])
    assert "Asha" not in q and "Guards work in shifts." in q and "Q: who?" in q
