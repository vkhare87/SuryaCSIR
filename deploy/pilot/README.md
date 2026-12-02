# SURYA lab pilot: install on one server

This folder installs everything on one machine: the app, the database, sign-in and
file storage. Docker runs all of it. The data stays on this server.

Ask SURYA (the AI question box) is **off** in the pilot. It needs a GPU server. To add
it later, see [deploy/README.md](../README.md).

## What you need

- One server or PC that stays on: Windows 10/11 or Linux, 8 GB RAM, 50 GB free disk.
- **Docker.** On Windows, install Docker Desktop. In its settings, turn on
  "Start Docker Desktop when you sign in".
- **Git** to get the code. You can also copy the folder from a USB drive.
- Internet for the first install only. It downloads about 2 GB.

## Install (one time)

Open PowerShell **as administrator** and run:

```powershell
git clone <repo-url> C:\surya
cd C:\surya\deploy\pilot
powershell -ExecutionPolicy Bypass -File .\surya.ps1 install
```

The script asks two questions:

1. **Server name or IP.** Lab PCs type this in the browser. Use a fixed IP or a
   name that the lab network knows. Example: `192.168.1.50`.
2. **Administrator e-mail.** It makes this account and shows a one-time password.
   Write the password down.

The first install takes 5–15 minutes. Then open `https://<server name>` and sign in.

**Firewall:** open ports 80 and 443 on the server for the lab network:

```powershell
New-NetFirewallRule -DisplayName "SURYA" -Direction Inbound -Protocol TCP -LocalPort 80,443 -Action Allow
```

## The certificate warning

The install makes its own HTTPS certificate. Browsers do not know it, so the first
visit shows a warning. Click **Advanced**, then **Continue**. Each PC does this once.

To remove the warning, ask institute IT for a certificate for the server name.
Put the two files in `deploy\pilot\certs\` as `surya.crt` and `surya.key`. Then run
`docker compose restart web` in this folder.

## Add people

Each person needs an account. Use the roles from the app (Scientist, HOD, Director,
HRAdmin, and so on):

```powershell
.\surya.ps1 add-user someone@ampri.res.in Scientist
```

The script shows a one-time password. Give it to the person privately. At first
sign-in, SURYA makes them choose a new password. To give more roles, the administrator uses
**Access Requests → Manage Users** in the app.

Forgot password? There is no mail server in the pilot. The administrator runs:

```powershell
.\surya.ps1 reset-password someone@ampri.res.in
```

## Load institute data

Sign in as the administrator. Go to **Data Management** and upload the Excel files
(staff, divisions, projects, and so on). The pilot starts with no data. It does not
load the demo data.

## Back up

Run this every evening, or set it as a daily task in Task Scheduler:

```powershell
.\surya.ps1 backup
```

SURYA stops for about one minute. The backup goes to `deploy\pilot\backups\`. It
includes the secrets file. **Copy that folder to another disk.**

To put a backup back (this replaces all current data):

```powershell
.\surya.ps1 restore 20261202-1830
```

## Update to a new version

```powershell
cd C:\surya
git pull
cd deploy\pilot
.\surya.ps1 install
```

It builds the new app and adds only the new database changes. Your data stays.
Run a backup first.

## When something is wrong

| Problem | Do this |
|---|---|
| Page does not open | Is Docker running? Run `docker compose ps` in this folder. All 5 services must show `healthy` or `running`. |
| Sign-in fails for everyone | Run `docker compose logs auth --tail 50`. |
| One page shows an error | Run `docker compose logs rest --tail 50`. |
| Server restarted | Docker starts SURYA by itself. Wait two minutes. |
| Other PCs cannot connect | Check the firewall rule. Check that the server IP has not changed. |

## What is where

| File | What it is |
|---|---|
| `surya.ps1` | The only script you run |
| `.env` | Secrets made at install. **Keep private.** Without it, backups cannot be used. |
| `docker-compose.yml` | The 5 services: `db`, `auth`, `rest`, `storage`, `web` |
| `nginx.conf` | The web server. Only it is open to the network. |
| `certs/`, `backups/` | Certificate and backups. Not in git. |

Database changes come from `supabase/migrations/`, in name order. The script records
each one in `supabase_migrations.schema_migrations` (the same table the Supabase CLI
uses), so it never applies one twice.
