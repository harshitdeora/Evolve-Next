"""Guardian + Adversary + Mathematician — the adversarial verification stack.

Three independent logical roles share this module's deterministic tooling:

- Guardian  : repository regression tests + differential testing.
- Adversary : edge-case generation, seeded fuzzing, property-based testing
              (Hypothesis), counterexample generation and immune-memory replay.
- Mathematician: Z3 equivalence modelling over a documented input domain.

All candidate execution happens inside the resource-limited subprocess sandbox
(sandbox.py). Every result is persisted as evidence; counterexamples enter the
immune memory and are replayed against all future candidates.
"""
from __future__ import annotations

import json
import random
from pathlib import Path
from typing import Any, Optional

from .sandbox import run_sandboxed, temp_variant_file

VERIFY_HARNESS = r'''
import json, math, sys

def _load(path, name):
    import importlib.util
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod

def _eq(a, b):
    if isinstance(a, float) and isinstance(b, float):
        return (math.isnan(a) and math.isnan(b)) or math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-12)
    if isinstance(a, (list, tuple)) and isinstance(b, (list, tuple)):
        return len(a) == len(b) and all(_eq(x, y) for x, y in zip(a, b))
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(_eq(a[k], b[k]) for k in a)
    if isinstance(a, bool) or isinstance(b, bool):
        return a is b
    if isinstance(a, int) and isinstance(b, float):
        return math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-12)
    return a == b

def _run(fn, args, kwargs):
    try:
        return {"ok": True, "value": fn(*args, **kwargs)}
    except Exception as e:
        return {"ok": False, "error": f"{type(e).__name__}: {e}"}

def _mismatches(base_fn, cand_fn, calls, limit=5):
    out = []
    for c in calls:
        args, kwargs = c["args"], c.get("kwargs", {})
        b = _run(base_fn, args, kwargs)
        c = _run(cand_fn, args, kwargs)
        agree = b["ok"] == c["ok"] and ((not b["ok"]) or _eq(b["value"], c["value"]))
        if not agree:
            out.append({
                "args": args, "kwargs": kwargs,
                "base": {"ok": b["ok"], "value": _ser(b.get("value")), "error": b.get("error")},
                "cand": {"ok": c["ok"], "value": _ser(c.get("value")), "error": c.get("error")},
            })
            if len(out) >= limit:
                break
    return out

def _ser(o):
    try:
        json.dumps(o)
        return o
    except Exception:
        return str(o)

def _st_for(spec):
    from hypothesis import strategies as st
    table = {
        "int": st.integers(min_value=-1000, max_value=1000),
        "float": st.floats(min_value=-1e6, max_value=1e6, allow_nan=False, allow_infinity=False, width=32),
        "str": st.text(max_size=12),
        "list_int": st.lists(st.integers(min_value=-1000, max_value=1000), max_size=30),
        "list_float": st.lists(st.floats(min_value=-1e4, max_value=1e4, allow_nan=False, allow_infinity=False, width=32), max_size=30),
        "list_str": st.lists(st.text(max_size=6), max_size=20),
        "int_matrix": st.lists(st.lists(st.integers(min_value=-50, max_value=50), min_size=3, max_size=3), min_size=3, max_size=3),
        "bool": st.booleans(),
        "none": st.none(),
    }
    return table[spec]

def _main():
    spec = json.loads(sys.stdin.readline())
    mode = spec["mode"]
    out = {"ok": True, "mode": mode, "mismatches": [], "results": [], "error": None}

    if mode == "check":
        mod = _load(spec["module_path"], "cand_mod")
        fn = getattr(mod, spec["fn_name"])
        for c in spec["calls"]:
            args, kwargs = c["args"], c.get("kwargs", {})
            r = _run(fn, args, kwargs)
            out["results"].append({"args": args, "kwargs": kwargs,
                                   "ok": r["ok"], "value": _ser(r.get("value")), "error": r.get("error")})

    elif mode == "differential":
        base = _load(spec["base_module_path"], "base_mod")
        cand = _load(spec["cand_module_path"], "cand_mod2")
        out["mismatches"] = _mismatches(getattr(base, spec["fn_name"]),
                                        getattr(cand, spec["fn_name"]),
                                        spec["calls"])

    elif mode == "property":
        base = _load(spec["base_module_path"], "pbase_mod")
        cand = _load(spec["cand_module_path"], "pcand_mod")
        base_fn = getattr(base, spec["fn_name"])
        cand_fn = getattr(cand, spec["fn_name"])

        from hypothesis import given, settings, HealthCheck, Phase
        import hypothesis.errors as herr
        strategies = [_st_for(s) for s in spec["arg_specs"]]
        found = []
        attempts = {"n": 0}

        @settings(max_examples=spec.get("max_examples", 30), deadline=None,
                  derandomize=True,
                  suppress_health_check=[HealthCheck.too_slow, HealthCheck.data_too_large,
                                         HealthCheck.filter_too_much],
                  phases=[Phase.generate, Phase.shrink])
        @given(*strategies)
        def prop(*args):
            attempts["n"] += 1
            b = _run(base_fn, args, {})
            c = _run(cand_fn, args, {})
            agree = b["ok"] == c["ok"] and ((not b["ok"]) or _eq(b["value"], c["value"]))
            if not agree:
                found.append({
                    "args": list(args), "kwargs": {},
                    "base": {"ok": b["ok"], "value": _ser(b.get("value")), "error": b.get("error")},
                    "cand": {"ok": c["ok"], "value": _ser(c.get("value")), "error": c.get("error")},
                })

        try:
            prop()
        except herr.Flaky:
            out["note"] = "flaky property (non-deterministic function?)"
        except Exception as e:
            out["error"] = f"{type(e).__name__}: {e}"
        out["mismatches"] = found[:5]
        out["examples"] = attempts["n"]

    sys.stdout.write(json.dumps(out, default=str))

_main()
'''


