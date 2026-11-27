<#
.SYNOPSIS
    Runs the complete RestoFlow automated verification suite:
      1. Silent Thermal Print Bridge unit & socket tests (ESC/POS + Arabic BiDi + QR + Spooler)
      2. Backend FastAPI & Domain pytest suite (RLS, Egypt Tax Waterfall, BOM/Sub-Recipes, InstaPay, AI)
      3. Frontend TypeScript check (`tsc --noEmit`) & Next.js production build (`npm run build`)

.EXAMPLE
    .\scripts\run-tests.ps1
    .\scripts\run-tests.ps1 -SkipFrontendBuild
#>
param(
    [switch]$SkipFrontendBuild
)

$ErrorActionPreference = "Stop"
$RootDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$FailedSuites = @()

Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host "  RestoFlow — Full-Stack Automated Test & Verification Runner     " -ForegroundColor Cyan
Write-Host "==================================================================" -ForegroundColor Cyan

# ------------------------------------------------------------------------------
# 1. Print Bridge Unit Tests
# ------------------------------------------------------------------------------
Write-Host "`n[1/3] Running Silent Thermal Print Bridge Tests (ESC/POS, Arabic Shaper, TCP 9100 & WS)..." -ForegroundColor Yellow
Push-Location $RootDir
try {
    python -m unittest discover -s "$RootDir\print-bridge\tests" -p "test_*.py" -v
    if ($LASTEXITCODE -ne 0) {
        $FailedSuites += "Print Bridge Tests"
    } else {
        Write-Host "[PASS] Print Bridge unit tests passed!" -ForegroundColor Green
    }
} finally {
    Pop-Location
}

# ------------------------------------------------------------------------------
# 2. Backend Pytest Suite
# ------------------------------------------------------------------------------
Write-Host "`n[2/3] Running Backend Pytest Suite (Multi-Tenancy, Catalog, Orders, Inventory/BOM, Payments & AI)..." -ForegroundColor Yellow
$BackendDir = Join-Path $RootDir "backend"
$VenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"
$PythonExe = if (Test-Path $VenvPython) { $VenvPython } else { "python" }

if (Test-Path (Join-Path $BackendDir "tests")) {
    Push-Location $BackendDir
    try {
        & $PythonExe -m pytest tests -v
        if ($LASTEXITCODE -ne 0) {
            $FailedSuites += "Backend Pytest Suite"
        } else {
            Write-Host "[PASS] Backend pytest suite passed!" -ForegroundColor Green
        }
    } finally {
        Pop-Location
    }
} else {
    Write-Host "[SKIP] backend/tests directory not found." -ForegroundColor DarkYellow
}

# ------------------------------------------------------------------------------
# 3. Frontend TypeScript & Production Build
# ------------------------------------------------------------------------------
Write-Host "`n[3/3] Running Frontend TypeScript Verification & Next.js Build..." -ForegroundColor Yellow
$FrontendDir = Join-Path $RootDir "frontend"
if (Test-Path (Join-Path $FrontendDir "package.json")) {
    Push-Location $FrontendDir
    try {
        npx tsc --noEmit
        if ($LASTEXITCODE -ne 0) {
            $FailedSuites += "Frontend TypeScript Check (tsc --noEmit)"
        } else {
            Write-Host "[PASS] Frontend TypeScript check passed with zero errors!" -ForegroundColor Green
        }

        if (-not $SkipFrontendBuild) {
            npm run build
            if ($LASTEXITCODE -ne 0) {
                $FailedSuites += "Frontend Production Build (npm run build)"
            } else {
                Write-Host "[PASS] Frontend production build succeeded!" -ForegroundColor Green
            }
        }
    } finally {
        Pop-Location
    }
} else {
    Write-Host "[SKIP] frontend/package.json not found." -ForegroundColor DarkYellow
}

# ------------------------------------------------------------------------------
# Summary
# ------------------------------------------------------------------------------
Write-Host "`n==================================================================" -ForegroundColor Cyan
if ($FailedSuites.Count -gt 0) {
    Write-Host ("FAILED SUITES: " + ($FailedSuites -join ", ")) -ForegroundColor Red
    exit 1
} else {
    Write-Host "ALL RESTOFLOW VERIFICATION SUITES PASSED 100%!" -ForegroundColor Green
    exit 0
}
