"""Scout — autonomous bottleneck discovery.

Combines four evidence sources:
1. runtime profiling (cProfile) of the repository's representative workload,
2. AST complexity analysis of every module,
3. mutation-strategy matchability (a bottleneck nobody can transform has low potential),
4. risk heuristics (recursion depth potential, mutation of inputs).

Targets are ranked by measured impact x potential / risk so the developer does
not need to identify functions manually.
"""
from __future__ import annotations

import ast
import cProfile
import io
import pstats
import sys
from pathlib import Path
from typing import Optional

from .strategies import all_strategies, function_complexity

STRATEGIES = all_strategies()


def _find_workload(workspace: Path) -> Optional[Path]:
    for cand in [workspace / "workload.py", *workspace.glob("*/workload.py")]:
        if cand.exists():
            return cand
    return None


def _load_workspace_module(path: Path, name: str):
    import importlib.util
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def profile_workspace(workspace: Path) -> dict[str, dict]:
    """Run the representative workload under cProfile; return per-function
    cumulative-time evidence keyed by function name."""
    wl = _find_workload(workspace)
    if wl is None:
        return {}
    profiler = cProfile.Profile()
    sys.path.insert(0, str(workspace))
    try:
        mod = _load_workspace_module(wl, "evolve_workload")
        entry = getattr(mod, "run_profile_workload", None)
        if entry is None:
            return {}
        profiler.enable()
        try:
            entry()
        finally:
            profiler.disable()
        buf = io.StringIO()
        stats = pstats.Stats(profiler, stream=buf)
        stats.sort_stats("cumulative")
        stats.print_stats()
        # extract per-name cumtime from raw stats
        result: dict[str, dict] = {}
        for (filename, lineno, fnname), (_cc, _nc, tt, ct, callers) in stats.stats.items():
            if fnname.startswith("<") or fnname == "run_profile_workload":
                continue
            if "evolve_workload" in filename and fnname in ("_dedup_args", "_fib_args"):
                continue
            if fnname in result:
                result[fnname]["cumtime_s"] = max(result[fnname]["cumtime_s"], ct)
            else:
                result[fnname] = {"cumtime_s": ct, "file": filename, "lineno": lineno}
        return result
    finally:
        sys.path.pop(0)


def workload_calls(workspace: Path) -> dict[str, tuple[tuple, dict]]:
    """Representative (args, kwargs) per function from workload.WORKLOADS."""
    wl = _find_workload(workspace)
    if wl is None:
        return {}
    sys.path.insert(0, str(workspace))
    try:
        mod = _load_workspace_module(wl, "evolve_workload2")
        table = getattr(mod, "WORKLOADS", {})
        out = {}
        for name, maker in table.items():
            try:
                args, kwargs = maker()
                out[name] = (args, kwargs)
            except Exception:
                continue
        return out
    finally:
        sys.path.pop(0)


def _iter_modules(workspace: Path) -> list[Path]:
    skip_dirs = {"tests", ".git", ".evolve", "__pycache__", ".venv", "venv"}
    out = []
    for py in sorted(workspace.rglob("*.py")):
        if any(part in skip_dirs for part in py.parts):
            continue
        if py.name in {"setup.py", "conftest.py", "workload.py"}:
            continue
        out.append(py)
    return out


def _module_functions(path: Path) -> list[tuple[str, str]]:
    """(fn_name, fn_source) for public top-level functions."""
    try:
        text = path.read_text(encoding="utf-8")
        tree = ast.parse(text)
    except Exception:
        return []
    lines = text.splitlines()
    out = []
    for node in tree.body:
        if isinstance(node, ast.FunctionDef) and not node.name.startswith("_"):
            block = "\n".join(lines[node.lineno - 1: node.end_lineno])
            out.append((node.name, block + "\n"))
    return out


def _risk_of(fn_src: str, complexity: int) -> float:
    risk = min(complexity / 6.0, 1.0)
    fn = None
    try:
        fn = ast.parse(fn_src).body[0]
    except Exception:
        return risk
    if isinstance(fn, ast.FunctionDef):
        # recursion raises regression risk
        for node in ast.walk(fn):
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) \
                    and node.func.id == fn.name:
                risk = min(risk + 0.25, 1.0)
                break
        # mutation of input arguments raises risk
        params = {a.arg for a in fn.args.args}
        for node in ast.walk(fn):
            if isinstance(node, ast.Subscript) and isinstance(node.ctx, ast.Store) \
                    and isinstance(node.value, ast.Name) and node.value.id in params:
                risk = min(risk + 0.15, 1.0)
                break
    return round(risk, 3)


def discover(workspace: Path) -> list[dict]:
    """Rank optimisation targets. Returns list of target dicts, best first."""
    profile = profile_workspace(workspace)
    calls = workload_calls(workspace)
    strategies_by_fn: dict[str, list[dict]] = {}

    candidates: dict[str, dict] = {}
    for path in _iter_modules(workspace):
        for fn_name, fn_src in _module_functions(path):
            cx = function_complexity(fn_src)
            matching = []
            for s in STRATEGIES:
                if s.match(fn_src):
                    matching.append({
                        "key": s.key, "kind": s.kind, "category": s.category,
                        "description": s.description,
                    })
            strategies_by_fn[fn_name] = matching
            prof = profile.get(fn_name, {})
            candidates[fn_name] = {
                "name": fn_name,
                "module_path": str(path),
                "module_rel": str(path.relative_to(workspace)),
                "complexity": cx,
                "cumtime_s": prof.get("cumtime_s", 0.0),
                "risk": _risk_of(fn_src, cx),
                "has_workload": fn_name in calls,
                "safe_strategies": [m["key"] for m in matching if m["kind"] == "safe"],
                "risky_strategies": [m["key"] for m in matching if m["kind"] == "risky"],
                "n_strategies": len(matching),
            }

    max_ct = max((c["cumtime_s"] for c in candidates.values()), default=0.0) or 1.0
    results = []
    for c in candidates.values():
        impact = round(c["cumtime_s"] / max_ct, 4)
        potential = min(len(c["safe_strategies"]) * 0.34 + len(c["risky_strategies"]) * 0.1, 1.0)
        score = round((impact * 0.55 + potential * 0.30 + (0.15 if c["has_workload"] else 0.0))
                      * (1.0 - 0.4 * c["risk"]), 4)
        c["impact"] = impact
        c["potential"] = round(potential, 3)
        c["score"] = score
        reasons = []
        if c["cumtime_s"] > 0:
            reasons.append(f"profiled {c['cumtime_s']*1000:.1f} ms cumulative in baseline workload")
        if c["safe_strategies"]:
            reasons.append(f"{len(c['safe_strategies'])} safe mutation strategies available")
        if c["risk"] >= 0.5:
            reasons.append("elevated regression risk (recursion/input mutation)")
        if not c["has_workload"]:
            reasons.append("no representative workload — benchmarking limited")
        c["reason"] = "; ".join(reasons) or "static analysis only"
        results.append(c)

    results.sort(key=lambda c: c["score"], reverse=True)
    return results
