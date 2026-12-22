"""Durable SQLite storage — the backbone of runs, evidence and memory.

Uses WAL mode so the FastAPI orchestrator process and the worker subprocess
can share the same database file concurrently. Every important piece of
application state (runs, variants, verification evidence, benchmarks,
counterexamples, checkpoints, events, strategies) is persisted here so the
system can recover after unexpected termination.
"""
from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Iterator, Optional

from .config import DB_PATH

_write_lock = threading.Lock()

SCHEMA_VERSION = 1

_SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY,
    repo_url TEXT NOT NULL,
    repo_name TEXT NOT NULL,
    repo_source TEXT NOT NULL DEFAULT 'demo',
    branch TEXT NOT NULL DEFAULT 'main',
    commit_sha TEXT,
    config_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'created',
    phase TEXT NOT NULL DEFAULT 'initialized',
    outcome TEXT,
    generation INTEGER NOT NULL DEFAULT 0,
    workers INTEGER NOT NULL DEFAULT 3,
    worker_pid INTEGER,
    heartbeat_at TEXT,
    counters_json TEXT NOT NULL DEFAULT '{}',
    baseline_json TEXT,
    report_md TEXT,
    report_json TEXT,
    pr_json TEXT,
    error TEXT,
    created_at TEXT NOT NULL,
    started_at TEXT,
    finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_runs_status ON runs(status);
CREATE INDEX IF NOT EXISTS idx_runs_created ON runs(created_at DESC);

CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL REFERENCES runs(id),
    ts TEXT NOT NULL,
    agent TEXT NOT NULL,
    etype TEXT NOT NULL,
    payload_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_events_run ON events(run_id, id);

CREATE TABLE IF NOT EXISTS targets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL REFERENCES runs(id),
    name TEXT NOT NULL,
    module TEXT NOT NULL,
    baseline_time_ms REAL,
    baseline_mem_kb REAL,
    complexity INTEGER,
    impact REAL,
    risk REAL,
    reason TEXT,
    UNIQUE(run_id, name)
);

