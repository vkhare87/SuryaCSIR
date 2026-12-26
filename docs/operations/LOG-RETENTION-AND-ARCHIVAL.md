# Operational Log Retention, Archival & Privileged MFA Runbook

This runbook documents the 5–10 year CSIR audit-defensible retention architecture introduced in `20261225000107_cron_and_log_retention.sql`, automated materialized-view refresh scheduling, and configurable privileged TOTP MFA (`aal2`) rollout introduced in `20261225000108_privileged_mfa_readiness.sql`.

---

## 1. Automated Scheduled Jobs (`pg_cron`)

Both jobs are registered idempotently when `pg_cron` is installed (skipped cleanly in PGlite/local environments without `pg_cron`):

| Job Name | Schedule (UTC) | Command | Purpose |
|---|---|---|---|
| `refresh-analytics-views` | `*/15 * * * *` | `SELECT public.refresh_analytics_views();` | Keeps `mv_division_metrics` and `mv_portfolio_health` fresh via `CONCURRENTLY` without blocking readers. |
| `archive-operational-logs` | `0 3 1 * *` | `SELECT public.archive_operational_logs(interval '1 year', interval '180 days', false);` | Monthly non-destructive archival of aged audit rows and closed notifications into yearly range partitions. |

Verify active jobs and recent runs on Postgres:
```sql
SELECT jobname, schedule, active, command
  FROM cron.job
 WHERE jobname IN ('refresh-analytics-views', 'archive-operational-logs')
 ORDER BY jobname;

SELECT j.jobname, d.status, d.start_time, d.return_message
  FROM cron.job_run_details d
  JOIN cron.job j ON j.jobid = d.jobid
 WHERE j.jobname IN ('refresh-analytics-views', 'archive-operational-logs')
 ORDER BY d.start_time DESC
 LIMIT 20;
```

---

## 2. Retention & Archival Strategy (5–10 Years CSIR Defensibility)

### Hot vs. Archive Partition Design
Three append-only RANGE-partitioned parent tables live in `public`, with yearly child partitions `2025..2036` plus a `_default` catch-all partition in the locked-down `archive` schema:

| Hot Table | Archive Parent Table | Hot Window | Archive Policy | Retention Target |
|---|---|---|---|---|
| `public.platform_audit_log` | `public.platform_audit_log_archive` | All rows (never deleted automatically) | Copied when older than `1 year` (`ON CONFLICT DO NOTHING`) | **10 years** (immutable) |
| `public.pms_audit_logs` | `public.pms_audit_logs_archive` | All rows (never deleted automatically) | Copied when older than `1 year` (`ON CONFLICT DO NOTHING`) | **10 years** (immutable) |
| `public.notifications` | `public.notifications_archive` | Open notifications + last `180 days` | Closed (`status <> 'open'`) copied after `180 days`; pruned only when `p_prune_notifications := true` | **5 years** (closed records) |

### Security & Immutability Guarantees
- Direct client privileges on schema `archive` and all child partitions are revoked from `PUBLIC`, `anon`, and `authenticated`.
- Every parent archive table and every child partition has `ROW LEVEL SECURITY` enabled (`platform_health()` continues to report `tables_without_rls = []`).
- Read access is strictly scoped by RLS:
  - `platform_audit_log_archive`: `MasterAdmin`, `SystemAdmin`
  - `pms_audit_logs_archive`: `HRAdmin`, `SystemAdmin`, `MasterAdmin`
  - `notifications_archive`: record owner (`user_id = (SELECT auth.uid())`), `MasterAdmin`, `SystemAdmin`
- `BEFORE UPDATE OR DELETE` trigger `archive_table_immutable()` blocks mutation or deletion on all archive tables even for privileged scripts.

### Safe Archival Helper
```sql
-- Default non-destructive run (copies only; deletes nothing)
SELECT public.archive_operational_logs(
    p_audit_older_than => interval '1 year',
    p_notifications_older_than => interval '180 days',
    p_prune_notifications => false
);

-- Optional pruning of closed notifications already verified present in archive
SELECT public.archive_operational_logs(
    p_audit_older_than => interval '1 year',
    p_notifications_older_than => interval '180 days',
    p_prune_notifications => true
);
```

### Annual Cold-Storage Export & Checksum Verification
Once per financial year (after the April archival run), export the completed year's partition to offline institute archival storage and record its SHA-256 digest:

