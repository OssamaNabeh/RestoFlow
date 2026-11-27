<#
.SYNOPSIS
    Starts the complete RestoFlow stack on Windows (Backend API + Silent Thermal Print Bridge + Next.js Frontend)
    or via Docker Compose when `-Docker` is passed.

.EXAMPLE
    .\scripts\start-all.ps1
    .\scripts\start-all.ps1 -Docker
#>
param(
    [switch]$Docker,
    [int]$BackendPort = 8000,
    [int]$PrintBridgePort = 9123,
    [int]$FrontendPort = 3000
)

$ErrorActionPreference = "Stop"
$RootDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host "  RestoFlow — Restaurant Management & Direct Ordering OS (Egypt)  " -ForegroundColor Cyan
Write-Host "==================================================================" -ForegroundColor Cyan

if ($Docker) {
    Write-Host "[Docker Mode] Building and launching Postgres 16, Redis 7, Backend, Frontend & Print Bridge..." -ForegroundColor Yellow
    Push-Location $RootDir
    try {
        if (-not (Test-Path ".env") -and (Test-Path ".env.example")) {
            Copy-Item ".env.example" ".env"
            Write-Host "Created .env from .env.example" -ForegroundColor Green
        }
        docker compose up --build
    } finally {
        Pop-Location
    }
    exit $LASTEXITCODE
}

$BackendDir = Join-Path $RootDir "backend"
$PrintBridgeScript = Join-Path $RootDir "print-bridge\bridge_server.py"
$FrontendDir = Join-Path $RootDir "frontend"
$VenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"

# 1. Ensure Backend Python virtualenv exists
if (-not (Test-Path $VenvPython)) {
    Write-Host "[1/3] Creating backend Python virtual environment (.venv)..." -ForegroundColor Yellow
    Push-Location $BackendDir
    try {
        python -m venv .venv
        & $VenvPython -m pip install -r requirements.txt
    } finally {
        Pop-Location
    }
}

# 2. Launch FastAPI Backend (Port 8000)
Write-Host "[1/3] Starting FastAPI Backend on http://localhost:$BackendPort ..." -ForegroundColor Green
$BackendCmd = "Set-Location '$BackendDir'; `$env:AUTO_CREATE_TABLES='true'; `$env:AUTO_SEED_DEMO='true'; `$env:SEED_DEMO_DATA='true'; & '$VenvPython' -m uvicorn app.main:app --reload --host 127.0.0.1 --port $BackendPort"
$BackendProc = Start-Process powershell -ArgumentList "-NoExit", "-Command", $BackendCmd -PassThru

# 3. Launch Silent Thermal Print Bridge (Port 9123)
Write-Host "[2/3] Starting Silent Thermal Print Bridge (ESC/POS) on http://127.0.0.1:$PrintBridgePort ..." -ForegroundColor Green
$BridgeCmd = "Set-Location '$RootDir'; `$env:PRINT_BRIDGE_PORT='$PrintBridgePort'; `$env:SIMULATE_PRINTER='true'; python '$PrintBridgeScript'"
$BridgeProc = Start-Process powershell -ArgumentList "-NoExit", "-Command", $BridgeCmd -PassThru

# 4. Install Frontend dependencies if needed & launch Next.js (Port 3000)
if (-not (Test-Path (Join-Path $FrontendDir "node_modules"))) {
    Write-Host "[3/3] Installing Frontend npm packages..." -ForegroundColor Yellow
    Push-Location $FrontendDir
    try {
        npm install
    } finally {
        Pop-Location
    }
}

Write-Host "[3/3] Starting Next.js RTL Frontend on http://localhost:$FrontendPort ..." -ForegroundColor Green
$FrontendCmd = "Set-Location '$FrontendDir'; `$env:NEXT_PUBLIC_API_URL='http://localhost:$BackendPort/api/v1'; `$env:NEXT_PUBLIC_PRINT_BRIDGE_URL='http://127.0.0.1:$PrintBridgePort'; npm run dev -- -p $FrontendPort"
$FrontendProc = Start-Process powershell -ArgumentList "-NoExit", "-Command", $FrontendCmd -PassThru

Write-Host ""
Write-Host "All RestoFlow services launched in dedicated PowerShell windows!" -ForegroundColor Cyan
Write-Host "  * Executive Portal & Admin : http://localhost:$FrontendPort" -ForegroundColor White
Write-Host "  * Quick POS & Call Center  : http://localhost:$FrontendPort/pos" -ForegroundColor White
Write-Host "  * Real-Time Kitchen (KDS)  : http://localhost:$FrontendPort/kds" -ForegroundColor White
Write-Host "  * Direct Storefront        : http://localhost:$FrontendPort/store/demo-grill" -ForegroundColor White
Write-Host "  * FastAPI Docs (Swagger)   : http://localhost:$BackendPort/docs" -ForegroundColor White
Write-Host "  * Print Bridge Status      : http://127.0.0.1:$PrintBridgePort/status" -ForegroundColor White
Write-Host "  * Spooled Thermal Receipts : $RootDir\print-bridge\spool" -ForegroundColor White
Write-Host "  (PIDs -> Backend: $($BackendProc.Id), PrintBridge: $($BridgeProc.Id), Frontend: $($FrontendProc.Id))" -ForegroundColor DarkGray
