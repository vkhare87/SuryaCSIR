import re
from datetime import date, timedelta

from answer import Answer

# Whitelisted, parameterized analytics. The router's structured branch may only invoke names
# present here — never free-form SQL. Each fn takes (params: dict, client) and returns an
# Answer. `client` is the caller's RLS-scoped Supabase client, so results are role-scoped.
# ponytail: filters run in Python after a plain select — institute-scale row counts,
# no query-builder surface to validate.


_PAGE_SIZE = 1000


_TABLE_ORDER_KEY = {
    "documents": "id",
    "projects": "ProjectID",
    "ip_intelligence": "id",
    "scientific_outputs": "id",
    "staff": "ID",
    "phd_milestones": "id",
    "mous": "id",
    "tech_transfers": "id",
    "project_staff": "id",
    "divisions": "divCode",
    # Enterprise P6 / P7 tables (20261113000006, …07).
    "metrics": "key",
    "expertise_terms": "id",
    "staff_expertise": ("staff_id", "term_id"),
    # Phase 7.2 operations functions.
    "equipment": "UInsID",
    "equipment_usage_log": "id",
    "equipment_faults": "id",
    "equipment_calibration": "id",
    "vacancy_applications": "id",
    "vacancy_advertisements": "id",
    "sanctioned_posts": "id",
    "pms_reports": "id",
    "appraisal_cycles": "id",
    "action_items": "id",
    "tickets": "id",
    "phd_students": "EnrollmentNo",
    # portal_lookup only.
    "contract_staff": "id",
    "vacancy_posts": "id",
    "cadre_strength": "sl_no",
    "committees": "id",
    "meetings": "id",
    "forms_shelf": "key",
}


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _safe_or_token(value: str) -> bool:
    return not any(ch in value for ch in (",", "(", ")", '"'))


def _rows(client, table, columns, build_query=None):
    if table not in _TABLE_ORDER_KEY:
        raise ValueError(f"Missing deterministic order key for table {table!r}")
    order_cols = _TABLE_ORDER_KEY[table]
    if isinstance(order_cols, str):
        order_cols = (order_cols,)
    q = client.table(table).select(columns)
    if table == "staff" and hasattr(q, "is_"):
        # People who left stay in the table, marked archived_on.
        inner = build_query or (lambda x: x)
        build_query = lambda x: inner(x.is_("archived_on", "null"))  # noqa: E731
    can_filter = build_query is not None and hasattr(q, "eq")
    if can_filter:
        q = build_query(q)
    if not hasattr(q, "range"):
        return q.execute().data or []
    out, page = [], 0
    while True:
        if page == 0:
            page_q = q
        else:
            page_q = client.table(table).select(columns)
            if can_filter:
                page_q = build_query(page_q)
        for col in order_cols:
            page_q = page_q.order(col)
        batch = (
            page_q.range(page * _PAGE_SIZE, (page + 1) * _PAGE_SIZE - 1)
            .execute()
            .data
            or []
        )
        out.extend(batch)
        if len(batch) < _PAGE_SIZE:
            return out
        page += 1


def _counts(rows, key):
    counts = {}
    for r in rows:
        counts[r.get(key) or "unknown"] = counts.get(r.get(key) or "unknown", 0) + 1
    return counts


def _fmt_counts(counts) -> str:
    return ", ".join(f"{k}: {v}" for k, v in sorted(counts.items())) or "none"


def _num(value) -> float:
    try:
        return float(str(value).replace(",", "").strip() or 0)
    except ValueError:
        return 0.0


def _parse_date(value):
    """CSIR-AMPRI's own HR records write dates as '28.12.1970', and project sheets
    use '28/12/1970'; ISO-only parsing silently dropped every real staff row, so
    succession risk and retirement analytics saw only seeded demo data.
    Mirrors parseDate() in src/utils/dateUtils.ts."""
    text = str(value or "").strip()
    if not text:
        return None
    try:
        return date.fromisoformat(text)
    except ValueError:
        pass
    match = re.match(r"^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$", text)
    if match:
        day, month, year = (int(g) for g in match.groups())
        try:
            return date(year, month, day)
        except ValueError:
            return None
    return None


def _add_years(d, years):
    """d shifted by whole years; Feb-29 in a non-leap target lands on Feb-28."""
    try:
        return d.replace(year=d.year + years)
    except ValueError:
        return d.replace(month=2, day=28, year=d.year + years)


def _count_documents_by_status(params, client) -> Answer:
    counts = _counts(_rows(client, "documents", "ingest_status"), "ingest_status")
    return Answer(f"Documents by ingestion status — {_fmt_counts(counts)}. "
                  "(source: documents table)", "structured", [])


def _count_projects_by_division(params, client) -> Answer:
    status = params.get("status")
    status_str = str(status).strip() if status else ""
    filt = (lambda q: q.ilike("ProjectStatus", _escape_like(status_str))) if status_str else None
    rows = _rows(client, "projects", "DivisionCode, ProjectStatus", build_query=filt)
    if status:
        rows = [r for r in rows if str(r.get("ProjectStatus", "")).lower() == str(status).lower()]
    counts = _counts(rows, "DivisionCode")
    label = f" with status '{status}'" if status else ""
    return Answer(f"Projects{label} by division — {_fmt_counts(counts)}. "
                  "(source: projects table)", "structured", [])


def _count_projects_by_status(params, client) -> Answer:
    counts = _counts(_rows(client, "projects", "ProjectStatus"), "ProjectStatus")
    return Answer(f"Projects by status — {_fmt_counts(counts)}. "
                  "(source: projects table)", "structured", [])


def _recorded(value) -> bool:
    """True when a figure was actually supplied. Utilisation comes from Finance &
    Accounts, not the projects register, so it is routinely blank — and summing
    blanks to 0 reports 'nothing was spent', which is a different and much worse
    claim than 'we do not hold this figure'."""
    return str(value or "").strip() != ""


def _project_expenditure_summary(params, client) -> Answer:
    division = params.get("division_code")
    div_str = str(division).strip() if division else ""
    filt = (lambda q: q.ilike("DivisionCode", _escape_like(div_str))) if div_str else None
    rows = _rows(client, "projects", "DivisionCode, SanctionedCost, UtilizedAmount", build_query=filt)
    if division:
        rows = [r for r in rows if str(r.get("DivisionCode", "")).lower() == str(division).lower()]
    sanctioned = sum(_num(r.get("SanctionedCost")) for r in rows)
    with_util = [r for r in rows if _recorded(r.get("UtilizedAmount"))]
    scope = f"division {division}" if division else "all divisions"

    if not with_util:
        return Answer(f"Expenditure across {len(rows)} project(s) in {scope} — "
                      f"sanctioned {sanctioned:,.0f}. Utilisation is not recorded for "
                      f"any of these projects, so no utilisation percentage can be "
                      f"reported. (source: projects table)", "structured", [])

    utilized = sum(_num(r.get("UtilizedAmount")) for r in with_util)
    util_sanctioned = sum(_num(r.get("SanctionedCost")) for r in with_util)
    pct = (utilized / util_sanctioned * 100) if util_sanctioned else 0.0
    coverage = ("" if len(with_util) == len(rows) else
                f" Utilisation is recorded for {len(with_util)} of {len(rows)} project(s); "
                f"the percentage covers only those.")
    return Answer(f"Expenditure across {len(rows)} project(s) in {scope} — "
                  f"sanctioned {sanctioned:,.0f}, utilized {utilized:,.0f} "
                  f"({pct:.1f}% utilization).{coverage} (source: projects table)",
                  "structured", [])