```bash
YEAR=2025
for TBL in platform_audit_log_archive pms_audit_logs_archive notifications_archive; do
  FILE="${TBL}_y${YEAR}.sql.gz"
  pg_dump "$DB_URL" --table="archive.${TBL}_y${YEAR}" --data-only --no-owner | gzip -9 > "$FILE"
  sha256sum "$FILE" >> "archive_checksums_${YEAR}.sha256"
done
```

Store both the `.sql.gz` files and `archive_checksums_<YEAR>.sha256` in write-once/offline backup storage per institute records policy. Do **not** drop `platform_audit_log` or `pms_audit_logs` partitions before the 10-year retention window expires and archival checksums are verified.

### Adding Future Yearly Partitions (before 2037)
```sql
DO $$
DECLARE
    v_tbl text;
    v_year int := 2037;
    v_part text;
BEGIN
    FOREACH v_tbl IN ARRAY ARRAY['platform_audit_log_archive', 'pms_audit_logs_archive', 'notifications_archive'] LOOP
        v_part := format('%s_y%s', v_tbl, v_year);
        EXECUTE format(
            'CREATE TABLE IF NOT EXISTS archive.%I PARTITION OF public.%I FOR VALUES FROM (%L) TO (%L)',
            v_part, v_tbl,
            format('%s-01-01 00:00:00+00', v_year),
            format('%s-01-01 00:00:00+00', v_year + 1)
        );
        EXECUTE format('ALTER TABLE archive.%I ENABLE ROW LEVEL SECURITY', v_part);
        EXECUTE format('REVOKE ALL ON TABLE archive.%I FROM PUBLIC, anon, authenticated', v_part);
    END LOOP;
END;
$$;
```

### Partition Detach / Reattach Runbook (Cold Tiering)
```sql
-- Detach an aged, checksum-verified partition without blocking reads on recent years
ALTER TABLE public.notifications_archive
    DETACH PARTITION archive.notifications_archive_y2025 CONCURRENTLY;

-- Reattach for an audit inquiry if needed
ALTER TABLE public.notifications_archive
    ATTACH PARTITION archive.notifications_archive_y2025
    FOR VALUES FROM ('2025-01-01 00:00:00+00') TO ('2026-01-01 00:00:00+00');
```

---

## 3. Privileged Role TOTP MFA (`aal2`) Rollout

Privileged roles covered: **`Director`**, **`MasterAdmin`**, **`SystemAdmin`**, **`FinanceAdmin`**, **`HRAdmin`**.

### Database Flag & Helpers
- Setting key: `public.platform_settings.key = 'security.require_mfa_privileged'`
- Default value: `{"enabled": false}` (prevents lockouts during local development and initial pilot onboarding)
- Helpers:
  - `public.caller_has_aal2()` — returns `(auth.jwt() ->> 'aal') = 'aal2'`
  - `public.caller_is_privileged_role()` — returns true for the 5 privileged roles
  - `public.caller_meets_mfa_requirement()` — returns true for non-privileged roles, service/cron callers, when enforcement is disabled, or when JWT has `aal2`
  - `public.assert_privileged_mfa()` — raises `42501` if enforcement is active and privileged caller lacks `aal2`
  - `public.caller_mfa_status()` — returns `{ aal, is_aal2, is_privileged, enforcement_enabled, compliant }`
  - `public.platform_set_mfa_enforcement(p_enabled boolean)` — `MasterAdmin` only; audited automatically to `platform_audit_log`
- Currently enforced inside `platform_set_secret()` and `platform_clear_secret()`; ready for reuse inside additional privileged RPCs via `PERFORM public.assert_privileged_mfa();`.

### Production Cutover Steps
1. Have every user holding any of the 5 privileged roles open `/me` (or `/admin/platform` for admins) and enroll a TOTP authenticator app.
2. Confirm every privileged user signs in with a verified `AAL2` session. The login page asks every enrolled account for its code, whether or not enforcement is on.
3. In `/admin/platform` → **Settings** → **Two-Factor Authentication (TOTP)** (or via `SELECT public.platform_set_mfa_enforcement(true);` as `MasterAdmin`), enable **Enforced (AAL2 required)**.
4. Every toggle is recorded in `public.platform_audit_log` with before/after values and actor attribution.

### Lost Phone
An enrolled user without the authenticator app cannot sign in. Check who is asking first, in person or by a known phone number. Then remove the factor as the database owner, and the user can sign in with the password and enroll again:
```sql
DELETE FROM auth.mfa_factors
WHERE user_id = (SELECT id FROM auth.users WHERE email = '<user email>');
```
