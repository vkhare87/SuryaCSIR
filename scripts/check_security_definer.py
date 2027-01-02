#!/usr/bin/env python3
"""Fail if a SECURITY DEFINER function has no authorization check, or does
not pin its search_path.

Why this exists
---------------
SECURITY DEFINER runs as the function owner, so RLS does not apply. That
makes every such function an authorization boundary in its own right.

On 2026-07-25 an audit found `helpdesk_update_status`, `helpdesk_assign_ticket`
and `helpdesk_create_ticket` shipped with no check at all and a client-supplied
actor id — any authenticated user could drive any ticket and forge the audit
trail — while `helpdesk_add_response`, in the same migration file, had exactly
the right check. Nothing caught it: the app's 588 tests cover TypeScript, and
the bug was SQL.

This is a lint, not a proof. It cannot tell a correct check from a wrong one.
It only makes the *absence* of one impossible to introduce silently, which is
the failure mode that actually happened.

A marker only counts in code: comments are stripped first, and a bare
"is anyone logged in" test (`auth.uid() IS [NOT] NULL`) is not a check.

search_path: a definer function without `SET search_path` resolves names
through the caller's path. The pin may come from the CREATE header or from a
later `ALTER FUNCTION ... SET search_path`; a later CREATE OR REPLACE without
one resets it, exactly as Postgres does.

Usage:  python3 scripts/check_security_definer.py
Exit:   0 clean, 1 unguarded or unpinned function found.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

MIGRATIONS = Path(__file__).resolve().parent.parent / "supabase" / "migrations"

# Any of these appearing in a function body counts as "consults the caller".
AUTHZ_MARKERS = (
    "auth.uid()",
    "auth.jwt()",
    "auth.role()",
    "user_has_role",
    "caller_is_",
    "caller_has_role",
    "caller_sees_",
    "pms_is_admin",
    "pms_is_evaluation_committee_member",
    "pms_is_grievance_member",
    "pms_caller_track",
    "proposals_caller_",
    "proposal_caller_may_act",
    "project_change_caller_may_act",
    "project_leave_caller_heads",
)

# Functions that legitimately need no caller check. Every entry states why —
# an exemption without a reason is how the original bug would come back.
EXEMPT: dict[str, str] = {
    "role_real_holders": "internal helper of duty_holders and admin_role_cover; EXECUTE revoked (20270102000001)",
    "step_parties": "internal helper of duty_holders; EXECUTE revoked (20270102000001)",
    "duty_holders": "internal helper: who gets the work of a role; EXECUTE revoked (20270102000001)",
    "agenda_can_edit": "answers only through committee_can_run(), the one rule for who runs a committee",
    # Trigger functions: fire on a write the caller was already authorized to
    # make. The gate is the RLS policy on the table, not the trigger.
    "pms_set_updated_at": "trigger; sets updated_at on an already-authorized write",
    "calendar_events_set_updated_at": "trigger; same",
    "set_updated_at": "trigger; same",
    "platform_audit_row": (
        "trigger on feature_controls / feature_grants / user_roles / csir_rules; appends "
        "the change to platform_audit_log for a write already gated by those tables' RLS. "
        "EXECUTE revoked (20261202000001)"
    ),
    "handle_new_auth_user": (
        "trigger on auth.users INSERT; runs during signup when there is no "
        "caller yet. Grants only 'DefaultUser', the lowest role."
    ),
    # Pure caller-identity resolvers. They *are* the auth primitives — asking
    # them to authorize the caller would be circular. They read only the
    # caller's own row, keyed on auth.uid(), and expose nothing else.
    "caller_email": "resolves the caller's own identity from the JWT",
    "caller_staff_name": "resolves the caller's own staff row; keyed on auth.uid()",
    "user_profiles_validate_active_role": (
        "trigger; rejects an active_role the row's user does not hold. Which "
        "row you may update at all is decided by RLS before this runs."
    ),
    "sync_staff_key": (
        "trigger; resolves an unambiguous display name to staff.\"ID\" on write. "
        "Whether the write happens at all is decided by the table's RLS "
        "(HRAdmin/SystemAdmin/MasterAdmin) before this runs."
    ),
    "resolve_unique_staff_id": (
        "internal trigger/backfill helper: resolves an unambiguous display name to "
        "staff.\"ID\". EXECUTE revoked from client roles (20261121000009)."
    ),
    "committee_memberships_sync_leads": (
        "trigger on committee_memberships; keeps committees.chairperson_id/secretary_id "
        "in step with active seat rows. Membership writes are gated by RLS."
    ),
    "action_items_sync_staff_id": (
        "trigger on action_items; caches assigned_staff_id from unique_staff_names "
        "on write. Action item writes are gated by RLS."
    ),
    "projects_resync_child_keys": (
        "trigger on projects; relinks or unlinks child rows when a project number "
        "becomes unique or shared. The projects write is gated by its RLS; "
        "EXECUTE revoked from clients (20261110000002)."
    ),
    "project_generate_slots": (
        "internal schedule builder; called only by the projects trigger and the "
        "migration backfill. EXECUTE revoked from clients (20261111000003)."
    ),
    "projects_regenerate_slots": "trigger on projects; the projects write is gated by its RLS. EXECUTE revoked (20261111000003)",
    "project_reports_take_slot": "trigger on project_reports; the report write is gated by its RLS. EXECUTE revoked (20261111000003)",
    "project_reports_answer_slot": "trigger on project_reports; same. EXECUTE revoked (20261111000003)",
    "identity_autolink": (
        "internal: links a name only when one staff member alone carries it; called "
        "by identity_link_authors (admin-checked) and the name-sync trigger. "
        "EXECUTE revoked from clients (20261112000005)."
    ),
    "identity_sync_names": (
        "trigger on scientific_outputs / ip_intelligence; the parent write is gated "
        "by its RLS. EXECUTE revoked from clients (20261112000005)."
    ),
    "project_caller_is_pi":"caller-identity resolver: is the caller this project's PI (20261112000001)",
    "project_change_apply": "internal: applies an approved change; called only by project_change_record_step after its own check. EXECUTE revoked (20261112000001)",
    "project_change_log": "trigger on project_change_requests; writes the timeline. EXECUTE revoked (20261112000001)",
    "project_completion_log": "trigger on project_completion_reports; writes the timeline. EXECUTE revoked (20261112000002)",
    "renewal_watch_sweep": "scheduled sweep (pg_cron, no caller): tells inventors and heads about a patent renewal, and supervisors and heads about a fellowship end. EXECUTE revoked from clients (20261122000007)",
    "contract_notice_sweep": "scheduled sweep (pg_cron, no caller): tells HR, the division head and the person about a contract that ends within 180 days. EXECUTE revoked from clients (20261225000004)",
    "notification_stamp_rule_version": "trigger on notifications: stamps the current rule version on a notice already being written. EXECUTE revoked from clients (20261225000001)",
    "project_milestone_keep_date": "trigger on project_milestones: keeps the date history for a write already authorized by its RPC. EXECUTE revoked from clients (20261225000003)",
    "amc_expiry_sweep":"scheduled sweep (pg_cron, no caller): tells the instrument owner and the head of division about an AMC near its end. EXECUTE revoked from clients (20261122000001)",
    "home_overdue_sweep": "scheduled sweep (pg_cron, no caller): tells the head of division about a progress report 7 days late. EXECUTE revoked from clients (20261122000004)",
    "ask_scope_sweep": "scheduled sweep (pg_cron, no caller): tells HRAdmin about more than 5 out-of-scope Ask SURYA refusals in a day. EXECUTE revoked from clients (20261122000002)",
    "project_caller_is_party": (
        "caller-identity resolver: is the caller PI, author or co-PI of this "
        "project. Answers only about the caller (20261111000002)."
    ),
    "project_log_event": (
        "trigger; appends the timeline line for a write already authorized by "
        "its table's RLS or RPC. EXECUTE revoked from clients (20261111000002)."
    ),
    "project_expenditure_sync_utilized": (
        "trigger on project_expenditure, written only by project_record_expenditure "
        "/ project_reverse_entry; EXECUTE revoked from clients (20261111000002)."
    ),
    "proposal_open_round": (
        "internal to proposal_submit / proposal_set_track, which authorize first; "
        "EXECUTE revoked from clients (20261111000001)."
    ),
    "proposals_set_code": (
        "trigger; numbers a new proposal PROP-<year>-NNNN across every proposal, "
        "which the inserting user cannot see under RLS. The insert itself is gated "
        "by proposals_insert; EXECUTE revoked from clients (20261110000003)."
    ),
    "sync_project_key": (
        "trigger; resolves a project number to projects.\"ProjectID\" when exactly "
        "one project carries it. The write itself is gated by the table's RLS or "
        "RPC; EXECUTE revoked from clients (20261110000002)."
    ),
    "proposal_caller_is_copi": (
        "caller-identity resolver: is the caller a named co-PI of this proposal. "
        "Keyed on caller_staff_id(); answers only about the caller. Definer "
        "because proposal_copis's own policy calls proposals_can_read()."
    ),
    "pms_awp_sync_staff_user": (
        "trigger on staff UPDATE OF user_id; mirrors the link onto pms_awps. "
        "The staff write is authorized by staff RLS; EXECUTE revoked from clients."
    ),
    "apar_sync_staff_user_link": (
        "trigger on staff UPDATE OF user_id; mirrors the link onto open apar_* "
        "mappings/reports/appraisals and notifies newly linked officers. "
        "The staff write is authorized by staff RLS; EXECUTE revoked from clients (20261229000001)."
    ),
    "pms_check_evaluation_complete": (
        "trigger on pms_evaluations; the entry point is an RLS-gated write "
        "(evaluations_update: evaluator_id = auth.uid())."
    ),
    # Internal helpers — EXECUTE revoked from authenticated/anon in
    # 20260725000003_lock_internal_helpers.sql, so they are unreachable except
    # from inside the SECURITY DEFINER functions that call them.
    "route_ticket": "internal to helpdesk_create_ticket; EXECUTE revoked (20260725000003)",
    "pms_committee_panel_valid": "internal validator; EXECUTE revoked (20260725000003)",
    "pms_empowered_committee_valid": "internal validator; EXECUTE revoked (20260725000003)",
    # Cron-only job. It reads every user's work queue by design — there is no
    # caller to authorize; pg_cron runs it as the owner.
    "notifications_sweep": (
        "pg_cron job; EXECUTE revoked from PUBLIC/anon/authenticated and the "
        "revoke asserted in 20261020000001. Only writes rows keyed to the "
        "user each rule names."
    ),
    "contribution_steward_for": "internal resolver; EXECUTE revoked from client roles",
    "contribution_requests_sweep": "cron-only; EXECUTE revoked from client roles",
    "project_staff_link_rows": "internal to project_staff_link_legacy / project_staff_backfill, which authorize first; EXECUTE revoked from clients (20261113000003)",
    "caller_acting_as": "caller-identity resolver: does the caller hold this role in acting charge today. Keyed on auth.uid(); answers only about the caller (20261113000004)",
    "committee_minutes_days": "read-only: returns one checked csir_rules value (minutes due days for TFM / LSG), the same for every caller; writes nothing, takes no record id (20261113000012)",
    "acting_capacity": "returns the office-order fact 'Acting HOD of D1 (order)' for a user on a day, for the timeline; office orders are not confidential within the institute (20261113000004)",
    "pms_timeline_sweep": "daily cron job: deemed acceptance and overdue reminders across all reports. EXECUTE revoked from client roles (20261112000018)",
    "pms_reports_set_questionnaire_b": "trigger on pms_reports INSERT; reads the report scientist's designation. The insert itself is gated by reports_insert. EXECUTE revoked (20261112000020)",
    "pms_own_draft": "internal: returns the caller's own DRAFT report keyed on auth.uid(), else raises. EXECUTE revoked from clients (20261112000021)",
    "coi_caller_chairs": "caller-identity resolver: is the caller chair or convener of this meeting's committee. Keyed on caller_staff_id(); answers only about the caller (20261112000013)",
    "profile_consistency_sweep": "weekly cron job; reads every profile to raise requests. EXECUTE revoked from client roles (20261112000012)",
    "contribution_target_can_see": "internal scope check called only by a trigger; EXECUTE revoked from client roles",
    "notice_fan_out": "trigger on notices INSERT; copies the notice into its audience's notifications. The insert itself is gated by notice_issue. EXECUTE revoked (20261205000003)",
    "caller_consents_to_file": (
        "RLS predicate helper for publication_files_select; checks only whether "
        "caller_staff_id() has a row in publication_author_consents for p_file_id "
        "without recursing into publication_author_consents RLS."
    ),
    "pms_caller_report_seat": "caller-identity resolver: the caller's own seat (Evaluation Committee role or EMPOWERED) on one report's committees. Keyed on auth.uid(); answers only about the caller (20261203000003)",
    "project_staff_exit_sync": "trigger on project_staff: only a caller who may already update the row fires it; it sets the end date of that row's own engagement (20261225000300)",
    "staff_keep_entry_level": "trigger on staff: only a caller who may already write the row fires it; it moves that row's entry level to staff_entry_level, which the caller cannot read (20261226000008)",
    "ticket_caller_is_subject": "caller-identity resolver: is the caller the person this confidential ticket is against. Keyed on auth.uid(); answers only about the caller; definer so it can see a ticket tickets_select hides from that caller (20261203000002)",
}


FUNC_START = re.compile(
    r"CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?(\w+)\s*\(",
    re.IGNORECASE,
)


DOLLAR_TAG = re.compile(r"\$[A-Za-z_]*\$")


def iter_functions(sql: str):
    """Yield (position, name, header, body) for each function definition in `sql`.

    Supports both `$$` and named dollar-quoting (e.g. `$body$`).
    """
    for match in FUNC_START.finditer(sql):
        name = match.group(1)
        rest = sql[match.end():]

        open_match = DOLLAR_TAG.search(rest)
        if not open_match:
            continue
        tag = open_match.group(0)
        first = open_match.start()
        body_start = open_match.end()
        second = rest.find(tag, body_start)
        if second == -1:
            continue

        yield match.start(), name, rest[:first], rest[body_start:second]


ALTER_PIN = re.compile(
    r"ALTER\s+FUNCTION\s+(?:public\.)?(\w+)\s*\([^)]*\)\s*SET\s+search_path",
    re.IGNORECASE,
)
LINE_COMMENT = re.compile(r"--[^\n]*")
LOGGED_IN_ONLY = re.compile(r"auth\.uid\(\)\s+IS\s+(?:NOT\s+)?NULL", re.IGNORECASE)


def has_check(body: str) -> bool:
    code = LOGGED_IN_ONLY.sub("", LINE_COMMENT.sub("", body))
    return any(marker in code for marker in AUTHZ_MARKERS)


def main() -> int:
    if not MIGRATIONS.is_dir():
        print(f"error: {MIGRATIONS} not found", file=sys.stderr)
        return 1

    # A function may be redefined by a later migration. Only the final
    # definition is live, so key on name and let later files win.
    latest: dict[str, tuple[str, str]] = {}
    pinned: dict[str, bool] = {}

    for path in sorted(MIGRATIONS.glob("*.sql")):
        sql = path.read_text(encoding="utf-8", errors="replace")
        # Apply this file's CREATEs and ALTERs in the order they appear.
        events = [(pos, (name, header, body)) for pos, name, header, body in iter_functions(sql)]
        events += [(m.start(), m.group(1)) for m in ALTER_PIN.finditer(sql)]
        for _, item in sorted(events, key=lambda e: e[0]):
            if isinstance(item, str):
                pinned[item] = True
                continue
            name, header, body = item
            if "SECURITY DEFINER" not in header.upper():
                latest.pop(name, None)  # redefined as INVOKER; no longer in scope
                continue
            latest[name] = (path.name, body)
            pinned[name] = "SEARCH_PATH" in header.upper()

    unguarded = [
        (name, origin)
        for name, (origin, body) in sorted(latest.items())
        if name not in EXEMPT and not has_check(body)
    ]
    unpinned = [
        (name, origin)
        for name, (origin, _) in sorted(latest.items())
        if not pinned.get(name)
    ]

    checked = len(latest)
    if unpinned:
        print(f"FAIL: {len(unpinned)} SECURITY DEFINER function(s) without "
              f"SET search_path (of {checked} checked):\n")
        for name, origin in unpinned:
            print(f"  {name}()  —  {origin}")
        print("\nAdd `SET search_path = public` to the header, or an "
              "`ALTER FUNCTION ... SET search_path = public` in a later migration.")
        return 1
    if unguarded:
        print(f"FAIL: {len(unguarded)} SECURITY DEFINER function(s) with no "
              f"authorization check (of {checked} checked):\n")
        for name, origin in unguarded:
            print(f"  {name}()  —  {origin}")
        print(
            "\nEvery SECURITY DEFINER function bypasses RLS, so it must decide "
            "for itself whether the caller is allowed.\n"
            "Add a check referencing one of: "
            + ", ".join(AUTHZ_MARKERS)
            + "\nIf the function genuinely needs no check (a trigger, or a "
            "caller-identity resolver), add it to EXEMPT in this file with a "
            "reason."
        )
        return 1

    print(f"OK: {checked} SECURITY DEFINER function(s) checked, "
          f"{len(EXEMPT)} exempt, none unguarded, all pin search_path.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