def _patent_pipeline_counts(params, client) -> Answer:
    rows = _rows(client, "ip_intelligence", "type, status")
    patents = [r for r in rows if r.get("type") == "Patent"]
    counts = _counts(patents, "status")
    return Answer(f"Patent pipeline — {_fmt_counts(counts)} "
                  f"(of {len(rows)} IP records overall). "
                  "(source: ip_intelligence table)", "structured", [])


def _count_publications_by_division(params, client) -> Answer:
    rows = _rows(client, "scientific_outputs", "division_code, year")
    year = params.get("year")
    if year is not None:
        rows = [r for r in rows if str(r.get("year")) == str(year)]
    counts = _counts(rows, "division_code")
    label = f" in {year}" if year is not None else ""
    return Answer(f"Publications{label} by division — {_fmt_counts(counts)}. "
                  "(source: scientific_outputs table)", "structured", [])


def _count_staff_by_division(params, client) -> Answer:
    counts = _counts(_rows(client, "staff", "Division"), "Division")
    return Answer(f"Staff by division — {_fmt_counts(counts)}. "
                  "(source: staff table)", "structured", [])


def _overdue_phd_milestones(params, client) -> Answer:
    rows = _rows(client, "phd_milestones", "milestone, due_date, completed_date")
    today = date.today()
    overdue = [r for r in rows
               if not r.get("completed_date")
               and (_parse_date(r.get("due_date")) or today) < today]
    counts = _counts(overdue, "milestone")
    return Answer(f"Overdue PhD milestones: {len(overdue)} — {_fmt_counts(counts)}. "
                  "(source: phd_milestones table)", "structured", [])


def _mou_status_summary(params, client) -> Answer:
    rows = _rows(client, "mous", "status, valid_until")
    counts = _counts(rows, "status")
    horizon = date.today() + timedelta(days=90)
    expiring = sum(1 for r in rows
                   if r.get("status") == "Active"
                   and (_parse_date(r.get("valid_until")) or horizon) < horizon)
    return Answer(f"MOUs by status — {_fmt_counts(counts)}; "
                  f"{expiring} active MOU(s) expire within 90 days. "
                  "(source: mous table)", "structured", [])


def _tech_transfer_summary(params, client) -> Answer:
    rows = _rows(client, "tech_transfers", "status, value_lakhs")
    counts = _counts(rows, "status")
    total = sum(_num(r.get("value_lakhs")) for r in rows)
    return Answer(f"Technology transfers by status — {_fmt_counts(counts)}; "
                  f"total agreement value {total:,.2f} lakhs. "
                  "(source: tech_transfers table)", "structured", [])


def _expertise_search(params, client) -> Answer:
    """Who can do X? expertise_find (20261113000006): confirmed tags first, then
    people whose projects, papers, IP or Expertise note mention it — the same
    people, in the same order, as the Expertise Finder page."""
    topic = str(params.get("topic") or "").strip()
    if not topic:
        return Answer("No topic supplied for expertise search. "
                      "(source: expertise_find)", "structured", [])
    rows = client.rpc("expertise_find", {"p_text": topic, "p_term_ids": None}).execute().data or []
    if not rows:
        return Answer(f"No staff found with expertise matching '{topic}'. "
                      "(source: expertise_find)", "structured", [])
    top = rows[:10]
    listing = "; ".join(
        f"{r.get('name') or 'Unknown'} ({r.get('designation') or '—'}, div {r.get('division') or '—'}; "
        f"{'confirmed, ' if r.get('confirmed_terms') else ''}{r.get('evidence_count') or 0} record(s), "
        f"{r.get('active_projects') or 0} running project(s)"
        f"{', overloaded' if r.get('overload') else ''}"
        f"{', retires ' + str(r['retires_on']) if r.get('retires_on') else ''})" for r in top)
    more = f" (+{len(rows) - len(top)} more)" if len(rows) > len(top) else ""
    return Answer(f"{len(rows)} staff match expertise '{topic}' — {listing}{more}. "
                  "(source: expertise_find)", "structured", [], data=top)


# Utilization variance beyond this many percentage points from expected linear burn
# flags a project (covenant-style early warning).
_BUDGET_VARIANCE_PP = 25.0


def _project_budget_variance(params, client) -> Answer:
    """Budget early-warning: for active projects, compare utilization % against the
    expected linear burn implied by elapsed time, and flag exhaustion/overrun.
    Financial analogue: loan-covenant breach monitoring."""
    threshold = _num(params.get("threshold_pp")) or _BUDGET_VARIANCE_PP
    rows = _rows(client, "projects",
                 "ProjectNo, ProjectName, ProjectStatus, StartDate, CompletioDate, "
                 "SanctionedCost, UtilizedAmount")
    today = date.today()
    flags = []
    assessable = 0
    for r in rows:
        if str(r.get("ProjectStatus", "")).lower() in ("completed", "closed"):
            continue
        sanctioned = _num(r.get("SanctionedCost"))
        if sanctioned <= 0:
            continue
        # No utilisation figure means unassessed, not on-budget. Treating blanks as
        # zero spend made every project look massively under-burnt, so the analytic
        # returned a reassuring "nothing breaches the threshold" over no data at all.
        if not _recorded(r.get("UtilizedAmount")):
            continue
        assessable += 1
        util_pct = _num(r.get("UtilizedAmount")) / sanctioned * 100
        name = r.get("ProjectNo") or r.get("ProjectName") or "unknown"
        if util_pct > 100:
            flags.append(f"{name}: OVERRUN ({util_pct:.0f}% of budget spent)")
            continue
        start, end = _parse_date(r.get("StartDate")), _parse_date(r.get("CompletioDate"))
        if start and end and end > start:
            elapsed_pct = max(0.0, min(100.0, (today - start).days / (end - start).days * 100))
            variance = util_pct - elapsed_pct
            if abs(variance) >= threshold:
                direction = "ahead of" if variance > 0 else "behind"
                flags.append(f"{name}: {util_pct:.0f}% spent vs {elapsed_pct:.0f}% time "
                             f"elapsed ({direction} burn by {abs(variance):.0f}pp)")
        elif util_pct >= 90:
            flags.append(f"{name}: near exhaustion ({util_pct:.0f}% spent, no timeline)")
    if not assessable:
        return Answer("Budget variance cannot be assessed: no active project has a "
                      "recorded utilisation figure. (source: projects table)",
                      "structured", [])
    if not flags:
        return Answer(f"No active projects breach the budget-variance threshold "
                      f"({assessable} project(s) assessed). (source: projects table)",
                      "structured", [])
    return Answer(f"{len(flags)} project(s) flagged for budget variance — "
                  f"{'; '.join(flags[:15])}"
                  f"{' …' if len(flags) > 15 else ''}. (source: projects table)",
                  "structured", [])


