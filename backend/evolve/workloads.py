"""Oracle — predictive workload simulation.

Runs verified candidates and the baseline across escalating input sizes and
measures time/memory scaling curves. These are controlled experiments on the
repository's representative workloads — NOT guaranteed production forecasts
(every output page states this explicitly).
"""
from __future__ import annotations

import random
from pathlib import Path

from .benchmarking import bench_function
from .sandbox import temp_variant_file


def _scaled_args(fn_name: str, base_args: tuple, factor: int, rng: random.Random) -> tuple:
    """Rebuild representative inputs at a larger scale.

    Uses the same shape as the workload input but `factor` times larger where
    the shape allows; scalar workload parameters stay proportional where sane.
    """
    out = []
    for v in base_args:
        if isinstance(v, list) and v and isinstance(v[0], list):
            n = min(max(len(v) * int(factor ** 0.34), 4), 60)
            out.append([[rng.randint(0, 9) for _ in range(n)] for _ in range(n)])
        elif isinstance(v, list):
            n = max(len(v) * factor, 2)
            sample = v[0] if v else 0
            if isinstance(sample, float):
                out.append([rng.uniform(0, 1) for _ in range(n)])
            else:
                out.append([rng.randint(0, 400) for _ in range(n)])
        elif isinstance(v, int):
            if v > 1000:               # loop bound like sum_to_n(20000)
                out.append(v * factor)
            elif v > 20:               # n like fib(18)
                out.append(min(v + 2 * (factor - 1), 24) if fn_name.startswith("fib") else v * factor)
            else:
                out.append(v)
        elif isinstance(v, str):
            out.append(v * factor)
        else:
            out.append(v)
    return tuple(out)


def simulate_scaling(workspace: Path, target: str, base_module: Path,
                     cand_module: Path, base_args: tuple, factors: list[int],
                     reps: int = 3, timeout_s: int = 90) -> list[dict]:
    """Benchmark original vs candidate at each workload factor."""
    rng = random.Random(f"oracle::{target}")
    rows = []
    for factor in factors:
        args = _scaled_args(target, base_args, factor, rng)
        spec_base = {
            "module_path": str(base_module), "module_name": "wbase",
            "fn_name": target, "calls": [{"args": list(args), "kwargs": {}}],
            "reps": reps, "warmup": 1, "measure": "bench",
        }
        from .sandbox import run_sandboxed
        rb = run_sandboxed(spec_base, workspace, timeout_s=timeout_s)
        spec_cand = dict(spec_base)
        spec_cand["module_path"] = str(cand_module)
        spec_cand["module_name"] = "wcand"
        rc = run_sandboxed(spec_cand, workspace, timeout_s=timeout_s)
        rows.append({
            "factor": factor,
            "size_hint": len(args[0]) if isinstance(args[0], list) else args[0],
            "base_ok": bool(rb.get("ok")),
            "cand_ok": bool(rc.get("ok")),
            "base_ms": round(rb["results"][0]["median_ms"], 3) if rb.get("ok") else None,
            "cand_ms": round(rc["results"][0]["median_ms"], 3) if rc.get("ok") else None,
            "base_mem_kb": round(rb["results"][0]["peak_mem_kb"], 1) if rb.get("ok") else None,
            "cand_mem_kb": round(rc["results"][0]["peak_mem_kb"], 1) if rc.get("ok") else None,
        })
    return rows


def scaling_slope(rows: list[dict]) -> float:
    """Log-log slope of candidate time vs workload factor (<=1 scales well)."""
    import math
    pts = [(math.log(r["factor"]), math.log(r["cand_ms"]))
           for r in rows if r.get("cand_ok") and r.get("cand_ms") and r["cand_ms"] > 0]
    if len(pts) < 2:
        return 0.0
    n = len(pts)
    sx = sum(p[0] for p in pts)
    sy = sum(p[1] for p in pts)
    sxy = sum(p[0] * p[1] for p in pts)
    sxx = sum(p[0] ** 2 for p in pts)
    denom = n * sxx - sx * sx
    if denom == 0:
        return 0.0
    return round((n * sxy - sx * sy) / denom, 3)


def prepare_candidate_module(workspace: Path, target: str, variant_text: str,
                             tag: str) -> Path:
    return temp_variant_file(workspace, target, tag, variant_text)
