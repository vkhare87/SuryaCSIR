<#
SURYA lab pilot - one script for the server operator. Needs only Docker.

  .\surya.ps1 install                  First install, and every update after "git pull".
                                       Safe to run again: it only adds what is missing.
  .\surya.ps1 add-user <email> <role>  Make an account. Prints a one-time password.
  .\surya.ps1 reset-password <email>   New one-time password for a locked-out user.
  .\surya.ps1 backup                   Copy database + pg_dump + files to deploy\pilot\backups\.
  .\surya.ps1 restore <stamp>          Put a backup back (stamp = e.g. 20261202-1830).
  .\surya.ps1 restore-drill [stamp]    Verify pg_dump restore in an isolated scratch container.
  .\surya.ps1 verify-tls               Check cert files, nginx -t, security headers, and /auth/v1/admin/ 403.

Works in Windows PowerShell 5.1 and PowerShell 7.
#>
param(
    [Parameter(Position = 0)][ValidateSet('install', 'add-user', 'reset-password', 'backup', 'restore', 'restore-drill', 'verify-tls')][string]$Command = 'install',
    [Parameter(Position = 1)][string]$Arg1,
    [Parameter(Position = 2)][string]$Arg2,
    [string]$ServerName,
    [string]$AdminEmail
)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$EnvFile = Join-Path $PSScriptRoot '.env'
$Repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Roles = 'Director', 'DivisionHead', 'HOD', 'Scientist', 'Technician', 'HRAdmin', 'FinanceAdmin', 'SystemAdmin',
         'MasterAdmin', 'Student', 'ProjectStaff', 'Guest', 'DefaultUser', 'EmpoweredCommittee', 'PME'

function Step($msg) { Write-Host "`n== $msg" -ForegroundColor Cyan }
function Fail($msg) { Write-Host "ERROR: $msg" -ForegroundColor Red; exit 1 }

function Dc {
    docker compose @args
    if ($LASTEXITCODE -ne 0) { Fail "docker compose $($args -join ' ') failed" }
}

# psql as "postgres" inside the db container. The repo's supabase/ folder is mounted at /surya.
function Psql {
    $out = docker compose exec -T db psql -U postgres -h localhost -d postgres -v ON_ERROR_STOP=1 -X -q @args
    if ($LASTEXITCODE -ne 0) { Fail "psql $($args -join ' ') failed" }
    $out
}

function New-Hex([int]$bytes) {
    $b = New-Object byte[] $bytes
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
    -join ($b | ForEach-Object { $_.ToString('x2') })
}

function ConvertTo-B64Url([byte[]]$b) { [Convert]::ToBase64String($b).TrimEnd('=').Replace('+', '-').Replace('/', '_') }

# HS256 API key for the anon / service_role Postgres roles, valid 10 years.
function New-ApiKey([string]$role, [string]$secret) {
    $utf8 = [Text.Encoding]::UTF8
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    $h = ConvertTo-B64Url $utf8.GetBytes('{"alg":"HS256","typ":"JWT"}')
    $p = ConvertTo-B64Url $utf8.GetBytes("{`"role`":`"$role`",`"iss`":`"supabase`",`"iat`":$now,`"exp`":$($now + 315360000)}")
    $hmac = New-Object Security.Cryptography.HMACSHA256 (, $utf8.GetBytes($secret))
    "$h.$p." + (ConvertTo-B64Url $hmac.ComputeHash($utf8.GetBytes("$h.$p")))
}