# CSIR superannuation age; horizon (years) for succession-risk lookahead.
_RETIREMENT_AGE = 60
_SUCCESSION_YEARS = 3


# HR records leave unknown expertise as the literal 'N/A', which is not a capability
# anyone can inherit — treat it as blank so it neither raises nor absorbs risk.
_NO_EXPERTISE = {"", "n/a", "na", "none", "-"}


def _expertise_key(row) -> str:
    """The capability a person actually carries. 'Expertise' is the specific field
    ('Radiation Shielding'); CoreArea is the broad discipline bucket ('Material
    Science', 'Group-I') that dozens share, so keying succession risk on CoreArea
    finds nothing real. Prefer Expertise, fall back to CoreArea."""
    for field in ("Expertise", "CoreArea"):
        value = str(row.get(field) or "").strip().lower()
        if value not in _NO_EXPERTISE:
            return value
    return ""


def _expertise_areas(client):
    """Each person's areas: confirmed expertise tags (20261113000006) when they
    have any, else the Expertise/CoreArea field."""
    labels = {t.get("id"): str(t.get("label") or "").strip().lower()
              for t in _rows(client, "expertise_terms", "id, label, status")
              if t.get("status") == "ACTIVE"}
    tags = {}
    for t in _rows(client, "staff_expertise", "staff_id, term_id, confirmed_at"):
        if t.get("confirmed_at") and t.get("term_id") in labels:
            tags.setdefault(t.get("staff_id"), set()).add(labels[t["term_id"]])
    return lambda r: tags.get(r.get("ID")) or ({_expertise_key(r)} - {""})


def _expertise_succession_risk(params, client) -> Answer:
    """Key-person risk: staff retiring within N years who hold an area no
    colleague remaining after them holds. Financial analogue: single point of
    failure."""
    years = int(_num(params.get("years")) or _SUCCESSION_YEARS)
    rows = _rows(client, "staff", "ID, Name, Designation, Division, DOB, CoreArea, Expertise")
    areas_of = _expertise_areas(client)
    today = date.today()
    horizon = _add_years(today, years)
    retiring, staying_areas = [], set()
    for r in rows:
        dob = _parse_date(r.get("DOB"))
        areas = areas_of(r)
        retire_on = _add_years(dob, _RETIREMENT_AGE) if dob else None
        if retire_on and retire_on < today:
            continue
        if retire_on and today <= retire_on <= horizon:
            retiring.append((r, retire_on, areas))
        else:
            staying_areas |= areas
    at_risk = [(r, retire_on, sorted(areas - staying_areas)) for r, retire_on, areas in retiring
               if areas - staying_areas]
    if not at_risk:
        return Answer(f"No unique-expertise succession risk within {years} year(s). "
                      "(source: staff table, staff_expertise)", "structured", [])
    listing = "; ".join(
        f"{r.get('Name') or 'Unknown'} ({', '.join(uncovered)}, "
        f"div {r.get('Division') or '—'}, retires {retire_on.isoformat()})"
        for r, retire_on, uncovered in sorted(at_risk, key=lambda x: x[1]))
    return Answer(f"{len(at_risk)} staff retiring within {years} year(s) hold expertise "
                  f"no colleague covers — {listing}. (source: staff table, staff_expertise)",
                  "structured", [])


def _metric(params, client) -> Answer:
    """One institute number from the metric registry (20261113000007) — the
    same metric_value the dashboard scorecard and the pack PDF read."""
    metrics = sorted(_rows(client, "metrics", "key, label, definition, unit, sort"),
                     key=lambda m: m.get("sort") or 0)
    key = str(params.get("key") or "").strip()
    known = {m.get("key"): m for m in metrics}
    if key not in known:
        listing = "; ".join(f"{m.get('key')} ({m.get('label')})" for m in metrics) or "none"
        return Answer(f"Metrics available — {listing}. (source: metrics registry)", "structured", [])
    scope = {k: params[k] for k in ("division", "year", "stage") if params.get(k)}
    value = client.rpc("metric_value", {"p_key": key, "p_scope": scope}).execute().data
    m = known[key]
    shown = "not recorded" if value is None else (
        f"{float(value):g}%" if m.get("unit") == "pct" else
        f"₹{float(value):,.0f}" if m.get("unit") == "inr" else f"{float(value):g}")
    where = f" for division {scope['division']}" if scope.get("division") else " for the institute"
    return Answer(f"{m.get('label')}{where}: {shown}. Definition: {m.get('definition')}. "
                  "(source: metric_value)", "structured", [], data={"key": key, "scope": scope, "value": value})


def _match_staff(rows, needle):
    """Substring match on Name, exact on ID — mirrors relations.ts norm() logic."""
    n = needle.strip().lower()
    return [r for r in rows
            if n in str(r.get("Name") or "").lower()
            or n == str(r.get("ID") or "").lower()]


def _profile_facts(client, staff_id):
    """staff_profile_facts (20261112000010): the person's records, matched by key.
    Runs under the caller's RLS — a person they may not see returns no rows."""
    return client.rpc("staff_profile_facts", {"p_staff_id": staff_id}).execute().data or []


def _one_person(client, name, columns, source):
    """(person, None) for exactly one match, else (None, refusal) — never guesses."""
    filt = None
    if _safe_or_token(name):
        safe = _escape_like(name)
        filt = lambda q: q.or_(f"Name.ilike.%{safe}%,ID.ilike.{safe}") if hasattr(q, "or_") else q
    matches = _match_staff(_rows(client, "staff", columns, build_query=filt), name)
    if not matches:
        return None, Answer(f"No staff member matching '{name}'. (source: {source})",
                            "structured", [])
    if len(matches) > 1:
        listing = "; ".join(
            f"{r.get('Name')} ({r.get('Designation') or '—'}, div {r.get('Division') or '—'})"
            for r in matches[:10])
        return None, Answer(f"{len(matches)} staff match '{name}' — {listing}. "
                            f"Ask again with a fuller name. (source: {source})",
                            "structured", [], data={"candidates": matches[:10]})
    return matches[0], None


_FACT_LABELS = {"PROJECT": "projects", "OUTPUT": "publications", "IP": "patents/IP",
                "TECH_TRANSFER": "technology transfers", "STUDENT": "PhD students",
                "COMMITTEE": "committees", "EQUIPMENT": "instruments"}


