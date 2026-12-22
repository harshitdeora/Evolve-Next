"""Central configuration and paths for the EVOLVE backend."""
from __future__ import annotations

import os
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = PROJECT_ROOT / "backend"
DATA_DIR = Path(os.environ.get("EVOLVE_DATA_DIR", str(BACKEND_DIR / "data"))).resolve()
WORKSPACES_DIR = DATA_DIR / "workspaces"
PATCHES_DIR = DATA_DIR / "patches"
DEMO_REPOS_DIR = PROJECT_ROOT / "demo-repositories"
DB_PATH = DATA_DIR / "evolve.db"

for _d in (DATA_DIR, WORKSPACES_DIR, PATCHES_DIR):
    _d.mkdir(parents=True, exist_ok=True)

# --- Sandbox / execution limits -------------------------------------------------
SUBPROCESS_TIMEOUT_S = int(os.environ.get("EVOLVE_HARNESS_TIMEOUT", "25"))
SANDBOX_CPU_SECONDS = int(os.environ.get("EVOLVE_SANDBOX_CPU", "10"))
SANDBOX_MEM_MB = int(os.environ.get("EVOLVE_SANDBOX_MEM_MB", "512"))

# --- Benchmarking protocol ------------------------------------------------------
WARMUP_ITERATIONS = 2
QUICK_REPS = 7
FULL_REPS = 15

# --- Islands (parallel universes) -----------------------------------------------
ISLANDS: dict[str, dict] = {
    "performance": {
        "focus": "Execution performance",
        "weights": {"time": 1.0, "memory": 0.2, "complexity": 0.1},
    },
    "memory": {
        "focus": "Memory efficiency",
        "weights": {"time": 0.2, "memory": 1.0, "complexity": 0.1},
    },
    "reliability": {
        "focus": "Reliability",
        "weights": {"time": 0.3, "memory": 0.3, "complexity": 0.2},
    },
    "maintainability": {
        "focus": "Maintainability",
        "weights": {"time": 0.2, "memory": 0.2, "complexity": 1.0},
    },
    "scalability": {
        "focus": "Scalability",
        "weights": {"time": 0.5, "memory": 0.5, "complexity": 0.0},
    },
}

GENERATION_INTERVALS = {
    "crossover_every": 1,   # attempt crossover every generation once parents exist
    "migration_every": 2,   # migrate candidates between islands every N generations
}

RUN_STATUSES = [
    "created", "running", "paused", "stopping", "stopped",
    "completed", "failed", "recovering",
]

OUTCOMES = ["improvement_verified", "no_valid_improvement", "incomplete", "failed"]

EVOLVE_DIRNAME = ".evolve"  # per-workspace engine scratch dir