# Only the current user, SYSTEM and Administrators may read secrets and backups.
function Protect-Path([string]$path) {
    # Only me, SYSTEM and Administrators; no inherited rules. icacls /grant:r only
    # replaces rules for the accounts it names, so any other explicit rule (left on
    # an older .env) is removed after. Set-Acl is not used: it needs admin rights.
    $inherit = if (Test-Path $path -PathType Container) { '(OI)(CI)' } else { '' }
    $keep = @([Security.Principal.WindowsIdentity]::GetCurrent().User.Value, 'S-1-5-18', 'S-1-5-32-544')
    icacls $path /inheritance:r /grant:r "*$($keep[0]):$($inherit)F" "*S-1-5-18:$($inherit)F" "*S-1-5-32-544:$($inherit)F" | Out-Null
    if ($LASTEXITCODE -ne 0) { Fail "could not restrict access to $path" }
    $others = (Get-Acl $path).GetAccessRules($true, $false, [Security.Principal.SecurityIdentifier]) |
        ForEach-Object { $_.IdentityReference.Value } | Where-Object { $_ -notin $keep } | Select-Object -Unique
    foreach ($sid in $others) {
        icacls $path /remove:g "*$sid" /remove:d "*$sid" | Out-Null
        if ($LASTEXITCODE -ne 0) { Fail "could not remove access for $sid on $path" }
    }
}

function Read-EnvFile {
    $e = @{}
    Get-Content $EnvFile | Where-Object { $_ -match '^\s*([A-Z_]+)=(.*)$' } | ForEach-Object { $e[$Matches[1]] = $Matches[2] }
    $e
}

# 18 random characters + one of each class, so GoTrue's password rules always pass.
function New-TempPassword {
    $b = New-Object byte[] 14
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
    (ConvertTo-B64Url $b) + 'aA1!'
}

function Test-Email($email) {
    if ($email -notmatch '^[^@\s''"\\]+@[^@\s''"\\]+\.[^@\s''"\\]+$') { Fail "'$email' is not an e-mail address." }
}

# Calls GoTrue's admin API from inside the web container. The service key and the
# body both go in through stdin (first line = key), never on the host's command line.
# No double quotes inside the sh script: Windows PowerShell 5.1 mangles them. It also
# puts a BOM before stdin, so tr keeps only JWT characters.
function Invoke-AuthAdmin([string]$method, [string]$path, [hashtable]$body) {
    $key = (Read-EnvFile)['SERVICE_ROLE_KEY']
    $json = $body | ConvertTo-Json -Compress
    $out = "$key`n$json" | docker compose exec -T web sh -c "read -r k; k=`$(echo `$k | tr -cd A-Za-z0-9._-); curl -sS -X $method http://auth:9999$path --oauth2-bearer `$k -H 'Content-Type: application/json' --data-binary @-"
    if ($LASTEXITCODE -ne 0) { Fail "auth service call failed" }
    $r = $out | ConvertFrom-Json
    if (-not $r.id) { Fail "auth service said: $out" }
    $r
}

function Get-UserId([string]$email) {
    $id = Psql -tA -v "email=$email" -c "select id from auth.users where lower(email) = lower(:'email')"
    if (-not $id) { Fail "no account with e-mail $email" }
    "$id".Trim()
}

function Show-Password($email, $pw) {
    Write-Host "`n  E-mail:             $email"
    Write-Host "  One-time password:  $pw" -ForegroundColor Yellow
    Write-Host "  Give this to the user privately. SURYA makes them pick a new password at first sign-in."
}

function Add-SuryaUser([string]$email, [string]$role) {
    Test-Email $email
    $role = $Roles | Where-Object { $_ -eq $role }
    if (-not $role) { Fail "role must be one of: $($Roles -join ', ')" }
    $pw = New-TempPassword
    $u = Invoke-AuthAdmin POST /admin/users @{ email = $email; password = $pw; email_confirm = $true }
    # The on_auth_user_created trigger already made the DefaultUser role + profile rows.
    Psql -v "uid=$($u.id)" -v "role=$role" -c "insert into public.user_roles (user_id, role) values (:'uid'::uuid, :'role') on conflict do nothing;
             update public.user_profiles set active_role = :'role', must_change_password = true where user_id = :'uid'::uuid;" | Out-Null
    Write-Host "Account made with role $role."
    Show-Password $email $pw
}