def _staff_profile(params, client) -> Answer:
    name = str(params.get("name") or "").strip()
    if not name:
        return Answer("No staff name supplied. (source: staff table)", "structured", [])
    r, refusal = _one_person(client, name,
                             "ID, Name, Designation, Division, CoreArea, Expertise, Email",
                             "staff table")
    if refusal:
        return refusal
    counts = _counts(_profile_facts(client, r.get("ID")), "section")
    record = ", ".join(f"{counts[k]} {v}" for k, v in _FACT_LABELS.items() if counts.get(k))
    return Answer(f"{r.get('Name')} — {r.get('Designation') or '—'}, "
                  f"division {r.get('Division') or '—'}, "
                  f"core area {r.get('CoreArea') or '—'}, "
                  f"expertise {r.get('Expertise') or '—'}, "
                  f"email {r.get('Email') or '—'}"
                  + (f". On record: {record}" if record else "")
                  + ". (source: staff table, staff_profile_facts)",
                  "structured", [], data={"staff": r, "record": counts})


def _projects_for_staff(params, client) -> Answer:
    name = str(params.get("name") or "").strip()
    if not name:
        return Answer("No staff name supplied. (source: staff, projects tables)",
                      "structured", [])
    person, refusal = _one_person(client, name, "ID, Name, Designation, Division", "staff table")
    if refusal:
        return refusal
    projects = [f for f in _profile_facts(client, person.get("ID")) if f.get("section") == "PROJECT"]
    row = lambda f: {"ProjectID": f.get("record_id"), "ProjectName": f.get("title"), "role": f.get("role")}
    led = [row(f) for f in projects if f.get("role") == "PI"]
    member = [row(f) for f in projects if f.get("role") != "PI"]
    data = {"staff_name": person.get("Name"), "leads": led[:10], "member_of": member[:10]}
    if not projects:
        return Answer(f"{person.get('Name')} has no recorded projects. "
                      "(source: staff_profile_facts)", "structured", [], data=data)
    fmt = lambda p: f"{p['ProjectID']} {p['ProjectName'] or ''}".strip()
    parts = []
    if led:
        parts.append(f"leads {len(led)}: " + "; ".join(fmt(p) for p in led[:10]))
    if member:
        parts.append(f"on {len(member)} more: " + "; ".join(
            f"{fmt(p)} ({p['role']})" for p in member[:10]))
    return Answer(f"{person.get('Name')} — " + ". ".join(parts) +
                  ". (source: staff_profile_facts)", "structured", [], data=data)


def _division_summary(params, client) -> Answer:
    code = str(params.get("division_code") or "").strip()
    if not code:
        return Answer("No division code supplied. (source: divisions table)",
                      "structured", [])
    divisions = _rows(
        client,
        "divisions",
        "divCode, divName, divHoD, divCurrentStrength, divSanctionedstrength",
        build_query=lambda q: q.ilike("divCode", _escape_like(code)),
    )
    div = next((d for d in divisions
                if str(d.get("divCode") or "").lower() == code.lower()), None)
    if div is None:
        return Answer(f"No division with code '{code}'. (source: divisions table)",
                      "structured", [])
    dc = str(div.get("divCode"))
    staff_count = sum(1 for r in _rows(client, "staff", "Division", build_query=lambda q: q.eq("Division", dc))
                      if str(r.get("Division") or "") == dc)
    proj_rows = [r for r in _rows(client, "projects", "DivisionCode, ProjectStatus", build_query=lambda q: q.eq("DivisionCode", dc))
                 if str(r.get("DivisionCode") or "") == dc]
    status_counts = _counts(proj_rows, "ProjectStatus")
    return Answer(f"{div.get('divName')} ({dc}) — HoD {div.get('divHoD') or '—'}, "
                  f"strength {div.get('divCurrentStrength')}/{div.get('divSanctionedstrength')} "
                  f"(current/sanctioned), staff on record: {staff_count}, "
                  f"projects by status: {_fmt_counts(status_counts)}. "
                  "(source: divisions, staff, projects tables)", "structured", [],
                  data={"division": div, "staff_count": staff_count,
                        "projects_by_status": status_counts})


def _project_team(params, client) -> Answer:
    no = str(params.get("project_no") or "").strip()
    name = str(params.get("project_name") or "").strip().lower()
    if not no and not name:
        return Answer("No project number or name supplied. (source: projects table)",
                      "structured", [])
    proj_filt = (
        (lambda q: q.ilike("ProjectNo", _escape_like(no)))
        if no
        else (lambda q: q.ilike("ProjectName", f"%{_escape_like(name)}%"))
    )
    projects = _rows(
        client,
        "projects",
        "ProjectNo, ProjectName, ProjectStatus, PrincipalInvestigator, pi_staff_id",
        build_query=proj_filt,
    )
    if no:
        proj = next((p for p in projects
                     if str(p.get("ProjectNo") or "").lower() == no.lower()), None)
    else:
        proj = next((p for p in projects
                     if name in str(p.get("ProjectName") or "").lower()), None)
    if proj is None:
        return Answer(f"No project matching '{no or params.get('project_name')}'. "
                      "(source: projects table)", "structured", [])
    pi_sid = str(proj.get("pi_staff_id") or "").strip()
    pi_raw = str(proj.get("PrincipalInvestigator") or "").strip()
    pi_lookup = pi_sid or pi_raw
    pi_filt = None
    if pi_lookup and _safe_or_token(pi_lookup):
        safe = _escape_like(pi_lookup)
        pi_filt = lambda q: q.or_(f"Name.ilike.%{safe}%,ID.eq.{pi_lookup}") if hasattr(q, "or_") else q
    pi_matches = _match_staff(_rows(client, "staff", "ID, Name", build_query=pi_filt), pi_lookup) if pi_lookup else []
    pi_name = pi_matches[0].get("Name") if pi_matches else (pi_raw or "—")
    pno = str(proj.get("ProjectNo"))
    team = [str(r.get("StaffName"))
            for r in _rows(client, "project_staff", "ProjectNo, StaffName", build_query=lambda q: q.eq("ProjectNo", pno))
            if str(r.get("ProjectNo")) == pno]
    team_str = "; ".join(team) if team else "none recorded"
    return Answer(f"{proj.get('ProjectNo')} {proj.get('ProjectName') or ''} "
                  f"[{proj.get('ProjectStatus') or '—'}] — PI: {pi_name}; "
                  f"team: {team_str}. (source: projects, project_staff tables)",
                  "structured", [],
                  data={"project": proj, "pi": pi_name, "team": team})


# ── Phase 7.2: operations functions (equipment, recruitment, PMS, committees, helpdesk, trends) ──

def _int_param(params, key, default, lo, hi):
    try:
        v = int(params.get(key, default))
    except (TypeError, ValueError):
        v = default
    return max(lo, min(hi, v))


