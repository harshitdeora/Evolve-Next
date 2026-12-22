# Deploying EVOLVE (Linux server)

The point of deployment: the evolution run continues on the server while your own
computer is off. EVOLVE runs are OS processes on the server — they stop only if the
server stops.

## Option A — Docker Compose (recommended)

```bash
git clone <your-repo> evolve && cd evolve
cp .env.example .env        # fill GITHUB_TOKEN / SONAR_TOKEN as needed
docker compose -f deploy/docker-compose.yml up -d --build
# app:  http://server:3000   API: http://server:8000
```

- `restart: unless-stopped` brings the stack back after server reboots.
- `evolve-data` volume persists `backend/data/` (SQLite evidence, checkpoints, patches).
- Health checks gate the frontend on backend readiness.
- Security: the backend container runs as non-root `evolve` user; candidate execution
  uses subprocess rlimits inside the container. For hardened isolation, run the backend
  with `--cap-drop=ALL`, `--pids-limit`, `--memory`, `--cpus` and a read-only root FS.

## Option B — bare metal / WSL2

```bash
# one-time
python3 -m venv .venv && source .venv/bin/activate
pip3 install -r backend/requirements.txt
npm install
cp .env.example .env

# run under systemd (survives logout)
sudo tee /etc/systemd/system/evolve-backend.service >/dev/null <<'UNIT'
[Unit]
Description=EVOLVE API + orchestrator
After=network.target
[Service]
WorkingDirectory=/opt/evolve
Environment=PYTHONPATH=/opt/evolve
ExecStart=/opt/evolve/.venv/bin/python3 -m backend.evolve.api --host 0.0.0.0 --port 8000
Restart=always
User=evolve
[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl enable --now evolve-backend

# frontend (pm2 or systemd, same pattern)
npx pm2 start "npx next start -p 3000" --name evolve-web && npx pm2 save
```

Windows users: use WSL2 with the same commands (Docker Desktop optional).

## Overnight run checklist

1. Start the stack on the server; open `http://server:3000`.
2. Connect `demo:dataforge` (or a public GitHub repo), configure the six-hour preset.
3. Start Evolution, then close your laptop — the worker is a server process.
4. In the morning: open the Morning Report page and the Draft PR page.
5. Crash recovery: kill -9 the worker process on the server at any time; the watchdog
   respawns it from the last durable checkpoint within seconds (the UI "Crash test"
   button does exactly this from the browser).

## Honest scope note

A run executes on the machine that hosts the stack. Local laptop runs stop when the
laptop sleeps; that is precisely why the server deployment exists. No claims are made
beyond that.