CREATE TABLE IF NOT EXISTS variants (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES runs(id),
    target TEXT NOT NULL,
    generation INTEGER NOT NULL,
    strategy TEXT NOT NULL,
    strategy_kind TEXT NOT NULL DEFAULT 'mutation',
    island TEXT NOT NULL DEFAULT 'performance',
    parents_json TEXT NOT NULL DEFAULT '[]',
    ancestry_json TEXT NOT NULL DEFAULT '[]',
    diff TEXT NOT NULL,
    source TEXT NOT NULL,
    source_fingerprint TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    reject_reason TEXT,
    decision_note TEXT,
    time_ms REAL,
    mem_kb REAL,
    complexity REAL,
    samples_json TEXT,
    quality_json TEXT,
    is_pareto INTEGER NOT NULL DEFAULT 0,
    selected INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_variants_run ON variants(run_id, generation);
CREATE INDEX IF NOT EXISTS idx_variants_status ON variants(run_id, status);

CREATE TABLE IF NOT EXISTS verification (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    variant_id TEXT NOT NULL REFERENCES variants(id),
    run_id TEXT NOT NULL REFERENCES runs(id),
    kind TEXT NOT NULL,            -- regression | differential | property | z3 | immune_replay | fuzz | resource
    result TEXT NOT NULL,          -- pass | fail | sat | unsat | unknown | unsupported | timeout
    detail TEXT,
    counterexample_json TEXT,
    duration_ms REAL,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_verification_variant ON verification(variant_id);

CREATE TABLE IF NOT EXISTS counterexamples (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL REFERENCES runs(id),
    variant_id TEXT REFERENCES variants(id),
    target TEXT NOT NULL,
    input_json TEXT NOT NULL,
    expected_json TEXT,
    actual_json TEXT,
    property TEXT NOT NULL,
    source TEXT NOT NULL,          -- adversary | z3 | regression | immune_replay
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS universes (
    run_id TEXT NOT NULL REFERENCES runs(id),
    key TEXT NOT NULL,
    focus TEXT NOT NULL,
    generation INTEGER NOT NULL DEFAULT 0,
    population_json TEXT NOT NULL DEFAULT '[]',
    best_json TEXT,
    migrants_in INTEGER NOT NULL DEFAULT 0,
    crossovers INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'idle',
    PRIMARY KEY (run_id, key)
);

CREATE TABLE IF NOT EXISTS strategies (
    repo_key TEXT NOT NULL,        -- global per-repo learning key (repo name)
    strategy TEXT NOT NULL,
    plays INTEGER NOT NULL DEFAULT 0,
    wins INTEGER NOT NULL DEFAULT 0,
    losses INTEGER NOT NULL DEFAULT 0,
    reward_sum REAL NOT NULL DEFAULT 0.0,
    last_run_id TEXT,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (repo_key, strategy)
);

CREATE TABLE IF NOT EXISTS workload_results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL REFERENCES runs(id),
    variant_id TEXT NOT NULL,
    target TEXT NOT NULL,
    size INTEGER NOT NULL,
    base_time_ms REAL,
    cand_time_ms REAL,
    base_mem_kb REAL,
    cand_mem_kb REAL,
    scenario TEXT
);

CREATE TABLE IF NOT EXISTS checkpoints (
    run_id TEXT NOT NULL REFERENCES runs(id),
    seq INTEGER NOT NULL,
    state_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (run_id, seq)
);

CREATE TABLE IF NOT EXISTS pull_requests (
    run_id TEXT PRIMARY KEY REFERENCES runs(id),
    proposal_json TEXT NOT NULL,
    patch_path TEXT,
    pr_url TEXT,
    created_at TEXT NOT NULL
);
"""


def utcnow() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def new_id(prefix: str = "c") -> str:
    return f"{prefix}_{uuid.uuid4().hex[:12]}"


@contextmanager
def conn() -> Iterator[sqlite3.Connection]:
    c = sqlite3.connect(DB_PATH, timeout=30.0)
    c.row_factory = sqlite3.Row
    try:
        yield c
        c.commit()
    except Exception:
        c.rollback()
        raise
    finally:
        c.close()


def init_db() -> None:
    with _write_lock, conn() as c:
        c.execute("PRAGMA journal_mode=WAL")
        c.execute("PRAGMA foreign_keys=ON")
        c.executescript(_SCHEMA)
        c.execute(
            "INSERT INTO meta(key, value) VALUES('schema_version', ?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (str(SCHEMA_VERSION),),
        )


def j(v: Any) -> str:
    return json.dumps(v, ensure_ascii=False, sort_keys=True, default=str)


def uj(s: Optional[str], default: Any = None) -> Any:
    if s is None or s == "":
        return default
    try:
        return json.loads(s)
    except Exception:
        return default


# --- Run helpers ---------------------------------------------------------------

def create_run(row: dict) -> str:
    with _write_lock, conn() as c:
        c.execute(
            """INSERT INTO runs(id, repo_url, repo_name, repo_source, branch, commit_sha,
               config_json, status, phase, workers, created_at)
               VALUES(:id,:repo_url,:repo_name,:repo_source,:branch,:commit_sha,
               :config_json,:status,:phase,:workers,:created_at)""",
            row,
        )
    return row["id"]


def update_run(run_id: str, **fields: Any) -> None:
    if not fields:
        return
    sets, vals = [], []
    for k, v in fields.items():
        if isinstance(v, (dict, list)):
            v = j(v)
        sets.append(f"{k}=?")
        vals.append(v)
    vals.append(run_id)
    with _write_lock, conn() as c:
        c.execute(f"UPDATE runs SET {', '.join(sets)} WHERE id=?", vals)


def get_run(run_id: str) -> Optional[dict]:
    with conn() as c:
        row = c.execute("SELECT * FROM runs WHERE id=?", (run_id,)).fetchone()
        return dict(row) if row else None


def list_runs() -> list[dict]:
    with conn() as c:
        rows = c.execute("SELECT * FROM runs ORDER BY created_at DESC").fetchall()
        return [dict(r) for r in rows]


# --- Events --------------------------------------------------------------------

def emit_event(run_id: str, agent: str, etype: str, payload: dict | None = None) -> int:
    with _write_lock, conn() as c:
        cur = c.execute(
            "INSERT INTO events(run_id, ts, agent, etype, payload_json) VALUES(?,?,?,?,?)",
            (run_id, utcnow(), agent, etype, j(payload or {})),
        )
        return int(cur.lastrowid or 0)


def events_after(run_id: str, after_id: int = 0, limit: int = 500) -> list[dict]:
    with conn() as c:
        rows = c.execute(
            "SELECT id, ts, agent, etype, payload_json FROM events "
            "WHERE run_id=? AND id>? ORDER BY id ASC LIMIT ?",
            (run_id, after_id, limit),
        ).fetchall()
        return [dict(r) for r in rows]


# --- Variants ------------------------------------------------------------------

def insert_variant(v: dict) -> None:
    row = dict(v)
    for k in ("parents_json", "ancestry_json", "samples_json", "quality_json"):
        if isinstance(row.get(k), (dict, list)):
            row[k] = j(row[k])
    with _write_lock, conn() as c:
        c.execute(
            """INSERT INTO variants(id, run_id, target, generation, strategy, strategy_kind,
               island, parents_json, ancestry_json, diff, source, source_fingerprint, status,
               reject_reason, decision_note, time_ms, mem_kb, complexity, samples_json,
               quality_json, is_pareto, selected, created_at)
               VALUES(:id,:run_id,:target,:generation,:strategy,:strategy_kind,:island,
               :parents_json,:ancestry_json,:diff,:source,:source_fingerprint,:status,
               :reject_reason,:decision_note,:time_ms,:mem_kb,:complexity,:samples_json,
               :quality_json,:is_pareto,:selected,:created_at)""",
            row,
        )


def update_variant(vid: str, **fields: Any) -> None:
    if not fields:
        return
    sets, vals = [], []
    for k, v in fields.items():
        if isinstance(v, (dict, list)):
            v = j(v)
        sets.append(f"{k}=?")
        vals.append(v)
    vals.append(vid)
    with _write_lock, conn() as c:
        c.execute(f"UPDATE variants SET {', '.join(sets)} WHERE id=?", vals)


def variants_for_run(run_id: str) -> list[dict]:
    with conn() as c:
        rows = c.execute(
            "SELECT * FROM variants WHERE run_id=? ORDER BY generation, created_at", (run_id,)
        ).fetchall()
        return [dict(r) for r in rows]


def get_variant(vid: str) -> Optional[dict]:
    with conn() as c:
        row = c.execute("SELECT * FROM variants WHERE id=?", (vid,)).fetchone()
        return dict(row) if row else None


def insert_target_row(run_id: str, t: dict) -> None:
    with _write_lock, conn() as c:
        c.execute(
            """INSERT INTO targets(run_id, name, module, baseline_time_ms, baseline_mem_kb,
               complexity, impact, risk, reason) VALUES(?,?,?,?,?,?,?,?,?)
               ON CONFLICT(run_id, name) DO UPDATE SET
                 module=excluded.module, complexity=excluded.complexity,
                 impact=excluded.impact, risk=excluded.risk, reason=excluded.reason""",
            (run_id, t["name"], t.get("module_rel", ""), None, None,
             t.get("complexity"), t.get("impact"), t.get("risk"), t.get("reason")),
        )


def update_target_baseline(run_id: str, name: str, median_ms: float, mem_kb: float) -> None:
    with _write_lock, conn() as c:
        c.execute(
            "UPDATE targets SET baseline_time_ms=?, baseline_mem_kb=? WHERE run_id=? AND name=?",
            (median_ms, mem_kb, run_id, name),
        )


def targets_for_run(run_id: str) -> list[dict]:
    with conn() as c:
        rows = c.execute("SELECT * FROM targets WHERE run_id=? ORDER BY impact DESC",
                         (run_id,)).fetchall()
        return [dict(r) for r in rows]


def insert_verification_row(run_id: str, variant_id: str, kind: str, result: str,
                            detail: str | None = None, cex: str | None = None,
                            duration_ms: float | None = None) -> None:
    with _write_lock, conn() as c:
        c.execute(
            """INSERT INTO verification(variant_id, run_id, kind, result, detail,
               counterexample_json, duration_ms, created_at)
               VALUES(?,?,?,?,?,?,?,?)""",
            (variant_id, run_id, kind, result, detail, cex, duration_ms, utcnow()),
        )


def verification_for_run(run_id: str) -> list[dict]:
    with conn() as c:
        rows = c.execute(
            "SELECT * FROM verification WHERE run_id=? ORDER BY id", (run_id,)
        ).fetchall()
        return [dict(r) for r in rows]


def counterexamples_from_prior_runs(repo_key: str, exclude_run_id: str) -> list[dict]:
    with conn() as c:
        rows = c.execute(
            """SELECT ce.* FROM counterexamples ce JOIN runs r ON r.id = ce.run_id
               WHERE r.repo_name=? AND ce.run_id != ?
               ORDER BY ce.id DESC LIMIT 200""",
            (repo_key, exclude_run_id),
        ).fetchall()
        return [dict(r) for r in rows]


def insert_workload_row(run_id: str, variant_id: str, target: str, row: dict,
                        scenario: str) -> None:
    with _write_lock, conn() as c:
        c.execute(
            """INSERT INTO workload_results(run_id, variant_id, target, size,
               base_time_ms, cand_time_ms, base_mem_kb, cand_mem_kb, scenario)
               VALUES(?,?,?,?,?,?,?,?,?)""",
            (run_id, variant_id, target, row.get("factor"),
             row.get("base_ms"), row.get("cand_ms"),
             row.get("base_mem_kb"), row.get("cand_mem_kb"), scenario),
        )


def workload_results_for_run(run_id: str) -> list[dict]:
    with conn() as c:
        rows = c.execute("SELECT * FROM workload_results WHERE run_id=? ORDER BY id",
                         (run_id,)).fetchall()
        return [dict(r) for r in rows]


def insert_verification(row: dict) -> None:
    with _write_lock, conn() as c:
        c.execute(
            """INSERT INTO verification(variant_id, run_id, kind, result, detail,
               counterexample_json, duration_ms, created_at)
               VALUES(:variant_id,:run_id,:kind,:result,:detail,:counterexample_json,
               :duration_ms,:created_at)""",
            row,
        )


def insert_counterexample(row: dict) -> None:
    with _write_lock, conn() as c:
        c.execute(
            """INSERT INTO counterexamples(run_id, variant_id, target, input_json, expected_json,
               actual_json, property, source, created_at)
               VALUES(:run_id,:variant_id,:target,:input_json,:expected_json,:actual_json,
               :property,:source,:created_at)""",
            row,
        )


def counterexamples_for_run(run_id: str) -> list[dict]:
    with conn() as c:
        rows = c.execute(
            "SELECT * FROM counterexamples WHERE run_id=? ORDER BY id", (run_id,)
        ).fetchall()
        return [dict(r) for r in rows]


# --- Memory across runs --------------------------------------------------------

def strategy_stats(repo_key: str) -> dict[str, dict]:
    with conn() as c:
        rows = c.execute(
            "SELECT * FROM strategies WHERE repo_key=?", (repo_key,)
        ).fetchall()
        return {r["strategy"]: dict(r) for r in rows}


def upsert_strategy(repo_key: str, strategy: str, plays: int, wins: int,
                    losses: int, reward_sum: float, run_id: str) -> None:
    with _write_lock, conn() as c:
        c.execute(
            """INSERT INTO strategies(repo_key, strategy, plays, wins, losses, reward_sum,
               last_run_id, updated_at) VALUES(?,?,?,?,?,?,?,?)
               ON CONFLICT(repo_key, strategy) DO UPDATE SET
                 plays=excluded.plays, wins=excluded.wins, losses=excluded.losses,
                 reward_sum=excluded.reward_sum, last_run_id=excluded.last_run_id,
                 updated_at=excluded.updated_at""",
            (repo_key, strategy, plays, wins, losses, reward_sum, run_id, utcnow()),
        )


def checkpoint_save(run_id: str, seq: int, state: dict) -> None:
    with _write_lock, conn() as c:
        c.execute(
            """INSERT INTO checkpoints(run_id, seq, state_json, created_at) VALUES(?,?,?,?)
               ON CONFLICT(run_id, seq) DO UPDATE SET state_json=excluded.state_json,
               created_at=excluded.created_at""",
            (run_id, seq, j(state), utcnow()),
        )


def checkpoint_latest(run_id: str) -> Optional[dict]:
    with conn() as c:
        row = c.execute(
            "SELECT * FROM checkpoints WHERE run_id=? ORDER BY seq DESC LIMIT 1", (run_id,)
        ).fetchone()
        return dict(row) if row else None


def universe_upsert(run_id: str, key: str, **fields: Any) -> None:
    with _write_lock, conn() as c:
        cur = c.execute("SELECT 1 FROM universes WHERE run_id=? AND key=?", (run_id, key))
        if cur.fetchone() is None:
            c.execute(
                "INSERT INTO universes(run_id, key, focus) VALUES(?,?,?)",
                (run_id, key, fields.pop("focus", key)),
            )
        if fields:
            sets, vals = [], []
            for k, v in fields.items():
                if isinstance(v, (dict, list)):
                    v = j(v)
                sets.append(f"{k}=?")
                vals.append(v)
            vals.extend([run_id, key])
            c.execute(
                f"UPDATE universes SET {', '.join(sets)} WHERE run_id=? AND key=?", vals
            )


def universes_for_run(run_id: str) -> list[dict]:
    with conn() as c:
        rows = c.execute("SELECT * FROM universes WHERE run_id=?", (run_id,)).fetchall()
        return [dict(r) for r in rows]


def save_pull_request(run_id: str, proposal: dict, patch_path: str) -> None:
    with _write_lock, conn() as c:
        c.execute(
            """INSERT INTO pull_requests(run_id, proposal_json, patch_path, created_at)
               VALUES(?,?,?,?)
               ON CONFLICT(run_id) DO UPDATE SET proposal_json=excluded.proposal_json,
               patch_path=excluded.patch_path""",
            (run_id, j(proposal), patch_path, utcnow()),
        )


def get_pull_request(run_id: str) -> Optional[dict]:
    with conn() as c:
        row = c.execute("SELECT * FROM pull_requests WHERE run_id=?", (run_id,)).fetchone()
        return dict(row) if row else None


def set_pr_url(run_id: str, pr_url: str) -> None:
    with _write_lock, conn() as c:
        c.execute("UPDATE pull_requests SET pr_url=? WHERE run_id=?", (pr_url, run_id))
