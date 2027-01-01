"""Make a SURYA login for every current staff member who has none.

    python scripts/create_staff_logins.py                     # preview, changes nothing
    python scripts/create_staff_logins.py --apply             # make the logins
    python scripts/create_staff_logins.py --only a@b.in --apply

Needs SUPABASE_URL and SUPABASE_SERVICE_KEY, from the environment or rag/.env
(--env-file names another file). The key bypasses RLS: treat this as root.

Each new login gets its own temporary password, and must change it at first
sign-in. The passwords go to a CSV in Documents/surya-logins, outside the repo;
delete it once they are handed out. The staff record is linked last, so a run
that stops half way is finished by running it again. Staff already linked are
skipped, and a login that already holds a real role keeps its roles.
"""
import argparse
import csv
import os
import secrets
import sys
from datetime import datetime
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
OUT_DIR = Path.home() / "Documents" / "surya-logins"

# Admin and CCO staff stay DefaultUser (waiting page): HRAdmin and FinanceAdmin
# open private records, so a person grants those on Access & Roles.
ROLE_BY_GROUP = {
    "Group-IV": "Scientist", "Scientific": "Scientist",
    "Group-I": "Technician", "Group-II": "Technician", "Group-III": "Technician",
    "Director": "Director",
}

UPPER, LOWER, DIGITS = "ABCDEFGHJKMNPQRSTUVWXYZ", "abcdefghjkmnpqrstuvwxyz", "23456789"


def new_password() -> str:
    """Like Kf7p-Qm3x-Tz9w: meets the policy in config.toml, no look-alike characters."""
    while True:
        c = secrets.choice(UPPER) + "".join(secrets.choice(UPPER + LOWER + DIGITS) for _ in range(11))
        if set(c) & set(LOWER) and set(c) & set(DIGITS):
            return f"{c[:4]}-{c[4:8]}-{c[8:]}"


def client(env_file: Path):
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            k, eq, v = line.strip().partition("=")
            if eq and not k.startswith("#"):
                os.environ.setdefault(k.strip(), v.strip())
    url, key = os.environ.get("SUPABASE_URL"), os.environ.get("SUPABASE_SERVICE_KEY")
    if not url or not key:
        raise SystemExit(f"SUPABASE_URL and SUPABASE_SERVICE_KEY not found (looked in {env_file})")
    from supabase import create_client
    print(f"Database: {url}")
    return create_client(url, key)


def all_logins(c) -> dict[str, str]:
    """email -> user id. list_users returns one page at a time."""
    found, page = {}, 1
    while users := c.auth.admin.list_users(page=page, per_page=200):
        found.update({(u.email or "").lower(): u.id for u in users})
        page += 1
    return found


def finish(c, person: dict, user_id: str) -> None:
    """Grant the role, then link the staff record."""
    role = ROLE_BY_GROUP.get(person["Group"])
    held = {r["role"] for r in c.table("user_roles").select("role").eq("user_id", user_id).execute().data}
    # held == {role, DefaultUser} is a run that stopped between the steps below.
    if role and held <= {"DefaultUser", role}:
        c.table("user_roles").upsert(
            {"user_id": user_id, "role": role, "must_change_password": False,
             "division_code": None if role == "Director" else person["Division"]},
            on_conflict="user_id,role").execute()
        c.table("user_profiles").update({"active_role": role}).eq("user_id", user_id).execute()
        c.table("user_roles").delete().eq("user_id", user_id).eq("role", "DefaultUser").execute()
    linked = c.table("staff").update({"user_id": user_id}).eq("ID", person["ID"]) \
        .is_("user_id", "null").execute().data
    if not linked:
        raise RuntimeError("staff record was not linked")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true", help="make the logins (default: preview)")
    ap.add_argument("--only", nargs="+", metavar="EMAIL", help="only these staff")
    ap.add_argument("--env-file", type=Path, default=REPO / "rag" / ".env")
    args = ap.parse_args()

    c = client(args.env_file)
    staff = c.table("staff").select('ID,Name,Email,Group,Division,user_id') \
        .is_("archived_on", "null").is_("left_on", "null").order("Name").execute().data
    for p in staff:
        p["Email"] = (p["Email"] or "").strip().lower()
    emails = [p["Email"] for p in staff]
    todo = [p for p in staff if not p["user_id"]]
    bad = [p for p in todo if "@" not in p["Email"] or emails.count(p["Email"]) > 1]
    todo = [p for p in todo if p not in bad]
    if args.only:
        wanted = {e.strip().lower() for e in args.only}
        todo = [p for p in todo if p["Email"] in wanted]
        if missing := wanted - {p["Email"] for p in todo}:
            print(f"No staff without a login has: {', '.join(sorted(missing))}")
    logins = all_logins(c)

    print(f"Current staff: {len(staff)}   already linked: {sum(bool(p['user_id']) for p in staff)}")
    for p in bad:
        print(f"  SKIPPED, email missing or shared: {p['ID']} {p['Name']}")
    counts: dict[str, int] = {}
    for p in todo:
        role = ROLE_BY_GROUP.get(p["Group"], "DefaultUser (waiting page)")
        counts[role] = counts.get(role, 0) + 1
        print(f"  {p['Email']:38} {role:28} {p['Division'] or '-':9}"
              f"{'login exists, will link' if p['Email'] in logins else ''}")
    print(f"To do: {len(todo)}   " + ", ".join(f"{n} {r}" for r, n in sorted(counts.items())))

    if not todo or not args.apply:
        if todo:
            print("\nPreview only. Nothing changed. Add --apply to make the logins.")
        return 0
    if input(f"\nType {len(todo)} to make these logins: ").strip() != str(len(todo)):
        print("Stopped. Nothing changed.")
        return 1

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUT_DIR / f"logins-{datetime.now():%Y%m%d-%H%M%S}.csv"
    failed = 0
    with out.open("x", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["Name", "Division", "Email", "Temporary password"])
        for i, p in enumerate(todo, 1):
            try:
                user_id = logins.get(p["Email"])
                if not user_id:
                    password = new_password()
                    # On disk first: a login whose password was lost is no use to anyone.
                    w.writerow([p["Name"], p["Division"], p["Email"], password])
                    f.flush()
                    user_id = c.auth.admin.create_user(
                        {"email": p["Email"], "password": password, "email_confirm": True}).user.id
                finish(c, p, user_id)
                print(f"  {i}/{len(todo)} done {p['Email']}")
            except Exception as e:  # one bad record must not stop the others
                failed += 1
                print(f"  {i}/{len(todo)} FAILED {p['Email']}: {e}")
    print(f"\n{len(todo) - failed} done, {failed} failed.\nPasswords: {out}")
    if failed:
        print("Run the same command again to retry the failed ones.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
