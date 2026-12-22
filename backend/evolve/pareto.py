"""NSGA-II multi-objective selection: non-dominated sorting + crowding distance.

Objectives (minimised): execution time (ms), peak memory (KB), code complexity.
Correctness is a hard constraint applied BEFORE this module runs — an invalid
candidate never reaches the Pareto stage, no matter how fast it is.
"""
from __future__ import annotations

from typing import Optional


def dominates(a: dict, b: dict, objectives: tuple[str, ...] = ("time", "memory", "complexity")) -> bool:
    """a dominates b when a is <= on every objective and < on at least one."""
    better_somewhere = False
    for obj in objectives:
        va, vb = a.get(obj), b.get(obj)
        if va is None or vb is None:
            return False
        if va > vb:
            return False
        if va < vb:
            better_somewhere = True
    return better_somewhere


def non_dominated_sort(population: list[dict],
                       objectives: tuple[str, ...] = ("time", "memory", "complexity")
                       ) -> list[list[dict]]:
    """Classic fast non-dominated sort. Returns fronts (lists of individuals)."""
    S = {id(p): [] for p in population}
    n = {id(p): 0 for p in population}
    fronts: list[list[dict]] = [[]]
    for p in population:
        for q in population:
            if p is q:
                continue
            if dominates(p, q, objectives):
                S[id(p)].append(q)
            elif dominates(q, p, objectives):
                n[id(p)] += 1
        if n[id(p)] == 0:
            p["_rank"] = 0
            fronts[0].append(p)
    i = 0
    while fronts[i]:
        nxt: list[dict] = []
        for p in fronts[i]:
            for q in S[id(p)]:
                n[id(q)] -= 1
                if n[id(q)] == 0:
                    q["_rank"] = i + 1
                    nxt.append(q)
        i += 1
        fronts.append(nxt)
    fronts.pop()  # last empty
    return fronts


def crowding_distance(front: list[dict],
                      objectives: tuple[str, ...] = ("time", "memory", "complexity")
                      ) -> None:
    """Assign crowding distance in place; larger = more diverse / rarer."""
    for p in front:
        p["_crowd"] = 0.0
    if len(front) <= 2:
        for p in front:
            p["_crowd"] = float("inf")
        return
    for obj in objectives:
        vals = [p.get(obj) or 0.0 for p in front]
        lo, hi = min(vals), max(vals)
        if hi - lo == 0:
            continue
        front_sorted = sorted(front, key=lambda p: p.get(obj) or 0.0)
        front_sorted[0]["_crowd"] = float("inf")
        front_sorted[-1]["_crowd"] = float("inf")
        span = hi - lo
        for i in range(1, len(front_sorted) - 1):
            prev_v = front_sorted[i - 1].get(obj) or 0.0
            next_v = front_sorted[i + 1].get(obj) or 0.0
            front_sorted[i]["_crowd"] += (next_v - prev_v) / span


def select_next_generation(population: list[dict], target_size: int,
                           objectives: tuple[str, ...] = ("time", "memory", "complexity"),
                           epsilon: float = 1e-9) -> list[dict]:
    """NSGA-II environmental selection: rank then crowding-diversity."""
    fronts = non_dominated_sort(population, objectives)
    selected: list[dict] = []
    for front in fronts:
        # strip noise so crowding distance comparisons are stable
        for p in front:
            for obj in objectives:
                v = p.get(obj)
                if v is not None and abs(v) < epsilon:
                    p[obj] = 0.0
        crowding_distance(front, objectives)
        if len(selected) + len(front) <= target_size:
            selected.extend(front)
        else:
            ranked = sorted(front, key=lambda p: -min(p.get("_crowd", 0.0), 1e18))
            selected.extend(ranked[: target_size - len(selected)])
            break
    return selected


def pareto_front(population: list[dict],
                 objectives: tuple[str, ...] = ("time", "memory", "complexity")) -> list[dict]:
    return non_dominated_sort(population, objectives)[0] if population else []


def normalize_objectives(points: list[dict]) -> dict[str, tuple[float, float]]:
    """Per-objective (min, max) ranges used for UI normalisation."""
    out: dict[str, tuple[float, float]] = {}
    for obj in ("time", "memory", "complexity"):
        vals = [p.get(obj) for p in points if p.get(obj) is not None]
        out[obj] = (min(vals), max(vals)) if vals else (0.0, 0.0)
    return out
