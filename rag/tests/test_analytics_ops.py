"""Phase 7.2 operations functions: one check each."""
from datetime import date, timedelta

from analytics import run_analytics, ANALYTICS, CATALOG

TODAY = date.today()
D = lambda n: (TODAY + timedelta(days=n)).isoformat()  # noqa: E731


class _T:
    def __init__(self, rows):
        self._rows = rows

    def select(self, *_):
        return self

    def execute(self):
        return type("R", (), {"data": self._rows})()


class _C:
    def __init__(self, tables):
        self._tables = tables

    def table(self, name):
        return _T(self._tables.get(name, []))


def run(name, tables, params=None):
    return run_analytics(name, params or {}, _C(tables)).text


NEW = ("equipment_utilisation", "amc_horizon", "instruments_down", "calibration_due", "recruitment_funnel",
       "recruitment_drives", "vacant_posts", "pms_submission_counts", "committee_action_ageing",
       "helpdesk_ageing", "outputs_year_on_year", "projects_year_on_year", "phd_by_status", "ip_by_type")


def test_all_registered_with_catalog_lines():
    for n in NEW:
        assert n in ANALYTICS and n in CATALOG


def test_equipment_utilisation_window_and_ranking():
    t = run("equipment_utilisation", {"equipment_usage_log": [
        {"equipment_id": "XRD", "used_on": D(-5), "hours": "3.5"},
        {"equipment_id": "XRD", "used_on": D(-10), "hours": "2"},
        {"equipment_id": "SEM", "used_on": D(-1), "hours": "1"},
        {"equipment_id": "SEM", "used_on": D(-400), "hours": "50"},
    ]}, {"days": 30})
    assert "6.5 hours on 2 instrument(s)" in t and t.index("XRD") < t.index("SEM")


def test_amc_horizon():
    t = run("amc_horizon", {"equipment": [
        {"UInsID": "A", "amc_end_date": D(10)}, {"UInsID": "B", "amc_end_date": D(-3)},
        {"UInsID": "C", "amc_end_date": D(400)}, {"UInsID": "N", "amc_end_date": None}]})
    assert "1 instrument(s) end within 90 days (A" in t and "1 already lapsed" in t


def test_instruments_down():
    t = run("instruments_down", {
        "equipment": [{"UInsID": "A", "WorkingStatus": "Not working (fault reported)"},
                      {"UInsID": "B", "WorkingStatus": "Working, no AMC"},
                      {"UInsID": "C", "WorkingStatus": "Under maintenance"}],
        "equipment_faults": [{"severity": "DOWN", "status": "OPEN"}, {"severity": "MINOR", "status": "RESOLVED"}]})
    assert t.startswith("2 of 3 instrument(s)") and "1 fault report(s) open" in t


def test_calibration_due_uses_latest_record():
    t = run("calibration_due", {"equipment_calibration": [
        {"equipment_id": "A", "done_on": D(-400), "due_on": D(-30)},
        {"equipment_id": "A", "done_on": D(-10), "due_on": D(200)},
        {"equipment_id": "B", "done_on": D(-300), "due_on": D(-1)},
        {"equipment_id": "C", "done_on": D(-300), "due_on": D(5)}]})
    assert "1 instrument(s) overdue (B)" in t and "1 due within 30 days (C)" in t


def test_recruitment_funnel_filter():
    rows = [{"advertisement_id": "A1", "status": "Received"}, {"advertisement_id": "A1", "status": "Selected"},
            {"advertisement_id": "A2", "status": "Received"}]
    t = run("recruitment_funnel", {"vacancy_applications": rows}, {"advertisement_id": "A1"})
    assert "2 application(s)" in t and "Selected: 1" in t and "Interviewed: 0" in t


def test_recruitment_drives():
    t = run("recruitment_drives", {"vacancy_advertisements": [
        {"drive_stage": "Screening", "status": "Open"}, {"drive_stage": "Closed", "status": "Closed"}]})
    assert "1 open of 2" in t and "Screening: 1" in t


def test_vacant_posts():
    t = run("vacant_posts", {"sanctioned_posts": [
        {"staff_group": "Scientific", "state": "VACANT"}, {"staff_group": "Scientific", "state": "FILLED"},
        {"staff_group": "Technical", "state": "ADVERTISED"}]})
    assert "FILLED: 1" in t and "Scientific: 1, Technical: 1" in t


def test_pms_submission_counts_defaults_to_latest_cycle():
    tables = {"appraisal_cycles": [{"id": "c1", "name": "2025", "start_date": "2025-01-01"},
                                   {"id": "c2", "name": "2026", "start_date": "2026-01-01"}],
              "pms_reports": [{"cycle_id": "c2", "status": "SUBMITTED"}, {"cycle_id": "c2", "status": "DRAFT"},
                              {"cycle_id": "c1", "status": "FINALIZED"}]}
    assert "in 2026 — 2 total" in run("pms_submission_counts", tables)
    assert "FINALIZED: 1" in run("pms_submission_counts", tables, {"cycle": "2025"})
    assert "No appraisal cycle" in run("pms_submission_counts", tables, {"cycle": "1999"})


def test_committee_action_ageing():
    t = run("committee_action_ageing", {"action_items": [
        {"deadline": D(-3), "status": "Pending"}, {"deadline": D(-45), "status": "Pending"},
        {"deadline": D(5), "status": "Pending"}, {"deadline": D(-100), "status": "Completed"}]})
    assert "3 open, 2 past deadline" in t and "0-7 days: 1" in t and "31-90 days: 1" in t


def test_helpdesk_ageing():
    t = run("helpdesk_ageing", {"tickets": [
        {"status": "Open", "created_at": D(-2) + "T10:00:00Z"}, {"status": "InProgress", "created_at": D(-120)},
        {"status": "Resolved", "created_at": D(-5)}]})
    assert "2 open ticket(s)" in t and "over 90 days: 1" in t


def test_outputs_year_on_year():
    t = run("outputs_year_on_year", {"scientific_outputs": [{"year": 2024}] * 2 + [{"year": 2025}] * 3},
            {"years": 2})
    assert "2024: 2, 2025: 3 (+50%)" in t


def test_projects_year_on_year_reads_indian_dates():
    t = run("projects_year_on_year", {"projects": [
        {"StartDate": "01.04.2024"}, {"StartDate": "2025-06-01"}, {"StartDate": "15/07/2025"}]}, {"years": 2})
    assert "2024: 1, 2025: 2 (+100%)" in t


def test_phd_and_ip_counts():
    assert "Ongoing: 2" in run("phd_by_status", {"phd_students": [{"CurrentStatus": "Ongoing"}] * 2})
    assert "Patent: 1" in run("ip_by_type", {"ip_intelligence": [{"type": "Patent", "status": "Filed"}]})