function Install {
    Step 'Checking Docker'
    docker info --format '{{.ServerVersion}}' | Out-Null
    if ($LASTEXITCODE -ne 0) { Fail 'Docker is not running. Start Docker Desktop (or the Docker service) and try again.' }

    if (-not (Test-Path $EnvFile)) {
        Step 'First install: making secrets'
        if (-not $ServerName) {
            $ips = [Net.Dns]::GetHostAddresses([Net.Dns]::GetHostName()) |
                Where-Object { $_.AddressFamily -eq 'InterNetwork' -and "$_" -notmatch '^(127\.|169\.254\.)' }
            Write-Host "Lab PCs open SURYA at https://<server name>. This server's IPs: $($ips -join ', ')"
            $ServerName = Read-Host "Server name or IP [$($env:COMPUTERNAME)]"
            if (-not $ServerName) { $ServerName = $env:COMPUTERNAME }
        }
        $jwt = New-Hex 32
        # Lock the file while it is still empty, then write the secrets into it.
        New-Item -ItemType File -Force $EnvFile | Out-Null
        Protect-Path $EnvFile
        @(
            '# SURYA pilot secrets. Made by surya.ps1. Keep private, never commit, keep a copy with backups.'
            "SERVER_NAME=$ServerName"
            "SITE_URL=https://$ServerName"
            "POSTGRES_PASSWORD=$(New-Hex 24)"
            "JWT_SECRET=$jwt"
            "ANON_KEY=$(New-ApiKey 'anon' $jwt)"
            "SERVICE_ROLE_KEY=$(New-ApiKey 'service_role' $jwt)"
            'RAG_URL='
        ) | Set-Content -Encoding ASCII $EnvFile
        Write-Host "Saved $EnvFile"
    }
    Protect-Path $EnvFile   # also tightens a .env made by an older version of this script
    New-Item -ItemType Directory -Force (Join-Path $PSScriptRoot 'certs') | Out-Null

    Step 'Building the app and starting services (first time: 5-15 minutes)'
    Dc up -d --build --wait

    Step 'Applying database migrations'
    Psql -c 'set client_min_messages = warning' -c 'create schema if not exists supabase_migrations;
             create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);' | Out-Null
    $applied = @(Psql -tA -c 'select version from supabase_migrations.schema_migrations')
    $files = Get-ChildItem (Join-Path $Repo 'supabase\migrations\*.sql') | Sort-Object Name
    foreach ($f in $files) {
        $version, $name = $f.BaseName -split '_', 2
        if ($applied -contains $version) { continue }
        Write-Host "  $($f.Name)"
        # One transaction per file: the file and its tracking row land together or not at all.
        Psql -1 -c 'set client_min_messages = warning' -f "/surya/migrations/$($f.Name)" -c "insert into supabase_migrations.schema_migrations (version, name) values ('$version', '$name')" | Out-Null
    }
    Write-Host "  $($files.Count) migrations in place."

    Step 'Loading start-up data'
    foreach ($f in Get-ChildItem (Join-Path $Repo 'supabase\seed\*.sql') | Sort-Object Name) {
        Write-Host "  $($f.Name)"
        Psql -c 'set client_min_messages = warning' -f "/surya/seed/$($f.Name)" | Out-Null
    }

    $admins = Psql -tA -c "select count(*) from public.user_roles where role = 'MasterAdmin'"
    if ("$admins".Trim() -eq '0') {
        Step 'Making the first administrator (MasterAdmin)'
        if (-not $AdminEmail) { $AdminEmail = Read-Host 'Administrator e-mail' }
        Add-SuryaUser $AdminEmail 'MasterAdmin'
    }

    $e = Read-EnvFile
    Step 'Done'
    Write-Host "SURYA is running at $($e['SITE_URL'])" -ForegroundColor Green
    Write-Host 'The first visit shows a certificate warning. Choose Advanced > Continue. See deploy\pilot\README.md.'
}

