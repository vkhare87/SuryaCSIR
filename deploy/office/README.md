# SURYA on the office network, with the live database

One PC shows the SURYA screens to other PCs on the same network. The data stays in the
live cloud database. There is no second database and no secret key on this PC.

**Use it for testing only.** Get IT's approval before you share the address. Final hosting
needs the institute's security audit.

This is not the lab pilot. [`deploy/pilot`](../pilot/README.md) makes its own empty
database. The two cannot run at the same time, because both use ports 80 and 443.

## Start, or update to a new version

You need Docker Desktop, and the `.env` file in the project folder. Run this there:

```powershell
docker compose -f deploy/office/docker-compose.yml --env-file .env up -d --build
```

## Open it to other PCs (one time)

Do this on the office network, not at home. Open PowerShell **as administrator**:

```powershell
New-NetFirewallRule -DisplayName "SURYA office" -Direction Inbound -Protocol TCP -LocalPort 80,443 -RemoteAddress LocalSubnet -Action Allow
```

`LocalSubnet` allows only PCs on the same part of the network. If a PC in another
building cannot connect, ask IT which address range to allow.

## Find the address

```powershell
(Get-NetIPConfiguration | Where-Object IPv4DefaultGateway).IPv4Address.IPAddress
```

Other PCs open `https://<that address>`. Ask IT for a fixed address, or it can change.
The first visit shows a certificate warning, because this PC made its own certificate.
Click **Advanced**, then **Continue**. Check that the address is the right one first.

## Keep it on

- In Docker Desktop settings, turn on "Start Docker Desktop when you sign in".
- In Windows power settings, set sleep to **Never** when plugged in.

## Stop it

```powershell
docker compose -f deploy/office/docker-compose.yml --env-file .env down
Remove-NetFirewallRule -DisplayName "SURYA office"
```

Ask SURYA (the AI question box) is off here. It needs the model server in
[deploy/README.md](../README.md).
