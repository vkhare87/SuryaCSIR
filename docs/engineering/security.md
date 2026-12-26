# SURYA — Security Architecture, Threat Model & Operations Runbook

_Authoritative reference for SURYA's security controls, invariants, and incident response (current as of 2026-12-15)._

---

## 1. Security Invariants (Non-Negotiable)

1. **Database Is the Single Authorization Boundary:** Every table in `public` has `ENABLE ROW LEVEL SECURITY`. UI navigation (`Sidebar.tsx`) and route guards (`ProtectedRoute` in `src/App.tsx`) are UX controls only.
2. **State Transitions Through Guarded RPCs:** Workflow mutations execute via `SECURITY DEFINER` RPCs that pin `SET search_path = ''` (or `public`), open with explicit authorization checks (`caller_is_verified()`, `has_any_role(...)`, `project_staff_caller_keeps()`, `committee_can_run(...)`), and revoke `PUBLIC`/`anon` execute. Enforced in CI by `scripts/check_security_definer.py`.
3. **Zero-Service-Key Query API (`rag/api.py`):** The Ask SURYA FastAPI service never loads `SUPABASE_SERVICE_KEY`. Every `/query`, `/query/stream`, `/similar`, and `/map-columns` request executes through the caller's verified JWT (`scoped_client`).
4. **Active-Role UI Discipline:** Frontend permission checks use `hasPermission()` (`user.activeRole`) so switching roles in `WorkspaceMenu` never leaks privileged controls from another held role.
5. **Untrusted Data Containment:**
   - Zero `dangerouslySetInnerHTML`, `innerHTML`, `eval()`, or `new Function()` in `src/`.
   - CSV exports neutralize formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`) via `src/utils/csvSanitize.ts`.
   - Spreadsheet imports block `__proto__`, `constructor`, and `prototype` header keys in `src/utils/dataMigration.ts`.
   - Storage uploads sanitize filenames (`[^a-zA-Z0-9._-]`) and `createSignedUrl` rejects `.`/`..` path traversal segments.
   - Ask SURYA delimits document excerpts and conversation history in `<document_excerpts>` / `<conversation_history>` tags with explicit prompt-injection instructions (`rag/llm.py`).

---

## 2. Authentication & Session Controls

- **GoTrue Configuration (`supabase/config.toml`, `deploy/pilot/docker-compose.yml`):**
  - `enable_signup = false`, `enable_anonymous_sign_ins = false`, `enable_manual_linking = false`.
  - 12-character minimum password with lowercase, uppercase, digits, and symbols.
  - `secure_password_change = true` (GoTrue requires recent sign-in for password updates) + forced rotation via `user_profiles.must_change_password` cleared only by `clear_must_change_password()` RPC after `updateUser` succeeds.
  - Rotating refresh tokens (`enable_refresh_token_rotation = true`, `refresh_token_reuse_interval = 10`).
- **Idle Sign-Out (CERT-In Government Entities §5.6.1):** `IdleLogout` warns after 13 minutes without activity and signs this device out at 15. Activity is shared between tabs through `localStorage` (`surya_last_activity`), and `AuthContext` refuses to restore a session left idle longer than that. This runs in the browser: GoTrue itself does not end the session.
- **Authenticator Code at Login:** An account with a verified TOTP factor has `user = null` until the code is entered (`mfaPending`), on login, reload and magic link. `/change-password` also asks for the code. This gate is in the app: except for RPCs that call `assert_privileged_mfa()`, the database still accepts a password-only (`aal1`) token sent directly to the API.
- **Token Hygiene:** `bearerToken.ts` validates JWT structure, `sub`, `role === 'authenticated'`, and `exp` before using a stored fallback token. `provisionDatabase()` rejects runtime provisioning in `PROD` builds.
- **Future Hardening (Internet-Facing Deployment):** If SURYA is exposed beyond a trusted institute intranet, place a thin BFF auth proxy in front of GoTrue to move JWTs from `localStorage` to `HttpOnly; Secure; SameSite=Strict` cookies and enforce TOTP MFA for `Director`, `HRAdmin`, `FinanceAdmin`, `SystemAdmin`, and `MasterAdmin`.

---

## 3. Transport, Network & Secret Management

- **TLS & Headers (`deploy/nginx.conf`, `deploy/pilot/nginx.conf`):**
  - `ssl_protocols TLSv1.2 TLSv1.3; ssl_prefer_server_ciphers on;`.
  - Strict CSP (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'none'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `X-XSS-Protection: 0`, `Referrer-Policy: strict-origin-when-cross-origin`.
  - **Pilot-to-Production Requirement:** Replace self-signed certificates with an Institute-CA-signed certificate and uncomment `Strict-Transport-Security` in `deploy/pilot/nginx.conf`.
- **Rate Limiting:** `limit_req zone=rag_query burst=3 nodelay` (`6r/m`) scopes specifically to `^/rag/(query|similar)` so health/admin endpoints remain responsive while expensive LLM endpoints are throttled.
- **SSRF Protection (`rag/platform_settings.py`):** `_validate_base_url()` blocks link-local/metadata (`169.254.0.0/16`, `fe80::/10`), unspecified/multicast IPs, and internal Docker service hostnames (`db`, `auth`, `rest`, `storage`, `web`) unless explicitly whitelisted in `SURYA_LLM_ALLOWED_HOSTS`. Stored LLM API keys are Fernet-encrypted (`SURYA_SECRETS_KEY`) and host-pinned via `key_allowed()`.
- **Backup Security (`deploy/pilot/surya.ps1`):** `.env` backups are encrypted using Windows DPAPI (`env-<stamp>.dpapi`) with restricted NTFS ACLs (`Protect-Path`).

---

## 4. Incident Response Checklist

1. **Suspected Account Compromise:** Run `.\surya.ps1 reset-password <email>` (forces temp password + `must_change_password = true`) and audit `platform_audit_log` + `pms_audit_log`.
2. **Suspected LLM Key Leak:** Clear key via Control Plane (`platform_clear_secret`), revoke at provider, rotate `SURYA_SECRETS_KEY`, and re-enter keys.
3. **Suspected JWT Secret Leak:** Rotate `JWT_SECRET`, regenerate `ANON_KEY` and `SERVICE_ROLE_KEY`, restart `auth`/`rest`/`storage`, and force all users to re-authenticate.
4. **Emergency Module Shutoff:** Use `/admin/features` (`feature_controls`) as `MasterAdmin` to disable any affected module route immediately without redeploying.