def _equipment_utilisation(params, client) -> Answer:
    days = _int_param(params, "days", 90, 1, 730)
    since = date.today() - timedelta(days=days)
    rows = [r for r in _rows(client, "equipment_usage_log", "equipment_id, used_on, hours")
            if (_parse_date(r.get("used_on")) or date.min) >= since]
    hours = {}
    for r in rows:
        hours[r.get("equipment_id") or "unknown"] = hours.get(r.get("equipment_id") or "unknown", 0.0) + _num(r.get("hours"))
    top = sorted(hours.items(), key=lambda kv: -kv[1])[:10]
    listed = ", ".join(f"{k}: {v:,.1f} h" for k, v in top) or "none"
    return Answer(f"Instrument use in the last {days} days — {sum(hours.values()):,.1f} hours on "
                  f"{len(hours)} instrument(s). Most used: {listed}. (source: equipment_usage_log table)",
                  "structured", [], data={"days": days, "hours": hours})


def _amc_horizon(params, client) -> Answer:
    days = _int_param(params, "days", 90, 1, 730)
    today = date.today()
    horizon = today + timedelta(days=days)
    rows = _rows(client, "equipment", "UInsID, Name, amc_end_date")
    lapsed = [r for r in rows if (_parse_date(r.get("amc_end_date")) or horizon) < today]
    due = [r for r in rows if today <= (_parse_date(r.get("amc_end_date")) or date.max) <= horizon]
    due.sort(key=lambda r: _parse_date(r.get("amc_end_date")))
    listed = ", ".join(f"{r.get('UInsID')} ({r.get('amc_end_date')})" for r in due[:10]) or "none"
    return Answer(f"AMC: {len(due)} instrument(s) end within {days} days ({listed}); "
                  f"{len(lapsed)} already lapsed. (source: equipment table)", "structured", [])


def _instruments_down(params, client) -> Answer:
    rows = _rows(client, "equipment", "UInsID, WorkingStatus")
    down = [r for r in rows if re.match(r"^not\b|returned to stores", str(r.get("WorkingStatus") or "").strip().lower())
            or "maintenance" in str(r.get("WorkingStatus") or "").lower()]
    faults = [r for r in _rows(client, "equipment_faults", "equipment_id, severity, status")
              if r.get("status") != "RESOLVED"]
    return Answer(f"{len(down)} of {len(rows)} instrument(s) are not working or under maintenance; "
                  f"{len(faults)} fault report(s) open — {_fmt_counts(_counts(faults, 'severity'))}. "
                  "(source: equipment, equipment_faults tables)", "structured", [])


def _calibration_due(params, client) -> Answer:
    days = _int_param(params, "days", 30, 1, 365)
    today = date.today()
    latest = {}
    for r in _rows(client, "equipment_calibration", "equipment_id, done_on, due_on"):
        k = r.get("equipment_id")
        if k not in latest or str(r.get("done_on")) > str(latest[k].get("done_on")):
            latest[k] = r
    overdue = [k for k, r in latest.items() if (_parse_date(r.get("due_on")) or date.max) < today]
    due = [k for k, r in latest.items() if today <= (_parse_date(r.get("due_on")) or date.max) <= today + timedelta(days=days)]
    return Answer(f"Calibration: {len(overdue)} instrument(s) overdue ({', '.join(sorted(overdue)) or 'none'}); "
                  f"{len(due)} due within {days} days ({', '.join(sorted(due)) or 'none'}). "
                  "(source: equipment_calibration table)", "structured", [])


_FUNNEL = ("Received", "Shortlisted", "Interviewed", "Selected", "Rejected")


def _recruitment_funnel(params, client) -> Answer:
    advt = str(params.get("advertisement_id") or "").strip()
    rows = _rows(client, "vacancy_applications", "advertisement_id, status")
    if advt:
        rows = [r for r in rows if str(r.get("advertisement_id")) == advt]
    c = _counts(rows, "status")
    steps = ", ".join(f"{k}: {c.get(k, 0)}" for k in _FUNNEL)
    scope = f"advertisement {advt}" if advt else "all advertisements"
    return Answer(f"Recruitment funnel for {scope} — {len(rows)} application(s); {steps}. "
                  "(source: vacancy_applications table)", "structured", [], data={"counts": c})


def _recruitment_drives(params, client) -> Answer:
    rows = _rows(client, "vacancy_advertisements", "drive_stage, staff_category, status")
    open_rows = [r for r in rows if r.get("status") not in ("Closed", "Cancelled")]
    return Answer(f"Recruitment drives — {len(open_rows)} open of {len(rows)}; open drives by stage: "
                  f"{_fmt_counts(_counts(open_rows, 'drive_stage'))}. (source: vacancy_advertisements table)",
                  "structured", [])


def _vacant_posts(params, client) -> Answer:
    rows = _rows(client, "sanctioned_posts", "staff_group, state")
    if not rows:  # the post-by-post register is not filled in; the cadre totals are
        return _portal_lookup({"table": "cadre_strength", "sum": "vacant", "group_by": "section"}, client)
    vacant = [r for r in rows if r.get("state") in ("VACANT", "ADVERTISED")]
    return Answer(f"Sanctioned posts — {_fmt_counts(_counts(rows, 'state'))}. Vacant or advertised by group: "
                  f"{_fmt_counts(_counts(vacant, 'staff_group'))}. (source: sanctioned_posts table)", "structured", [])


def _pms_submission_counts(params, client) -> Answer:
    cycles = _rows(client, "appraisal_cycles", "id, name, start_date")
    want = str(params.get("cycle") or "").strip().lower()
    if want:
        cycles = [c for c in cycles if want in str(c.get("name") or "").lower()]
    else:
        cycles = sorted(cycles, key=lambda c: str(c.get("start_date") or ""))[-1:]
    if not cycles:
        return Answer("No appraisal cycle matches. (source: appraisal_cycles table)", "structured", [])
    ids = {c.get("id") for c in cycles}
    rows = [r for r in _rows(client, "pms_reports", "cycle_id, status") if r.get("cycle_id") in ids]
    names = ", ".join(str(c.get("name")) for c in cycles)
    return Answer(f"PMS reports in {names} — {len(rows)} total; {_fmt_counts(_counts(rows, 'status'))}. "
                  "(source: pms_reports table)", "structured", [])


def _age_buckets(days_list):
    b = {"0-7 days": 0, "8-30 days": 0, "31-90 days": 0, "over 90 days": 0}
    for d in days_list:
        key = "0-7 days" if d <= 7 else "8-30 days" if d <= 30 else "31-90 days" if d <= 90 else "over 90 days"
        b[key] += 1
    return ", ".join(f"{k}: {v}" for k, v in b.items())


def _committee_action_ageing(params, client) -> Answer:
    today = date.today()
    rows = [r for r in _rows(client, "action_items", "deadline, status")
            if str(r.get("status") or "").lower() not in ("completed", "done", "cancelled")]
    late = [(today - d).days for d in (_parse_date(r.get("deadline")) for r in rows) if d and d < today]
    return Answer(f"Committee action items — {len(rows)} open, {len(late)} past deadline. Past deadline by "
                  f"days late: {_age_buckets(late)}. (source: action_items table)", "structured", [])


