# SURYA — Institutional End-User Manual

_Quick operational guide by role for CSIR-AMPRI staff, researchers, project personnel, and administrators._

---

## 1. Signing In & Role Switching
1. Open SURYA at your institute HTTPS URL and sign in with your official email and password.
2. **First Login:** You will be redirected to **Set New Password** (`/change-password`). Enter your temporary password and choose a strong 12+ character password containing uppercase, lowercase, digits, and symbols.
3. **Authenticator Code:** If you set up an authenticator app on **My Profile** (`/me`), SURYA asks for its 6-digit code after your password. If you lose your phone, ask your administrator to reset the code.
4. **Automatic Sign-Out:** After 13 minutes without activity SURYA shows a warning. Choose **Stay signed in** to continue. After 15 minutes SURYA signs you out. Save your work before you leave your desk.
5. **Switching Roles:** If you hold multiple roles (for example, `Scientist` and `HOD`), click your profile/workspace menu in the top bar to switch your **Active Role**. Navigation, dashboards, and action buttons adapt immediately to the active role.
6. **Fast Navigation:** Press `Ctrl+K` (or `/`) anywhere to open the Command Palette and jump to any page, project, staff record, or document. Press `Ctrl+J` to open the **Ask SURYA** assistant drawer. To turn off the `/` key, open **Preferences** → **Keyboard**.
7. **Keyboard Only:** Press `Tab` once on any page and choose **Skip to main content** to jump over the menu.
8. **Learn What You Can Do:** On the sign-in page choose **What can I do in SURYA?** to read what each role can do (`/guide`, no sign-in needed). After you sign in, open **Overview** → **Features** (`/features`) to see every feature and open the ones your role has.

---

## 2. Scientists & Principal Investigators (PIs)
- **Home Workspace (`/`):** Review your **Do First** priority strip, **Do This Next** action card, report timers, and **My Day / My Requests** column.
- **Proposals (`/proposals/new`):** Start a private draft (autosaved locally and to the server), add Year × Head budget lines, run **Check for similar work**, print for signature, upload the signed PDF, and submit into your track review chain (`ULIP`, `OLP`, `HQ`, `EFP`).
- **Project File (`/projects/:id`):** Track sanctioned funds, upload expenditure/receipt scans, update milestones, raise CSIR-rule-checked change requests (extensions/re-appropriations), review **Project Staff work reports**, and submit completion reports.
- **Appraisal & AWP (`/pms`, `/pms/awp`):** Submit your Annual Work Plan (Part V) by May 15. During an open appraisal cycle, use **Fill from my records** to pre-populate projects, papers, patents, and students before submitting your annual report.

---

## 3. Project Staff (`ProjectStaff`)
- **Home Workspace (`/project-staff`):** Track **Clock 1** (current contract end date & emoluments) and **Clock 2** (cumulative days used against the CSIR 5-year tenure cap).
- **Periodic Work Reports:** Use the **Periodic work reports** card on your home workspace to draft and submit progress summaries and deliverables to your PI, and view PI review status/remarks.
- **Leave & Letters:** Click **Ask leave** or **Experience / pay letter** (or open `/desk`) to submit leave requests and request official bonafide/experience certificates.

---

## 4. Division Heads & HODs (`DivisionHead`, `HOD`)
- **Home Workspace (`/hod` or `/division-head`):** Review your unified **Waiting on me** decision queue, pin division **Do-first** priorities, monitor division upward reports, and track staff/fellowship/patent renewal alerts.
- **Approvals:** Review division proposals, progress reports, AWP RO assessments (`/pms/awp/inbox`), publication clearances (`/publication-files`), and leave/instrument requests.

---

## 5. PME Office (`PME`)
- **Project Lifecycle Desk (`/pme`):** Vet incoming proposals, record sanction orders (auto-creating the linked project and budget lines), manage fund receipts/expenditures, monitor stage gates, process change requests, and archive completed projects into **Lessons Learned** (`/lessons`).
- **Project Staff & Sanctioned Positions (`/staff/project` → `Engagements`):** Register **Sanctioned project positions** per project, run §3.3 rule checks (`age`, `tenure`, `quorum`, `ncs_posting`, `sanctioned_headcount`) before engaging staff, and record formal contract extensions (`Extend`) with office order references.

---

## 6. Administrators (`HRAdmin`, `FinanceAdmin`, `SystemAdmin`, `MasterAdmin`)
- **Access Requests & Roles (`/admin/access-requests`):** Approve pending accounts and assign composite roles/divisions.
- **Data Operations (`/data`):** Upload Excel/CSV rosters with AI-assisted column mapping (`/map-columns`), review harvested imports, and resolve identity links (`/data/links`).
- **Control Plane (`/admin/platform`, `/admin/features`, `/admin/rules`):** Monitor service health heartbeats, configure encrypted LLM providers (`MasterAdmin`), toggle runtime feature kill-switches, and maintain CSIR Rules.
