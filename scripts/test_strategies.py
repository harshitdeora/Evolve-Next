"""Smoke-test the strategy library against the demo repository."""
import importlib.util
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "demo-repositories/dataforge"))

from backend.evolve.strategies import all_strategies, function_complexity  # noqa: E402

REPO = ROOT / "demo-repositories/dataforge"

# locate module for each target function
import ast


def find_fn_source(fn_name: str) -> tuple[str, str] | None:
    for py in REPO.glob("dataforge/*.py"):
        src = py.read_text()
        tree = ast.parse(src)
        for node in tree.body:
            if isinstance(node, ast.FunctionDef) and node.name == fn_name:
                lines = src.splitlines()
                block = "\n".join(lines[node.lineno - 1: node.end_lineno])
                return str(py), block + "\n"
    return None


TARGETS = ["dedup_preserve_order", "fib", "two_sum", "sum_to_n", "is_prime",
           "word_frequency", "unique_words", "moving_average", "string_concat",
           "matrix_multiply", "flatten", "clamp", "div_round_up"]

report = {}
for t in TARGETS:
    loc = find_fn_source(t)
    if not loc:
        report[t] = {"error": "not found"}
        continue
    mod_path, fn_src = loc
    matches = []
    for s in all_strategies():
        if s.match(fn_src):
            new_src = s.apply(fn_src)
            ok = new_src is not None
            # compile-check the generated source
            if ok:
                try:
                    compile(new_src, "<variant>", "exec")
                except SyntaxError as e:
                    ok = False
                    matches.append({"strategy": s.key, "kind": s.kind, "apply": f"SYNTAX ERR {e}"})
                    continue
            matches.append({"strategy": s.key, "kind": s.kind, "apply": ok})
    report[t] = {"complexity": function_complexity(fn_src), "strategies": matches}

print(json.dumps(report, indent=1))