def run_check(workspace: Path, module_path: Path, fn_name: str,
              calls: list[tuple[tuple, dict]], timeout_s: int = 30) -> dict:
    spec = {
        "mode": "check",
        "module_path": str(module_path),
        "fn_name": fn_name,
        "calls": [{"args": a, "kwargs": k} for a, k in calls],
    }
    return run_sandboxed(spec, workspace, timeout_s=timeout_s, harness_src=VERIFY_HARNESS)


def run_differential(workspace: Path, base_module: Path, cand_module: Path,
                     fn_name: str, calls: list[tuple[tuple, dict]],
                     timeout_s: int = 40) -> dict:
    """Compare candidate vs original on explicit inputs inside one sandbox."""
    spec = {
        "mode": "differential",
        "base_module_path": str(base_module),
        "cand_module_path": str(cand_module),
        "fn_name": fn_name,
        "calls": [{"args": a, "kwargs": k} for a, k in calls],
    }
    return run_sandboxed(spec, workspace, timeout_s=timeout_s, harness_src=VERIFY_HARNESS)


def run_property(workspace: Path, base_module: Path, cand_module: Path,
                 fn_name: str, arg_specs: list[str],
                 max_examples: int = 30, timeout_s: int = 60) -> dict:
    spec = {
        "mode": "property",
        "base_module_path": str(base_module),
        "cand_module_path": str(cand_module),
        "fn_name": fn_name,
        "arg_specs": arg_specs,
        "max_examples": max_examples,
    }
    return run_sandboxed(spec, workspace, timeout_s=timeout_s, harness_src=VERIFY_HARNESS)


def write_verify_harness(workspace: Path) -> None:
    d = workspace / ".evolve"
    d.mkdir(parents=True, exist_ok=True)
    (d / "verify_harness.py").write_text(VERIFY_HARNESS, encoding="utf-8")


# --------------------------------------------------------------- input design

def _shrink_seq(x, keep=8):
    if isinstance(x, list):
        return x[:keep]
    return x


def _scalar_edges(v):
    if isinstance(v, bool):
        return [v]
    if isinstance(v, int):
        return [v, 0, 1, -1]
    if isinstance(v, float):
        return [v]
    if isinstance(v, str):
        return [v, "", "a", "a b a"]
    return [v]


