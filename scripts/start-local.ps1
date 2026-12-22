# Start EVOLVE locally. Docker Desktop, Python and Node must be installed.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
foreach ($package in @('.', 'trusted-engine/apps/orchestrator', 'trusted-engine/apps/web')) {
    if (-not (Test-Path (Join-Path $package 'node_modules'))) {
        npm.cmd --prefix $package ci --ignore-scripts
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
}
python -c 'import z3' 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host 'Install the verifier once: python -m pip install -r trusted-engine/verification/requirements.txt'
    exit 1
}
docker pull 'python@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016'
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
docker build -f deploy/Dockerfile.backend -t evolve-next-local .
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$existing = docker ps -a --filter 'name=^/evolve-next-product$' --format '{{.Names}}'
if ($existing) {
    docker start evolve-next-product | Out-Null
    Write-Host 'Using the existing backend container. Preserve its data volume before recreating it after upgrades.'
} else {
    docker run -d --name evolve-next-product -p 127.0.0.1:8004:8000 --memory 2g --cpus 2 --pids-limit 256 --security-opt no-new-privileges -v evolve-next-data:/app/backend/data evolve-next-local | Out-Null
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
$labAvailable = $false
try { $labAvailable = (Invoke-WebRequest 'http://localhost:3003' -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200 } catch {}
if (-not $labAvailable) {
    New-Item -ItemType Directory -Force 'trusted-engine/runs' | Out-Null
    Start-Process -FilePath (Get-Command python).Source -ArgumentList @('scripts/start_trusted.py') -WorkingDirectory (Get-Location).Path -WindowStyle Hidden -RedirectStandardOutput 'trusted-engine/runs/launcher.log' -RedirectStandardError 'trusted-engine/runs/launcher-error.log'
}
$env:EVOLVE_API_URL = 'http://127.0.0.1:8004'
$env:EVOLVE_DIST_DIR = '.next-product'
Write-Host 'Open http://localhost:3004 . The restricted repository lab is at http://localhost:3003.'
Write-Host 'Press Ctrl+C to stop the web server. The backend and repository lab continue running.'
npm.cmd run dev -- -H 127.0.0.1 -p 3004
