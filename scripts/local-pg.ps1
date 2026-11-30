param(
    [Parameter(Position = 0)]
    [ValidateSet("start", "stop", "status")]
    [string]$Action = "start"
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$LocalDir = Join-Path $RootDir ".local"
$PgData = Join-Path $LocalDir "pgdata"
$PgLog = Join-Path $LocalDir "pg.log"
$PgCtlOut = Join-Path $LocalDir "pgctl.out.log"
$PgCtlErr = Join-Path $LocalDir "pgctl.err.log"
$Port = 55432
$PgUser = "viora"
$PgPass = "viora_dev_pass"

function Resolve-PgBin {
    $initdb = Get-Command initdb -ErrorAction SilentlyContinue
    if ($initdb) {
        return Split-Path -Parent $initdb.Source
    }
    $fallback = "C:\Program Files\PostgreSQL\18\bin"
    if (Test-Path (Join-Path $fallback "initdb.exe")) {
        return $fallback
    }
    throw "PostgreSQL binaries (initdb, pg_ctl, psql) not found in PATH or '$fallback'."
}

$PgBin = Resolve-PgBin
$InitDb = Join-Path $PgBin "initdb.exe"
$PgCtl = Join-Path $PgBin "pg_ctl.exe"
$Psql = Join-Path $PgBin "psql.exe"
$PgIsReady = Join-Path $PgBin "pg_isready.exe"

if ($Action -eq "status") {
    if (-not (Test-Path $PgData)) {
        Write-Host "Local PostgreSQL cluster not initialized at $PgData"
        exit 0
    }
    & $PgIsReady -h localhost -p $Port -U $PgUser
    exit $LASTEXITCODE
}

if ($Action -eq "stop") {
    if (Test-Path $PgData) {
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        & $PgIsReady -h localhost -p $Port -U $PgUser | Out-Null
        if ($LASTEXITCODE -eq 0) {
            & $PgCtl -D $PgData stop -m fast | Out-Null
        } else {
            Write-Host "Local PostgreSQL cluster is already stopped."
        }
        $ErrorActionPreference = $prevPref
    }
    exit 0
}

if (-not (Test-Path $LocalDir)) {
    New-Item -ItemType Directory -Path $LocalDir | Out-Null
}

if (-not (Test-Path (Join-Path $PgData "PG_VERSION"))) {
    Write-Host "Initializing local PostgreSQL cluster at $PgData ..."
    $PwFile = Join-Path $LocalDir "pg_pw.txt"
    [System.IO.File]::WriteAllText($PwFile, $PgPass)
    try {
        & $InitDb -D $PgData -U $PgUser --pwfile=$PwFile --encoding=UTF8 --locale=C --auth=scram-sha-256 | Out-Null
    }
    finally {
        Remove-Item $PwFile -ErrorAction SilentlyContinue
    }
    Add-Content -Path (Join-Path $PgData "postgresql.conf") -Value "`nport = $Port`nlisten_addresses = 'localhost'`n"
}

& $PgIsReady -h localhost -p $Port -U $PgUser | Out-Null
$Running = ($LASTEXITCODE -eq 0)

if (-not $Running) {
    Write-Host "Starting local PostgreSQL cluster on port $Port ..."
    # Remove stale postmaster.pid if previous run terminated abruptly
    $PidFile = Join-Path $PgData "postmaster.pid"
    if (Test-Path $PidFile) {
        $oldPid = Get-Content $PidFile -TotalCount 1 -ErrorAction SilentlyContinue
        if ($oldPid -and -not (Get-Process -Id ([int]$oldPid) -ErrorAction SilentlyContinue)) {
            Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
        }
    }

    $proc = Start-Process -FilePath $PgCtl -ArgumentList "`"-D`" `"$PgData`" `"-l`" `"$PgLog`" start" -WindowStyle Hidden -RedirectStandardOutput $PgCtlOut -RedirectStandardError $PgCtlErr -PassThru
    $deadline = (Get-Date).AddSeconds(20)
    while ((Get-Date) -lt $deadline) {
        & $PgIsReady -h localhost -p $Port -U $PgUser | Out-Null
        if ($LASTEXITCODE -eq 0) {
            $Running = $true
            break
        }
        Start-Sleep -Milliseconds 300
    }
    if (-not $Running) {
        throw "PostgreSQL did not become ready on port $Port. Check $PgLog"
    }
}

$env:PGPASSWORD = $PgPass
foreach ($db in @("viora_bills", "viora_bills_test")) {
    $exists = & $Psql -h localhost -p $Port -U $PgUser -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$db'"
    if ($exists -ne "1") {
        Write-Host "Creating database '$db' ..."
        & $Psql -h localhost -p $Port -U $PgUser -d postgres -c "CREATE DATABASE $db;" | Out-Null
    }
}
$env:PGPASSWORD = ""
Write-Host "PostgreSQL ready at postgresql://${PgUser}:****@localhost:${Port}/viora_bills"