def _helpdesk_ageing(params, client) -> Answer:
    today = date.today()
    rows = [r for r in _rows(client, "tickets", "status, created_at")
            if r.get("status") not in ("Resolved", "Closed")]
    ages = [(today - d).days for d in (_parse_date(str(r.get("created_at") or "")[:10]) for r in rows) if d]
    return Answer(f"Helpdesk — {len(rows)} open ticket(s); by age: {_age_buckets(ages)}. "
                  "(source: tickets table)", "structured", [])


def _yoy(counts, years):
    parts = []
    for y in years:
        n, prev = counts.get(y, 0), counts.get(y - 1, 0)
        change = f" ({(n - prev) / prev * 100:+.0f}%)" if prev else ""
        parts.append(f"{y}: {n}{change}")
    return ", ".join(parts)


def _outputs_year_on_year(params, client) -> Answer:
    n = _int_param(params, "years", 5, 2, 15)
    counts = {}
    for r in _rows(client, "scientific_outputs", "year"):
        try:
            counts[int(r.get("year"))] = counts.get(int(r.get("year")), 0) + 1
        except (TypeError, ValueError):
            continue
    if not counts:
        return Answer("No publications are recorded. (source: scientific_outputs table)", "structured", [])
    last = max(counts)
    return Answer(f"Publications year on year — {_yoy(counts, range(last - n + 1, last + 1))}. "
                  "(source: scientific_outputs table)", "structured", [], data={"counts": counts})


def _projects_year_on_year(params, client) -> Answer:
    n = _int_param(params, "years", 5, 2, 15)
    counts = {}
    for r in _rows(client, "projects", "StartDate"):
        d = _parse_date(r.get("StartDate"))
        if d:
            counts[d.year] = counts.get(d.year, 0) + 1
    if not counts:
        return Answer("No project start dates are recorded. (source: projects table)", "structured", [])
    last = max(counts)
    return Answer(f"Projects started year on year — {_yoy(counts, range(last - n + 1, last + 1))}. "
                  "(source: projects table)", "structured", [], data={"counts": counts})


def _phd_by_status(params, client) -> Answer:
    rows = _rows(client, "phd_students", "CurrentStatus")
    return Answer(f"PhD students — {len(rows)} total; {_fmt_counts(_counts(rows, 'CurrentStatus'))}. "
                  "(source: phd_students table)", "structured", [])


def _ip_by_type(params, client) -> Answer:
    rows = _rows(client, "ip_intelligence", "type, status")
    return Answer(f"IP records by type — {_fmt_counts(_counts(rows, 'type'))}. "
                  "(source: ip_intelligence table)", "structured", [])


# --- portal_lookup: one general count / list / total over the portal's own tables ---
# The only tables and columns it can touch. To open a new table to Ask SURYA, add an entry
# here and its key in _TABLE_ORDER_KEY. Never list a birth date, category, gender, pay,
# contact or mark column: whatever is here can be shown to anyone whose RLS returns the row.
#   everyone: True when the read policy returns the same rows to every verified login.
#   current:  (hidden columns, row -> bool) keeps only what the portal pages show as current.
PORTAL = {
    "staff": {"label": "Regular staff", "about": "permanent staff in service",
              "columns": ("Name", "Designation", "Group", "Division", "CoreArea", "Expertise",
                          "HighestQualification", "doj_date")},
    "contract_staff": {"label": "Contract staff",
                       "about": "people supplied by a contractor, never in 'staff'; service is like Security, Cleaning or "
                                "Outsourced; 'X division' or 'X group' is Division, unit is a part of a division",
                       "columns": ("Name", "Designation", "Division", "service", "contractor", "unit",
                                   "joined_on", "ends_on"),
                       "current": ((), lambda r: not r.get("ends_on") or r["ends_on"] >= date.today().isoformat())},
    "project_staff": {"label": "Project staff", "about": "people hired on projects",
                      "columns": ("StaffName", "Designation", "ProjectNo", "PIName", "DivisionCode",
                                  "joined_on", "project_ends_on"),
                      "current": (("archived_on",), lambda r: not r.get("archived_on"))},
    "projects": {"label": "Projects", "about": "ProjectStatus is Active or Completed",
                 "columns": ("ProjectNo", "ProjectName", "FundType", "SponsorerName", "ProjectCategory",
                             "ProjectStatus", "PrincipalInvestigator", "DivisionCode", "start_date", "end_date",
                             "sanctioned_cost"),
                 "sums": ("sanctioned_cost",)},
    "divisions": {"label": "Divisions", "about": "", "everyone": True,
                  "columns": ("divCode", "divName", "divHoD", "divStatus")},
    "equipment": {"label": "Instruments",
                  "about": "WorkingStatus is free text: use '^working' for working, 'not working' for down",
                  "columns": ("UInsID", "Name", "Division", "Location", "WorkingStatus", "manufacturer",
                              "OperatorName", "IndenterName", "amc_end_date")},
    "phd_students": {"label": "PhD students", "about": "CurrentStatus is free text",
                     "columns": ("StudentName", "Specialization", "SupervisorName", "CoSupervisorName",
                                 "CurrentStatus", "ThesisTitle", "DivisionCode")},
    "scientific_outputs": {"label": "Publications", "about": "", "everyone": True,
                           "columns": ("title", "authors", "journal", "year", "doi", "impact_factor",
                                       "division_code")},
    "ip_intelligence": {"label": "IP records", "about": "patents, copyrights, designs", "everyone": True,
                        "columns": ("title", "type", "status", "filing_date", "grant_date", "inventors",
                                    "division_code")},
    "mous": {"label": "MOUs", "about": "", "everyone": True,
             "columns": ("partner_name", "partner_type", "purpose", "signed_date", "valid_until", "status",
                         "division_code")},
    "tech_transfers": {"label": "Technology transfers", "about": "", "everyone": True,
                       "columns": ("technology_title", "licensee", "agreement_type", "agreement_date",
                                   "value_lakhs", "status", "division_code"),
                       "sums": ("value_lakhs",)},
    "vacancy_advertisements": {"label": "Recruitment adverts", "about": "status is Open, Published or Closed",
                               "everyone": True,
                               "columns": ("advt_no", "title", "status", "drive_stage", "staff_category",
                                           "issue_date", "closing_date")},
    "vacancy_posts": {"label": "Advertised post lines",
                      "about": "posts in job adverts; status is Open, Closed or Cancelled; one line can hold many "
                               "positions, so sum no_of_positions",
                      "everyone": True,
                      "columns": ("designation", "discipline", "pay_level", "status", "no_of_positions"),
                      "sums": ("no_of_positions",)},
    "cadre_strength": {"label": "Cadre posts",
                       "about": "sanctioned, filled and vacant numbers for each regular post, such as 'Scientist C'; use sum; "
                                "section is Scientific, Technical, Administrative or Common cadre",
                       "columns": ("section", "post", "sanctioned", "filled", "vacant"),
                       "sums": ("sanctioned", "filled", "vacant")},
    "committees": {"label": "Committees", "about": "",
                   "columns": ("name", "committee_type", "mandate", "status", "formed_date")},
    "meetings": {"label": "Committee meetings", "about": "",
                 "columns": ("title", "meeting_date", "venue", "status")},
    "forms_shelf": {"label": "Forms", "about": "", "everyone": True,
                    "columns": ("title", "category", "description", "owner_desk")},
}
PORTAL_LIST_MAX = 25
PORTAL_GROUP_MAX = 30
PORTAL_HINT_MAX = 12
_DIVISION_COLUMNS = ("Division", "DivisionCode", "division_code")