def _random_like(v, rng: random.Random):
    if isinstance(v, bool):
        return rng.choice([True, False])
    if isinstance(v, int):
        return rng.randint(-10, 10) if abs(v) < 100 else rng.randint(1, max(2, v // 2))
    if isinstance(v, float):
        return round(rng.uniform(-10, 10), 4)
    if isinstance(v, str):
        vocab = ["alpha", "beta", "gamma", "a", "b"]
        return " ".join(rng.choice(vocab) for _ in range(rng.randint(0, 8)))
    if isinstance(v, list):
        if v and isinstance(v[0], list):
            n = 3
            return [[rng.randint(-9, 9) for _ in range(n)] for _ in range(n)]
        elem = _random_like(v[0], rng) if v else 0
        return [_random_like(v[0], rng) if v else 0 for _ in range(rng.randint(0, 12))] if v else []
    return v


def generate_edge_and_fuzz_cases(fn_name: str, args: tuple, kwargs: dict,
                                 n_fuzz: int = 10) -> list[tuple[tuple, dict]]:
    """Deterministic edge cases + seeded fuzz cases for one target.

    Includes the canonical immune-system input from the specification
    ([5, 2, 5, 1] for dedup-shaped functions).
    """
    rng = random.Random(f"evolve::{fn_name}")
    cases: list[tuple[tuple, dict]] = []

    # canonical spec example for dedup-shaped targets
    if args and isinstance(args[0], list):
        cases.append((([5, 2, 5, 1],) + tuple(a if not isinstance(a, list) else a[:4] for a in args[1:]), dict(kwargs)))

    # shrunk representative input (fast, close to the real workload)
    cases.append((tuple(_shrink_seq(a) for a in args), dict(kwargs)))

    # scalar edge substitutions
    for i, a in enumerate(args):
        if not isinstance(a, (list, dict)):
            for e in _scalar_edges(a):
                mutated = list(args)
                mutated[i] = e
                cases.append((tuple(mutated), dict(kwargs)))

    # empty containers (flat lists only — an empty matrix is outside the domain)
    for i, a in enumerate(args):
        if isinstance(a, list) and not (a and isinstance(a[0], list)):
            mutated = list(args)
            mutated[i] = []
            cases.append((tuple(mutated), dict(kwargs)))

    # seeded fuzz
    for _ in range(n_fuzz):
        cases.append((tuple(_random_like(a, rng) for a in args), dict(kwargs)))

    # dedupe by JSON shape
    seen, unique = set(), []
    for a, k in cases:
        key = json.dumps([a, k], sort_keys=True, default=str)
        if key not in seen:
            seen.add(key)
            unique.append((a, k))
    return unique[:24]


def infer_arg_specs(fn_name: str, args: tuple) -> list[str]:
    """Map sample argument values to Hypothesis strategy descriptors."""
    specs = []
    for i, v in enumerate(args):
        if isinstance(v, bool):
            specs.append("bool")
        elif isinstance(v, int):
            specs.append("int")
        elif isinstance(v, float):
            specs.append("float")
        elif isinstance(v, str):
            specs.append("str")
        elif isinstance(v, list):
            if not v:
                specs.append("list_int")
            elif isinstance(v[0], list):
                specs.append("int_matrix")
            elif isinstance(v[0], bool):
                specs.append("list_int")
            elif isinstance(v[0], int):
                specs.append("list_int")
            elif isinstance(v[0], float):
                specs.append("list_float")
            elif isinstance(v[0], str):
                specs.append("list_str")
            else:
                specs.append("list_int")
        else:
            specs.append("int")
    return specs


# --------------------------------------------------------------- Z3 modelling

class Z3Modeler:
    """Translate pure int->int functions (no loops/calls) into Z3 and search
    for a counterexample of behavioural equivalence between an original and a
    candidate implementation.

    Documented modeling assumptions (reported alongside every result):
      * arguments are bounded integers in [-10^6, 10^6];
      * arguments used as divisors / modulus are constrained strictly positive
        (Python floor division == SMT-LIB Euclidean div for positive divisors);
      * supported constructs: integer arithmetic, comparisons, and/or,
        ternaries, if/elif/else with early returns, single int assignment;
      * loops, function calls, non-integer types -> `unsupported`.

    SAT  -> a counterexample input exists (candidate is NOT equivalent);
    UNSAT-> equivalence established within the modeled domain;
    UNKNOWN / UNSUPPORTED / timeout are reported honestly.
    """

    BOUND = 10 ** 6

    def __init__(self):
        try:
            import z3  # noqa: F401
            self.z3 = z3
            self.available = True
        except Exception:
            self.z3 = None
            self.available = False

    def _translate(self, fn_src: str):
        """Return (param_names, result_expr) or None when unmodelable."""
        import ast as pyast
        if not self.available:
            return None
        try:
            tree = pyast.parse(fn_src)
        except SyntaxError:
            return None
        fn = None
        for node in tree.body:
            if isinstance(node, pyast.FunctionDef):
                fn = node
        if fn is None or not fn.args.args or fn.args.vararg or fn.args.kwarg:
            return None
        params = [a.arg for a in fn.args.args]
        env = {p: self.z3.Int(p) for p in params}
        try:
            _env_out, result = self._exec_block(fn.body, env)
        except ValueError:
            return None
        if result is None:
            return None
        return params, result

    def _exec_block(self, stmts, env):
        """Symbolic execution of a statement block.

        Returns (env_out, return_expr). return_expr composes every return
        path of the block with path guards; None when no return executes.
        """
        import ast as pyast
        z3 = self.z3
        cur = dict(env)
        pending: list[tuple[Any, Any]] = []  # (guard, value)

        def compose():
            out = pending[-1][1]
            for g, v in reversed(pending[:-1]):
                out = z3.If(g, v, out)
            return out

        for st in stmts:
            if isinstance(st, pyast.Return):
                if st.value is None:
                    raise ValueError("bare return")
                v = self._expr(st.value, cur)
                if v is None:
                    raise ValueError("unsupported return expression")
                pending.append((z3.BoolVal(True), v))
                return cur, compose()
            if isinstance(st, pyast.Assign):
                if len(st.targets) != 1 or not isinstance(st.targets[0], pyast.Name):
                    raise ValueError("unsupported assignment target")
                v = self._expr(st.value, cur)
                if v is None:
                    raise ValueError("unsupported assignment expression")
                cur[st.targets[0].id] = v
            elif isinstance(st, pyast.AugAssign):
                if not isinstance(st.target, pyast.Name):
                    raise ValueError("unsupported augassign target")
                v = self._expr(st.value, cur)
                if v is None:
                    raise ValueError("unsupported augassign expression")
                t = cur[st.target.id]
                if isinstance(st.op, pyast.Add):
                    cur[st.target.id] = t + v
                elif isinstance(st.op, pyast.Sub):
                    cur[st.target.id] = t - v
                elif isinstance(st.op, pyast.Mult):
                    cur[st.target.id] = t * v
                elif isinstance(st.op, pyast.FloorDiv):
                    cur[st.target.id] = t / v
                elif isinstance(st.op, pyast.Mod):
                    cur[st.target.id] = t % v
                else:
                    raise ValueError("unsupported augassign operator")
            elif isinstance(st, pyast.If):
                cond = self._expr(st.test, cur)
                if cond is None:
                    raise ValueError("unsupported condition")
                t_env, t_res = self._exec_block(st.body, cur)
                e_env, e_res = self._exec_block(st.orelse or [], cur)
                if t_res is None and e_res is None:
                    merged = dict(e_env)
                    for k, v in t_env.items():
                        ev = e_env.get(k)
                        if ev is None or not v.eq(ev):
                            merged[k] = z3.If(cond, v, ev if ev is not None else v)
                    cur = merged
                elif t_res is not None and e_res is None:
                    pending.append((cond, t_res))
                    cur = e_env  # execution continues on the fall-through path
                elif t_res is None and e_res is not None:
                    pending.append((z3.Not(cond), e_res))
                    cur = t_env
                else:
                    pending.append((cond, t_res))
                    pending.append((z3.Not(cond), e_res))
                    return cur, compose()
            elif isinstance(st, pyast.Pass):
                continue
            elif isinstance(st, pyast.Expr) and isinstance(st.value, pyast.Constant) \
                    and isinstance(st.value.value, str):
                continue  # docstring
            else:
                raise ValueError(f"unsupported statement: {type(st).__name__}")
        if pending:
            return cur, compose()
        return cur, None

    def _expr(self, node, scope):
        import ast as pyast
        z3 = self.z3
        if node is None:
            return z3.IntVal(0)
        if isinstance(node, pyast.Constant):
            if isinstance(node.value, int) and not isinstance(node.value, bool):
                return z3.IntVal(node.value)
            return None
        if isinstance(node, pyast.Name):
            return scope.get(node.id)
        if isinstance(node, pyast.BinOp):
            left = self._expr(node.left, scope)
            right = self._expr(node.right, scope)
            if left is None or right is None:
                return None
            if isinstance(node.op, pyast.Add):
                return left + right
            if isinstance(node.op, pyast.Sub):
                return left - right
            if isinstance(node.op, pyast.Mult):
                return left * right
            if isinstance(node.op, pyast.FloorDiv):
                return left / right          # SMT-LIB Euclidean div
            if isinstance(node.op, pyast.Mod):
                return left % right
            if isinstance(node.op, pyast.Pow):
                if isinstance(node.right, pyast.Constant) and \
                        isinstance(node.right.value, int) and 0 <= node.right.value <= 8:
                    out = z3.IntVal(1)
                    for _ in range(node.right.value):
                        out = out * left
                    return out
                return None
            return None
        if isinstance(node, pyast.UnaryOp):
            v = self._expr(node.operand, scope)
            if v is None:
                return None
            if isinstance(node.op, pyast.USub):
                return -v
            if isinstance(node.op, pyast.UAdd):
                return v
            if isinstance(node.op, pyast.Not):
                return z3.Not(v)
            return None
        if isinstance(node, pyast.Compare):
            left = self._expr(node.left, scope)
            if left is None:
                return None
            conds = []
            cur = left
            for op, comp in zip(node.ops, node.comparators):
                right = self._expr(comp, scope)
                if right is None:
                    return None
                if isinstance(op, pyast.Eq):
                    conds.append(cur == right)
                elif isinstance(op, pyast.NotEq):
                    conds.append(cur != right)
                elif isinstance(op, pyast.Lt):
                    conds.append(cur < right)
                elif isinstance(op, pyast.LtE):
                    conds.append(cur <= right)
                elif isinstance(op, pyast.Gt):
                    conds.append(cur > right)
                elif isinstance(op, pyast.GtE):
                    conds.append(cur >= right)
                else:
                    return None
                cur = right
            out = conds[0]
            for c in conds[1:]:
                out = z3.And(out, c)
            return out
        if isinstance(node, pyast.BoolOp):
            vals = [self._expr(v, scope) for v in node.values]
            if any(v is None for v in vals):
                return None
            return z3.And(*vals) if isinstance(node.op, pyast.And) else z3.Or(*vals)
        if isinstance(node, pyast.IfExp):
            cond = self._expr(node.test, scope)
            a = self._expr(node.body, scope)
            b = self._expr(node.orelse, scope)
            if cond is None or a is None or b is None:
                return None
            return z3.If(cond, a, b)
        if isinstance(node, pyast.Call) and isinstance(node.func, pyast.Name) \
                and node.func.id in ("min", "max") and len(node.args) == 2:
            a = self._expr(node.args[0], scope)
            b = self._expr(node.args[1], scope)
            if a is None or b is None:
                return None
            return z3.If(a <= b, a, b) if node.func.id == "min" else z3.If(a >= b, a, b)
        return None

    def _is_divisor(self, param: str, srcs: list[str]) -> bool:
        import re
        for src in srcs:
            if re.search(rf"(//|%)\s*{re.escape(param)}\b", src):
                return True
        return False

    def verify_equivalence(self, base_src: str, cand_src: str,
                           param_kinds=None, timeout_ms: int = 8000) -> dict:
        assumptions = ("modeled domain: bounded integers in [-10^6, 10^6]; "
                       "divisor/modulus arguments constrained > 0; "
                       "no loops or calls modeled")
        if not self.available:
            return {"status": "unsupported",
                    "detail": "Z3 solver not installed in this environment",
                    "assumptions": assumptions}
        if param_kinds and any(k != "int" for k in param_kinds):
            return {"status": "unsupported",
                    "detail": "modeled domain covers pure int->int functions only",
                    "assumptions": assumptions}
        base = self._translate(base_src)
        cand = self._translate(cand_src)
        if base is None:
            return {"status": "unsupported",
                    "detail": "original function is outside the modeled subset "
                              "(loops, calls or non-int types)",
                    "assumptions": assumptions}
        if cand is None:
            return {"status": "unsupported",
                    "detail": "candidate is outside the modeled subset",
                    "assumptions": assumptions}
        bparams, bexpr = base
        cparams, cexpr = cand
        if bparams != cparams:
            return {"status": "unsupported", "detail": "signature mismatch",
                    "assumptions": assumptions}
        z3 = self.z3
        solver = z3.Solver()
        solver.set(timeout=timeout_ms)
        for p in bparams:
            solver.add(z3.Int(p) >= -self.BOUND, z3.Int(p) <= self.BOUND)
            if self._is_divisor(p, [base_src, cand_src]):
                solver.add(z3.Int(p) > 0)
        try:
            solver.add(bexpr != cexpr)
        except Exception as e:
            return {"status": "unsupported", "detail": f"constraint build failed: {e}",
                    "assumptions": assumptions}
        res = solver.check()
        if res == z3.sat:
            model = solver.model()
            cex = {}
            for p in bparams:
                try:
                    v = model.eval(z3.Int(p), model_completion=True)
                    cex[p] = v.as_long()
                except Exception:
                    cex[p] = 0
            return {"status": "sat", "counterexample": cex,
                    "detail": "inputs found where candidate output differs "
                              "from the original within the modeled domain",
                    "assumptions": assumptions}
        if res == z3.unsat:
            return {"status": "unsat",
                    "detail": "no input in the modeled domain produces a different "
                              "output — equivalence established for this subset",
                    "assumptions": assumptions}
        return {"status": "unknown", "detail": "solver inconclusive within budget",
                "assumptions": assumptions}


def z3_verify_pair(base_src: str, cand_src: str, param_kinds=None) -> dict:
    return Z3Modeler().verify_equivalence(base_src, cand_src, param_kinds)