function Protect-EnvBackup([string]$src, [string]$dest) {
    Add-Type -AssemblyName System.Security
    $raw = [IO.File]::ReadAllBytes($src)
    $enc = [Security.Cryptography.ProtectedData]::Protect($raw, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
    [IO.File]::WriteAllBytes($dest, $enc)
    Protect-Path $dest
}

function Unprotect-EnvBackup([string]$src, [string]$dest) {
    Add-Type -AssemblyName System.Security
    $enc = [IO.File]::ReadAllBytes($src)
    $raw = [Security.Cryptography.ProtectedData]::Unprotect($enc, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
    [IO.File]::WriteAllBytes($dest, $raw)
    Protect-Path $dest
}

function Backup {
    $dir = New-Item -ItemType Directory -Force (Join-Path $PSScriptRoot 'backups')
    Protect-Path $dir.FullName
    $stamp = Get-Date -Format 'yyyyMMdd-HHmm'
    Step "Backup $stamp (logical pg_dump first, then offline volume snapshot)"
    $dumpPath = Join-Path $dir "db-$stamp.dump"
    New-Item -ItemType File -Force $dumpPath | Out-Null
    Protect-Path $dumpPath
    docker compose exec -T db pg_dump -U postgres -d postgres -Fc -f "/tmp/surya-$stamp.dump"
    if ($LASTEXITCODE -ne 0) { Fail 'pg_dump failed' }
    $dbCid = (docker compose ps -q db).Trim()
    docker cp "${dbCid}:/tmp/surya-$stamp.dump" $dumpPath
    $cpExit = $LASTEXITCODE
    docker compose exec -T db rm -f "/tmp/surya-$stamp.dump" | Out-Null
    if ($cpExit -ne 0) { Fail 'failed to copy pg_dump archive from db container' }
    Protect-Path $dumpPath
    Dc stop
    try {
        foreach ($v in 'db-data', 'storage-data') {
            docker run --rm -v "surya_${v}:/v:ro" -v "$($dir.FullName):/b" alpine tar czf "/b/$v-$stamp.tgz" -C /v .
            if ($LASTEXITCODE -ne 0) { Fail "backup of $v failed" }
        }
        Protect-EnvBackup $EnvFile (Join-Path $dir "env-$stamp.dpapi")
    }
    finally { Dc start }
    Write-Host "Saved to $($dir.FullName) (volumes + db-$stamp.dump + env-$stamp.dpapi). Copy this folder to another disk too." -ForegroundColor Green
}

function Restore-Drill([string]$stamp) {
    $dir = Join-Path $PSScriptRoot 'backups'
    $tmpDump = $null
    $scratch = "surya-restore-drill-$(Get-Date -Format 'yyyyMMddHHmmss')"
    $tables = @('auth.users', 'public.user_roles', 'public.staff', 'public.projects', 'supabase_migrations.schema_migrations')

    try {
        if ($stamp) {
            $dumpFile = Join-Path $dir "db-$stamp.dump"
            if (-not (Test-Path $dumpFile)) { Fail "missing logical dump: $dumpFile (run .\surya.ps1 backup first)" }
            $dpapi = Join-Path $dir "env-$stamp.dpapi"
            if (Test-Path $dpapi) {
                Step "Verifying DPAPI env backup ($stamp)"
                $tmpEnv = Join-Path $env:TEMP "surya-env-check-$stamp.tmp"
                try {
                    Unprotect-EnvBackup $dpapi $tmpEnv
                    Write-Host '  env-*.dpapi decrypted OK (contents not printed).' -ForegroundColor Green
                } finally {
                    Remove-Item $tmpEnv -Force -ErrorAction SilentlyContinue
                }
            }
        } else {
            Step 'Taking live pg_dump snapshot for non-destructive restore drill'
            $tmpDump = Join-Path $env:TEMP "surya-drill-$(Get-Date -Format 'yyyyMMddHHmmss').dump"
            docker compose exec -T db pg_dump -U postgres -d postgres -Fc -f '/tmp/surya-drill.dump'
            if ($LASTEXITCODE -ne 0) { Fail 'pg_dump failed' }
            $dbCid = (docker compose ps -q db).Trim()
            docker cp "${dbCid}:/tmp/surya-drill.dump" $tmpDump
            $cpExit = $LASTEXITCODE
            docker compose exec -T db rm -f '/tmp/surya-drill.dump' | Out-Null
            if ($cpExit -ne 0) { Fail 'failed to copy pg_dump archive from db container' }
            $dumpFile = $tmpDump
        }

        Step "Starting isolated scratch Postgres container ($scratch)"
        $pw = New-Hex 16
        docker run -d --name $scratch -e "POSTGRES_PASSWORD=$pw" -e 'POSTGRES_DB=postgres' supabase/postgres:17.6.1.136 | Out-Null
        if ($LASTEXITCODE -ne 0) { Fail 'could not start scratch postgres container' }

        $ready = $false
        for ($i = 0; $i -lt 30; $i++) {
            docker exec $scratch pg_isready -U postgres -h localhost *> $null
            if ($LASTEXITCODE -eq 0) { $ready = $true; break }
            Start-Sleep -Seconds 2
        }
        if (-not $ready) { Fail 'scratch postgres container did not become ready in time' }

        Step 'Restoring archive into scratch container'
        docker cp $dumpFile "${scratch}:/tmp/drill.dump"
        if ($LASTEXITCODE -ne 0) { Fail 'failed to copy dump into scratch container' }
        docker exec $scratch pg_restore -U postgres -d postgres --no-owner --clean --if-exists /tmp/drill.dump *> $null
        if ($LASTEXITCODE -ne 0) { Write-Host '  Note: pg_restore exited non-zero (often benign extension/role warnings); checking table counts.' -ForegroundColor Yellow }

        Step 'Comparing row counts (live vs restored)'
        $failed = $false
        foreach ($t in $tables) {
            $liveCount = (Psql -tA -c "select count(*) from $t").Trim()
            $restoredCount = (docker exec $scratch psql -U postgres -h localhost -d postgres -tA -c "select count(*) from $t" 2>$null).Trim()
            $ok = ($liveCount -eq $restoredCount) -and ($restoredCount -match '^\d+$')
            if ($ok) {
                Write-Host "  [PASS] $t : live=$liveCount restored=$restoredCount" -ForegroundColor Green
            } else {
                Write-Host "  [FAIL] $t : live=$liveCount restored=$restoredCount" -ForegroundColor Red
                $failed = $true
            }
        }
        if ($failed) { Fail 'restore drill row-count mismatch' }
        Write-Host "`nRestore drill PASSED." -ForegroundColor Green
    } finally {
        docker rm -f $scratch *> $null
        if ($tmpDump) { Remove-Item $tmpDump -Force -ErrorAction SilentlyContinue }
    }
}

function Verify-Tls {
    $cert = Join-Path $PSScriptRoot 'certs\surya.crt'
    $key = Join-Path $PSScriptRoot 'certs\surya.key'
    Step 'Checking certificate files'
    if (-not (Test-Path $cert) -or -not (Test-Path $key)) { Fail 'missing deploy\pilot\certs\surya.crt or surya.key' }
    docker compose exec -T web openssl x509 -in /etc/nginx/certs/surya.crt -noout -subject -issuer -dates
    if ($LASTEXITCODE -ne 0) { Fail 'could not parse /etc/nginx/certs/surya.crt' }

    Step 'Validating nginx configuration'
    docker compose exec -T web nginx -t
    if ($LASTEXITCODE -ne 0) { Fail 'nginx -t failed' }

    Step 'Checking HTTPS security headers'
    $headers = docker compose exec -T web curl -sSIk https://localhost/
    if ($LASTEXITCODE -ne 0) { Fail 'HTTPS probe to https://localhost/ failed' }
    $required = @('Strict-Transport-Security', 'Content-Security-Policy', 'X-Frame-Options', 'X-Content-Type-Options', 'Referrer-Policy', 'Permissions-Policy')
    $missing = @()
    foreach ($h in $required) {
        if ($headers -match "(?im)^${h}:") {
            Write-Host "  [PASS] $h present" -ForegroundColor Green
        } else {
            Write-Host "  [WARN] $h missing" -ForegroundColor Yellow
            $missing += $h
        }
    }

    Step 'Verifying /auth/v1/admin/ is blocked (403)'
    $code = (docker compose exec -T web curl -sSk -o /dev/null -w '%{http_code}' https://localhost/auth/v1/admin/).Trim()
    if ($code -ne '403') { Fail "expected 403 on /auth/v1/admin/, got $code" }
    Write-Host "  [PASS] /auth/v1/admin/ returned 403" -ForegroundColor Green

    if ($missing.Count -gt 0) {
        Fail "TLS check finished with missing header(s): $($missing -join ', ') (uncomment HSTS in deploy/pilot/nginx.conf once Institute-CA cert is installed)"
    }
    Write-Host "`nTLS and security header verification PASSED." -ForegroundColor Green
}

function Restore([string]$stamp) {
    $dir = Join-Path $PSScriptRoot 'backups'
    if (-not $stamp -or -not (Test-Path (Join-Path $dir "db-data-$stamp.tgz"))) {
        Get-ChildItem $dir -Filter 'db-data-*.tgz' -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "  $($_.Name -replace '^db-data-|\.tgz$')" }
        Fail 'give one of the backup stamps above: .\surya.ps1 restore <stamp>'
    }
    if ((Read-Host "This replaces ALL current SURYA data with backup $stamp. Type YES to go on") -cne 'YES') { exit 1 }
    Dc stop
    foreach ($v in 'db-data', 'storage-data') {
        docker run --rm -v "surya_${v}:/v" -v "$((Resolve-Path $dir).Path):/b:ro" alpine sh -c "find /v -mindepth 1 -delete && tar xzf /b/$v-$stamp.tgz -C /v"
        if ($LASTEXITCODE -ne 0) { Fail "restore of $v failed" }
    }
    # The database keeps the passwords and keys it was made with, so the secrets must match.
    $dpapi = Join-Path $dir "env-$stamp.dpapi"
    $legacy = Join-Path $dir "env-$stamp.txt"
    if (Test-Path $dpapi) {
        Unprotect-EnvBackup $dpapi $EnvFile
    } elseif (Test-Path $legacy) {
        Copy-Item $legacy $EnvFile -Force
        Protect-Path $EnvFile
    } else {
        Fail "missing encrypted env backup for stamp $stamp"
    }
    Dc up -d --build --wait
    Write-Host "Backup $stamp is back." -ForegroundColor Green
}

switch ($Command) {
    'install' { Install }
    'add-user' {
        if (-not $Arg1 -or -not $Arg2) { Fail "usage: .\surya.ps1 add-user <email> <role>   roles: $($Roles -join ', ')" }
        Add-SuryaUser $Arg1 $Arg2
    }
    'reset-password' {
        if (-not $Arg1) { Fail 'usage: .\surya.ps1 reset-password <email>' }
        Test-Email $Arg1
        $id = Get-UserId $Arg1
        $pw = New-TempPassword
        Invoke-AuthAdmin PUT "/admin/users/$id" @{ password = $pw } | Out-Null
        Psql -v "uid=$id" -c "update public.user_profiles set must_change_password = true where user_id = :'uid'::uuid" | Out-Null
        Show-Password $Arg1 $pw
    }
    'backup' { Backup }
    'restore' { Restore $Arg1 }
    'restore-drill' { Restore-Drill $Arg1 }
    'verify-tls' { Verify-Tls }
}