def _portal_catalog_line() -> str:
    tables = "; ".join(f"{name}({', '.join(t['columns'])})" + (f" [{t['about']}]" if t["about"] else "")
                       for name, t in PORTAL.items())
    return ("Count, list or total the rows of ONE portal table. Use it when no function above fits exactly. "
            "Params: 'table' (required); 'filters' {column: text}, where a value means 'contains', '^x' starts with, "
            "'!x' does not contain, '>x' or '<x' compares a number or an ISO date, and a year such as '2027' matches "
            "a date in that year; 'group_by' [columns]; 'sum' one number column; 'show' 'count' or 'list' (use "
            "'list' for who / which / names); 'sort_by' one column, highest first. A division may be given by "
            f"code or by name. Use only these tables and columns: {tables}.")


def _words(value) -> str:
    if isinstance(value, (list, tuple)):
        value = ", ".join(str(v) for v in value)
    return " ".join(re.findall(r"\w+", str(value if value is not None else "").lower()))


def _has_words(cell, needle) -> bool:
    """needle starts at a word of cell. A short last word must match whole, so
    'DAC I' does not count 'DAC III' and 'Scientist C' does not count 'Scientist Chief'."""
    end = " " if len(needle.split()[-1]) <= 2 else ""
    return f" {needle}{end}" in f" {_words(cell)} "


def _beyond(cell, op, limit) -> bool:
    if cell is None or cell == "":
        return False
    if isinstance(cell, (int, float)):
        a, b = float(cell), float(limit.replace(",", ""))
    else:
        a, b = (d.isoformat() if (d := _parse_date(v)) else str(v) for v in (cell, limit))
    return a > b if op == ">" else a < b


def _portal_filter(client, column, value):
    """(row test, words for the answer) for one filter."""
    text = str(value).strip()
    op, needle = (text[0], text[1:].strip()) if text[:1] in ("^", "!", ">", "<") else ("", text)
    words = _words(needle)
    if not words or isinstance(value, (dict, list)):
        raise ValueError(f"Unusable filter on {column}")
    if op in (">", "<"):
        return (lambda r: _beyond(r.get(column), op, needle),
                f"{column} is {'more' if op == '>' else 'less'} than {needle}")
    if column in _DIVISION_COLUMNS and not op:
        divs = _rows(client, "divisions", "divCode, divName")
        codes = ([d["divCode"] for d in divs if _words(d.get("divCode")) == words]
                 or [d["divCode"] for d in divs if _has_words(d.get("divName"), words)])
        if codes:
            return lambda r: r.get(column) in codes, f"{column} is {' or '.join(codes)}"
    if op == "^":
        return lambda r: f"{_words(r.get(column))} ".startswith(words), f"{column} starts with '{needle}'"
    if op == "!":
        return lambda r: not _has_words(r.get(column), words), f"{column} does not contain '{needle}'"
    return lambda r: _has_words(r.get(column), words), f"{column} contains '{needle}'"


def _portal_cell(value) -> str:
    return ", ".join(str(v) for v in value) if isinstance(value, (list, tuple)) else str(value)


def _portal_lookup(params, client) -> Answer:
    """Anything off the PORTAL list raises, so the caller searches the documents
    instead. A filter is never dropped in silence: that would be a wrong number."""
    name = params.get("table")
    if not isinstance(name, str) or name not in PORTAL:
        raise ValueError(f"Table not open to lookup: {name!r}")
    t = PORTAL[name]
    columns = t["columns"]

    def known(column, allowed=columns):
        if column not in allowed:
            raise ValueError(f"Column not open to lookup: {name}.{column}")
        return column

    filters = params.get("filters") or {}
    if not isinstance(filters, dict):
        raise ValueError("filters must be an object")
    group = params.get("group_by") or []
    group = [known(c) for c in ([group] if isinstance(group, str) else group)]
    total = known(params["sum"], t.get("sums", ())) if params.get("sum") else None
    sort_by = known(params["sort_by"]) if params.get("sort_by") else None

    hidden, is_current = t.get("current", ((), lambda _r: True))
    # ponytail: whole table then filter in Python, like the rest of this file; push the
    # filters into the query if a table here grows past a few thousand rows.
    rows = [r for r in _rows(client, name, ", ".join(columns + hidden)) if is_current(r)]
    if not rows:
        return Answer(f"No {t['label'].lower()} are recorded in the portal that your login can open. "
                      f"(source: {name} table)", "structured", [], data={"table": name, "rows": 0})
    said, hint = [], ""
    for column, value in filters.items():
        known(column)
        if value is None or value == "":
            continue
        test, words = _portal_filter(client, column, value)
        before, rows = rows, [r for r in rows if test(r)]
        recorded = sorted({_portal_cell(r[column]) for r in before if r.get(column) not in (None, "", [])})
        if before and not rows and len(recorded) <= PORTAL_HINT_MAX:
            hint = (f"Recorded {column}: {', '.join(recorded)}." if recorded
                    else f"{column} is not filled in for these records.")
        # Name what a loose match caught, so "working" that also caught "Not working" shows.
        caught = sorted({_portal_cell(r.get(column)) for r in rows})
        if " contains " in words and "not contain" not in words and 1 < len(caught) <= 5:
            words += f" (matched: {', '.join(caught)})"
        said.append(words)

    size = lambda rs: sum(_num(r.get(total)) for r in rs) if total else len(rs)  # noqa: E731
    head = t["label"] + (f" where {' and '.join(said)}" if said else "")
    lines = [f"{head}: {len(rows)}{' line(s)' if total else ''}."
             + (f" The total {total} {size(rows):,.10g}." if total else "")]
    if hint:
        lines.append(hint)
    if group and rows:
        groups = {}
        for r in rows:
            groups.setdefault(" / ".join(_portal_cell(r.get(c) or "not recorded") for c in group), []).append(r)
        ranked = sorted(groups.items(), key=lambda g: (-size(g[1]), g[0]))
        lines.append(f"By {', '.join(group)}:")
        lines += [f"- {k}: {size(rs):.10g}" for k, rs in ranked[:PORTAL_GROUP_MAX]]
        if len(ranked) > PORTAL_GROUP_MAX:
            lines.append(f"and {len(ranked) - PORTAL_GROUP_MAX} more groups.")
    if rows and (params.get("show") == "list" or sort_by):
        if sort_by:
            blank = [r for r in rows if r.get(sort_by) in (None, "")]
            rows = sorted((r for r in rows if r.get(sort_by) not in (None, "")),
                          key=lambda r: r[sort_by], reverse=True) + blank
        # A bare "42 · 15 · 27" says nothing, so amounts carry their column name.
        shown = lambda c, v: f"{c} {_num(v):,.10g}" if c in t.get("sums", ()) else _portal_cell(v)  # noqa: E731
        lines += ["- " + " · ".join(shown(c, r[c]) for c in columns if r.get(c) not in (None, "", []))
                  for r in rows[:PORTAL_LIST_MAX]]
        if len(rows) > PORTAL_LIST_MAX:
            lines.append(f"The first {PORTAL_LIST_MAX} of {len(rows)} are shown.")
    if not t.get("everyone") and not _sees_all(client):
        lines.append("Only records that your login can open are counted.")
    lines.append(f"(source: {name} table)")
    return Answer("\n".join(lines), "structured", [], data={"table": name, "rows": len(rows)})


