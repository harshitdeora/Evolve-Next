"""Benchmark Engineer — reproducible measurement protocol.

Identical input workloads for baseline and candidates, warm-up iterations,
multiple repetitions, median + dispersion, peak memory via tracemalloc inside
the sandboxed subprocess, raw samples persisted for audit.
"""
from __future__ import annotations

from pathlib import Path
from typing import Optional

from .config import QUICK_REPS, WARMUP_ITERATIONS
from .sandbox import run_sandboxed


def bench_function(workspace: Path, module_path: Path, fn_name: str,
                   calls: list[tuple[tuple, dict]], reps: Optional[int] = None,
                   timeout_s: int = 60) -> dict:
    """Benchmark one function on fixed representative inputs."""
    spec = {
        "module_path": str(module_path),
        "module_name": f"bench_{fn_name}",
        "fn_name": fn_name,
        "calls": [{"args": list(a), "kwargs": dict(k)} for a, k in calls],
        "reps": reps or QUICK_REPS,
        "warmup": WARMUP_ITERATIONS,
        "measure": "bench",
    }
    result = run_sandboxed(spec, workspace, timeout_s=timeout_s)
    if not result.get("ok"):
        return {"ok": False, "error": result.get("error"), "detail": result.get("detail")}
    r = result["results"][0]
    r["ok"] = True
    return r


def bench_module_fn(workspace: Path, variant_text: str, original_module: Path,
                    fn_name: str, calls: list[tuple[tuple, dict]],
                    reps: Optional[int] = None) -> dict:
    """Benchmark a candidate: write it to an isolated scratch module first."""
    from .sandbox import temp_variant_file
    scratch = temp_variant_file(workspace, fn_name, "bench", variant_text)
    return bench_function(workspace, scratch, fn_name, calls, reps=reps)


def improvement_factor(base_ms: float, cand_ms: float) -> float:
    if cand_ms and cand_ms > 0:
        return round(base_ms / cand_ms, 3)
    return 0.0


def mem_delta_kb(base_kb: float, cand_kb: float) -> float:
    return round(base_kb - cand_kb, 1)


def statistically_better(base_samples: list[float], cand_samples: list[float],
                         min_margin: float = 0.05) -> tuple[bool, str]:
    """Median-of-samples comparison with a noise margin.

    Returns (is_better, note). When medians are within the margin the result
    is reported as inconclusive rather than fabricated.
    """
    if not base_samples or not cand_samples:
        return False, "insufficient samples"
    base = sorted(base_samples)
    cand = sorted(cand_samples)
    bm = base[len(base) // 2]
    cm = cand[len(cand) // 2]
    margin = bm * min_margin
    if bm - cm > margin:
        return True, f"median improved beyond {int(min_margin*100)}% noise margin"
    if cm - bm > margin:
        return False, f"median regressed beyond noise margin ({cm:.2f} ms vs {bm:.2f} ms)"
    return False, "statistically inconclusive — medians within noise margin"
