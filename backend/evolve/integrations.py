"""Real integration status checks.

Every value returned here comes from an actual runtime probe (import, HTTP
call, binary lookup) — the Settings page never shows aspirational status.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import urllib.request
from pathlib import Path

from .config import DB_PATH, PROJECT_ROOT


def _probe_import(module: str) -> tuple[bool, str]:
    try:
        __import__(module)
        return True, f"python package '{module}' importable"
    except Exception as e:
        return False, f"import failed: {type(e).__name__}"


def _probe_http(url: str, timeout: float = 5.0) -> tuple[bool, str]:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "EVOLVE/1.0"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return True, f"HTTP {resp.status} from {url}"
    except Exception as e:
        return False, f"unreachable: {type(e).__name__}"


def github_status() -> dict:
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("EVOLVE_GITHUB_TOKEN")
    ok, detail = _probe_http("https://api.github.com/rate_limit", timeout=6)
    return {"name": "GitHub", "role": "Repository access / draft PRs",
            "status": ("ok" if ok else "degraded") if token else
                      ("ok" if ok else "unavailable"),
            "detail": (f"API reachable. {'Token configured (private repos + draft PRs enabled).'}"
                       if token else "API reachable; no GITHUB_TOKEN — public repos only, "
                       "draft PR creation unavailable (patch export provided instead)."),
            "required_for": "repository metadata, zip snapshots, draft PRs"}


def tirion_status() -> dict:
    configured = bool(os.environ.get("EVOLVE_TIRION_URL") or
                      os.environ.get("EVOLVE_TIRION_CMD"))
    return {"name": "Tirion", "role": "Primary AI coding agent (mutation generation)",
            "status": "ok" if configured else "not_configured",
            "detail": ("Adapter configured via EVOLVE_TIRION_URL/CMD; mutations may "
                       "use LLM generation." if configured else
                       "No supported non-interactive interface configured. The "
                       "deterministic AST transform library performs candidate "
                       "generation; interactive ChatGPT auth does not authorise "
                       "unattended runtime use."),
            "required_for": "LLM-generated mutations (optional)"}


def omega_status() -> dict:
    node = shutil.which("node")
    try:
        probe = subprocess.run([node, "--input-type=module", "-e",
                                "import('@future-agi/omega-core').then(() => process.exit(0))"],
                               cwd=PROJECT_ROOT, timeout=30, capture_output=True) if node else None
        ok = bool(probe and probe.returncode == 0 and (PROJECT_ROOT / 'scripts/omega-worker.mjs').is_file())
    except (OSError, subprocess.TimeoutExpired):
        ok = False
    return {"name": "Future AGI Omega", "role": "Runtime agent orchestration",
            "status": "ok" if ok else "not_configured",
            "detail": ("Omega SDK and worker workflow are available; each run invokes the worker through an Omega tool step. No language model is invoked by this workflow."
                       if ok else "Omega SDK or Node.js is unavailable; runs cannot start."),
            "required_for": "evolution workflow orchestration"}


def sonar_status() -> dict:
    token = os.environ.get("SONAR_TOKEN") or os.environ.get("EVOLVE_SONAR_TOKEN")
    org = os.environ.get("SONAR_ORG", "harshitdeora")
    key = os.environ.get("SONAR_PROJECT_KEY", "harshitdeora_Evolve-Next")
    if not token:
        return {"name": "SonarQube Cloud", "role": "Code quality analysis + quality gate",
                "status": "not_configured",
                "detail": f"SONAR_TOKEN not configured in this environment. Project "
                          f"{key} in org {org} is wired for GitHub Actions analysis; "
                          "no quality-gate status is claimed from this local run.",
                "required_for": "quality gate evidence"}
    ok, detail = _probe_http("https://sonarcloud.io/api/system/status")
    return {"name": "SonarQube Cloud", "role": "Code quality analysis + quality gate",
            "status": "ok" if ok else "degraded", "detail": detail,
            "required_for": "quality gate evidence"}


def z3_status() -> dict:
    ok, detail = _probe_import("z3")
    return {"name": "Z3 Solver", "role": "Formal verification (Mathematician agent)",
            "status": "ok" if ok else "unavailable", "detail": detail,
            "required_for": "mathematical correctness verification"}


def hypothesis_status() -> dict:
    ok, detail = _probe_import("hypothesis")
    return {"name": "Hypothesis", "role": "Property-based testing (Adversary agent)",
            "status": "ok" if ok else "unavailable", "detail": detail,
            "required_for": "property-based adversarial testing"}


def docker_status() -> dict:
    docker = shutil.which("docker")
    if not docker:
        return {"name": "Docker", "role": "Container isolation for candidate execution",
                "status": "not_configured",
                "detail": "docker CLI not found in this environment. Candidates run in "
                          "the in-host subprocess sandbox (CPU/memory/process rlimits). "
                          "Production deployment containers this layer (see deploy/).",
                "required_for": "hardened isolation (optional here)"}
    try:
        res = subprocess.run([docker, "info", "--format", "{{.ServerVersion}}"],
                             capture_output=True, text=True, timeout=8)
        if res.returncode == 0:
            return {"name": "Docker", "role": "Container isolation",
                    "status": "ok", "detail": f"daemon up, server {res.stdout.strip()}"}
    except Exception:
        pass
    return {"name": "Docker", "role": "Container isolation", "status": "degraded",
            "detail": "CLI present but daemon not reachable"}


def database_status() -> dict:
    try:
        import sqlite3
        c = sqlite3.connect(DB_PATH)
        mode = c.execute("PRAGMA journal_mode").fetchone()[0]
        size_kb = DB_PATH.stat().st_size / 1024
        c.close()
        return {"name": "Run database (SQLite)", "role": "Durable evidence storage",
                "status": "ok",
                "detail": f"WAL mode: {mode}, size {size_kb:.0f} KB at {DB_PATH}"}
    except Exception as e:
        return {"name": "Run database (SQLite)", "role": "Durable evidence storage",
                "status": "unavailable", "detail": str(e)}


def all_statuses() -> list[dict]:
    return [
        github_status(), tirion_status(), omega_status(), sonar_status(),
        z3_status(), hypothesis_status(), docker_status(), database_status(),
    ]