def _sees_all(client) -> bool:
    """False on any doubt: a needless note is harmless, a partial count sold as the total is not."""
    try:
        return client.rpc("caller_sees_all_personnel", {}).execute().data is True
    except Exception:
        return False


ANALYTICS = {
    "count_documents_by_status": _count_documents_by_status,
    "count_projects_by_division": _count_projects_by_division,
    "count_projects_by_status": _count_projects_by_status,
    "project_expenditure_summary": _project_expenditure_summary,
    "patent_pipeline_counts": _patent_pipeline_counts,
    "count_publications_by_division": _count_publications_by_division,
    "count_staff_by_division": _count_staff_by_division,
    "overdue_phd_milestones": _overdue_phd_milestones,
    "mou_status_summary": _mou_status_summary,
    "tech_transfer_summary": _tech_transfer_summary,
    "expertise_search": _expertise_search,
    "metric": _metric,
    "project_budget_variance": _project_budget_variance,
    "expertise_succession_risk": _expertise_succession_risk,
    "staff_profile": _staff_profile,
    "projects_for_staff": _projects_for_staff,
    "division_summary": _division_summary,
    "project_team": _project_team,
    "equipment_utilisation": _equipment_utilisation,
    "amc_horizon": _amc_horizon,
    "instruments_down": _instruments_down,
    "calibration_due": _calibration_due,
    "recruitment_funnel": _recruitment_funnel,
    "recruitment_drives": _recruitment_drives,
    "vacant_posts": _vacant_posts,
    "pms_submission_counts": _pms_submission_counts,
    "committee_action_ageing": _committee_action_ageing,
    "helpdesk_ageing": _helpdesk_ageing,
    "outputs_year_on_year": _outputs_year_on_year,
    "projects_year_on_year": _projects_year_on_year,
    "phd_by_status": _phd_by_status,
    "ip_by_type": _ip_by_type,
    "portal_lookup": _portal_lookup,
}

# One-line descriptions shown to the router LLM. Keys must mirror ANALYTICS
# (enforced by test_analytics), keeping prompt and whitelist in lockstep.
CATALOG = {
    "count_documents_by_status": "Count institute documents grouped by ingestion status.",
    "count_projects_by_division": "Count projects per division; optional param 'status' filters by project status.",
    "count_projects_by_status": "Count projects grouped by status (Ongoing, Completed, ...).",
    "project_expenditure_summary": "Total sanctioned vs utilized project funds and utilization %; optional param 'division_code'.",
    "patent_pipeline_counts": "Patent counts by pipeline stage (Filed, Published, Granted).",
    "count_publications_by_division": "Count research publications per division; optional param 'year'.",
    "count_staff_by_division": "Count staff members per division.",
    "overdue_phd_milestones": "Count PhD scholar milestones past their due date and not completed, by milestone type.",
    "mou_status_summary": "MOU counts by status plus active MOUs expiring within 90 days.",
    "tech_transfer_summary": "Technology-transfer counts by status and total agreement value in lakhs.",
    "metric": "One institute number from the metric registry (headcount, posts, active projects, sanctioned value, utilisation, overdue reports and reviews, publications, patents, PhD students); param 'key' (omit to list metrics), optional 'division', 'year', 'stage'. Same number as the dashboard.",
    "expertise_search": "Find in-house staff with expertise in a topic; required param 'topic' (free text). Answers 'who has worked on X'.",
    "project_budget_variance": "Flag active projects whose spend deviates from expected burn or nears exhaustion/overrun; optional param 'threshold_pp'.",
    "expertise_succession_risk": "List staff retiring within N years whose expertise no colleague covers; optional param 'years'.",
    "staff_profile": "Profile of one named staff member — designation, division, core area, expertise, email; required param 'name'. Answers 'who is X'.",
    "projects_for_staff": "Projects a named staff member leads (as PI) or works on as team member; required param 'name'. Answers 'what is X working on'.",
    "division_summary": "One division's summary — head of division, current/sanctioned strength, staff count, project counts by status; required param 'division_code'.",
    "project_team": "PI and team members of one project; param 'project_no' (exact) or 'project_name' (fragment). Answers 'who works on project X'.",
    "equipment_utilisation": "Hours each instrument was used, most used first; optional param 'days' (default 90).",
    "amc_horizon": "Instruments whose AMC (maintenance contract) ends soon or has lapsed; optional param 'days' (default 90).",
    "instruments_down": "How many instruments are not working or under maintenance, and open fault reports by severity.",
    "calibration_due": "Instruments with calibration overdue or due soon; optional param 'days' (default 30).",
    "recruitment_funnel": "Job applications by stage (received, shortlisted, interviewed, selected, rejected); optional param 'advertisement_id'.",
    "recruitment_drives": "Open recruitment drives by stage (advertised, screening, interviews ...).",
    "vacant_posts": "Vacant sanctioned posts by staff group, for the whole institute. Not for posts in job adverts, one staff group or one named post.",
    "pms_submission_counts": "PMS appraisal reports by status for one cycle; optional param 'cycle' (name fragment, default latest).",
    "committee_action_ageing": "Open committee action items and how many days past deadline they are.",
    "helpdesk_ageing": "Open helpdesk tickets grouped by age in days.",
    "outputs_year_on_year": "Publications per year with change from the year before; optional param 'years' (default 5).",
    "projects_year_on_year": "Projects started per year with change from the year before; optional param 'years' (default 5).",
    "phd_by_status": "PhD students by current status (ongoing, submitted, awarded ...).",
    "ip_by_type": "IP records (patents, copyrights, designs ...) counted by type.",
    "portal_lookup": _portal_catalog_line(),
}


# Functions whose number is the same for every caller: they count tables whose
# read policy is `true`. Every other function counts through RLS, so for a
# Scientist it would be a total of only the rows they may see — a wrong number.
# The scope guard serves only these under a 'totals' verdict (rag/scope.py).
AGGREGATE = frozenset({
    "patent_pipeline_counts",
    "count_publications_by_division",
    "mou_status_summary",
    "tech_transfer_summary",
})


def run_analytics(name: str, params, client) -> Answer:
    fn = ANALYTICS.get(name)
    if fn is None:
        raise ValueError(f"Not a whitelisted analytics function: {name}")
    return fn(params, client)
