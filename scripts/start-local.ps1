# Start the local demo on ports 3002 and 8002. Docker Desktop must be running.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
if (-not (Test-Path 'node_modules/next')) { npm.cmd ci; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } }
docker build -f deploy/Dockerfile.backend -t evolve-next-local .
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$existing = docker ps -a --filter 'name=^/evolve-next-local$' --format '{{.Names}}'
if ($existing) { docker start evolve-next-local } else {
    docker run -d --name evolve-next-local -p 127.0.0.1:8002:8000 --memory 2g --cpus 2 --pids-limit 256 --security-opt no-new-privileges -v evolve-next-data:/app/backend/data evolve-next-local
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
$env:EVOLVE_API_URL = 'http://127.0.0.1:8002'
Write-Host 'Open http://localhost:3002 . Press Ctrl+C to stop the web server.'
npm.cmd run dev -- -p 3002
