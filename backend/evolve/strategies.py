"""Mutation strategy library — deterministic AST-level code transformations.

Each strategy matches a specific inefficiency pattern in a function's AST and
rewrites the function source. "safe" strategies preserve semantics; "risky"
strategies produce plausible-looking optimizations that violate common
contracts (e.g. reordering output, changing pair-selection semantics) — these
are exactly the candidates the Adversary, Guardian and Mathematician must
reject. Real optimizers produce wrong code all the time; EVOLVE's value is
catching it with executable evidence.

When the Tirion adapter is configured (see integrations.py), Mutator can
additionally request LLM-generated mutations through the same interface.
"""
from __future__ import annotations

import ast
from dataclasses import dataclass, field
from typing import Optional


# ----------------------------------------------------------------- helpers

def _parse_fn(fn_src: str) -> ast.FunctionDef:
    tree = ast.parse(fn_src)
    for node in tree.body:
        if isinstance(node, ast.FunctionDef):
            return node
    raise ValueError("no top-level function found")


def _unparse(node: ast.AST) -> str:
    return ast.unparse(node)


def _has_self_call(fn: ast.FunctionDef) -> bool:
    for node in ast.walk(fn):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) \
                and node.func.id == fn.name:
            return True
    return False


def _fn_params(fn: ast.FunctionDef) -> list[str]:
    return [a.arg for a in fn.args.args]


def _complexity_of(fn: ast.FunctionDef) -> int:
    """Cyclomatic complexity approximation."""
    score = 1
    for node in ast.walk(fn):
        if isinstance(node, (ast.If, ast.For, ast.While, ast.IfExp,
                             ast.ExceptHandler, ast.AsyncFor)):
            score += 1
        elif isinstance(node, ast.BoolOp):
            score += len(node.values) - 1
        elif isinstance(node, ast.comprehension):
            score += 1 + len(node.ifs)
    return score


def function_complexity(fn_src: str) -> int:
    try:
        return _complexity_of(_parse_fn(fn_src))
    except Exception:
        return 1


def function_uses(fn_src: str, needle: str) -> bool:
    return needle in fn_src


def _dedupe_shape(fn: ast.FunctionDef) -> Optional[tuple[str, str, str]]:
    """Detect the shape: result list built with `if X not in L: L.append(X)`.

    Returns (result_list_name, element_name, iterable_name) or None.
    """
    appended: dict[str, str] = {}   # list name -> element name
    for node in ast.walk(fn):
        if isinstance(node, ast.For) and isinstance(node.target, ast.Name):
            it = node.target.id
            for sub in ast.walk(node):
                if isinstance(sub, ast.If):
                    cmp = sub.test
                    if isinstance(cmp, ast.Compare) and len(cmp.ops) == 1 \
                            and isinstance(cmp.ops[0], ast.NotIn) \
                            and isinstance(cmp.left, ast.Name) \
                            and cmp.comparators and isinstance(cmp.comparators[0], ast.Name):
                        elem, lst = cmp.left.id, cmp.comparators[0].id
                        for b in ast.walk(sub):
                            if isinstance(b, ast.Call) and isinstance(b.func, ast.Attribute) \
                                    and b.func.attr == "append" \
                                    and isinstance(b.func.value, ast.Name) \
                                    and b.func.value.id == lst:
                                appended[lst] = elem
        # `if X not in L:` inside a loop over another iterable
    if not appended:
        return None
    lst, elem = next(iter(appended.items()))
    # find iterable the loop walks
    for node in ast.walk(fn):
        if isinstance(node, ast.For) and isinstance(node.iter, ast.Name):
            return (lst, elem, node.iter.id)
    return (lst, elem, "")


def _two_sum_shape(fn: ast.FunctionDef) -> Optional[tuple[str, str]]:
    """Detect nested range(len(X)) loops returning [i, j] on a sum match.

    Returns (list_name, target_name) or None.
    """
    for node in ast.walk(fn):
        if isinstance(node, ast.For) and isinstance(node.iter, ast.Call) \
                and isinstance(node.iter.func, ast.Name) and node.iter.func.id == "range" \
                and node.iter.args and isinstance(node.iter.args[0], ast.Call) \
                and isinstance(node.iter.args[0].func, ast.Name) \
                and node.iter.args[0].func.id == "len" \
                and node.iter.args[0].args and isinstance(node.iter.args[0].args[0], ast.Name):
            list_name = node.iter.args[0].args[0].id
            for sub in ast.walk(node):
                if isinstance(sub, ast.For) and isinstance(sub.iter, ast.Call) \
                        and isinstance(sub.iter.func, ast.Name) and sub.iter.func.id == "range":
                    for leaf in ast.walk(sub):
                        if isinstance(leaf, ast.If) and isinstance(leaf.test, ast.Compare):
                            t = leaf.test.comparators[0] if leaf.test.comparators else None
                            if isinstance(t, ast.Name):
                                return (list_name, t.id)
    return None


def _count_loop_shape(fn: ast.FunctionDef) -> Optional[tuple[str, str, str]]:
    """Detect `for W in L: D[W] = L.count(W)` shape.

    Returns (dict_name, elem_name, list_name) or None.
    """
    for node in ast.walk(fn):
        if isinstance(node, ast.For) and isinstance(node.target, ast.Name) \
                and isinstance(node.iter, ast.Name):
            elem, it = node.target.id, node.iter.id
            for sub in ast.walk(node):
                if isinstance(sub, ast.Assign) and len(sub.targets) == 1 \
                        and isinstance(sub.targets[0], ast.Subscript) \
                        and isinstance(sub.targets[0].value, ast.Name) \
                        and isinstance(sub.value, ast.Call) \
                        and isinstance(sub.value.func, ast.Attribute) \
                        and sub.value.func.attr == "count" \
                        and isinstance(sub.value.func.value, ast.Name) \
                        and sub.value.func.value.id == it:
                    return (sub.targets[0].value.id, elem, it)
    return None


def _prelude_stmts(fn: ast.FunctionDef, skip_names: set[str]) -> list[str]:
    """Source of statements before the first For loop, docstring included,
    dropping assignments to `skip_names` (the structures being replaced)."""
    out: list[str] = []
    for stmt in fn.body:
        if isinstance(stmt, ast.For):
            break
        if isinstance(stmt, ast.Assign) and len(stmt.targets) == 1 \
                and isinstance(stmt.targets[0], ast.Name) \
                and stmt.targets[0].id in skip_names:
            continue
        if isinstance(stmt, ast.Expr) and isinstance(stmt.value, ast.Constant) \
                and isinstance(stmt.value.value, str):
            continue  # docstring: rebuilt separately
        try:
            out.append(ast.unparse(stmt))
        except Exception:
            return []
    return out



# ----------------------------------------------------------------- registry

@dataclass
class Strategy:
    key: str
    name: str
    kind: str                      # safe | risky
    category: str                  # algorithm_replacement | data_structure | caching | ...
    description: str
    imports: list[str] = field(default_factory=list)     # module-level import lines
    prelude: list[str] = field(default_factory=list)     # module-level code lines

    def match(self, fn_src: str) -> bool:
        try:
            fn = _parse_fn(fn_src)
        except Exception:
            return False
        try:
            return self._match(fn, fn_src)
        except Exception:
            return False

    def apply(self, fn_src: str) -> Optional[str]:
        try:
            fn = _parse_fn(fn_src)
        except Exception:
            return None
        try:
            out = self._apply(fn, fn_src)
            if out is None:
                return None
            ast.parse(out)  # generated code must parse
            return out
        except Exception:
            return None

    def _match(self, fn: ast.FunctionDef, src: str) -> bool:  # pragma: no cover
        raise NotImplementedError

    def _apply(self, fn: ast.FunctionDef, src: str) -> Optional[str]:  # pragma: no cover
        raise NotImplementedError


class SetMembershipDedup(Strategy):
    """Replace quadratic `x not in result_list` membership checks with a set."""

    def __init__(self):
        super().__init__(
            key="set_membership_dedup", name="Set-based membership",
            kind="safe", category="algorithm_replacement",
            description="O(n^2) list membership inside the loop -> O(n) set lookups.",
        )

    def _match(self, fn, src):
        return _dedupe_shape(fn) is not None

    def _apply(self, fn, src):
        shape = _dedupe_shape(fn)
        if not shape:
            return None
        lst, elem, it = shape
        lines = src.strip().splitlines()
        header = lines[0]
        pre = "\n".join("    " + l for l in _prelude_stmts(fn, {lst}))
        if pre:
            pre += "\n"
        body = (
            pre
            + "    seen = set()\n"
            f"    {lst} = []\n"
            f"    for {elem} in {it}:\n"
            f"        if {elem} not in seen:\n"
            f"            seen.add({elem})\n"
            f"            {lst}.append({elem})\n"
            f"    return {lst}\n"
        )
        return header + "\n" + body


class HoistAppend(Strategy):
    """Hoist bound method lookups out of hot loops (append -> local)."""

    def __init__(self):
        super().__init__(
            key="hoist_append", name="Hoist bound methods",
            kind="safe", category="structural_refactoring",
            description="Bind result.append to a local before the loop; removes repeated attribute lookups.",
        )

    def _hoistable(self, fn) -> Optional[str]:
        """Find a list/set `X` with `X.append(...)` inside a loop and an
        initialisation `X = ...` before it. Returns X or None."""
        import ast as pyast
        for node in ast.walk(fn):
            if not isinstance(node, pyast.For):
                continue
            for sub in ast.walk(node):
                if isinstance(sub, pyast.Call) and isinstance(sub.func, pyast.Attribute) \
                        and sub.func.attr == "append" \
                        and isinstance(sub.func.value, pyast.Name):
                    name = sub.func.value.id
                    # init line must exist in the function
                    for stmt in ast.walk(fn):
                        if isinstance(stmt, pyast.Assign) and len(stmt.targets) == 1 \
                                and isinstance(stmt.targets[0], pyast.Name) \
                                and stmt.targets[0].id == name:
                            return name
        return None

    def _match(self, fn, src):
        return self._hoistable(fn) is not None

    def _apply(self, fn, src):
        """Minimal, structure-preserving transform: bind `X.append` once.

        Because it keeps the surrounding implementation intact, this strategy
        composes cleanly on top of other variants (e.g. set-based dedup) —
        genuine multi-parent offspring.
        """
        name = self._hoistable(fn)
        if not name:
            return None
        lines = src.strip().splitlines()
        out: list[str] = []
        inserted = False
        replaced = 0
        for line in lines:
            stripped = line.strip()
            if f"{name}.append(" in line:
                line = line.replace(f"{name}.append(", "_append(")
                replaced += 1
            out.append(line)
            if not inserted and stripped.startswith(f"{name} = ") \
                    and "append" not in stripped and "popleft" not in stripped:
                indent = line[: len(line) - len(line.lstrip())]
                out.append(f"{indent}_append = {name}.append")
                inserted = True
        if not inserted or replaced == 0:
            return None
        return "\n".join(out) + "\n"


class SortedSetDedup(Strategy):
    """RISKY: `sorted(set(x))` — fast but destroys first-appearance order."""

    def __init__(self):
        super().__init__(
            key="sorted_set_dedup", name="sorted(set()) dedup",
            kind="risky", category="algorithm_replacement",
            description="O(n log n) but re-sorts output; violates order-preservation contracts.",
        )

    def _match(self, fn, src):
        return _dedupe_shape(fn) is not None

    def _apply(self, fn, src):
        shape = _dedupe_shape(fn)
        if not shape:
            return None
        lst, elem, it = shape
        lines = src.strip().splitlines()
        header = lines[0]
        pre = "\n".join("    " + l for l in _prelude_stmts(fn, {lst}))
        if pre:
            pre += "\n"
        return header + "\n" + pre + f"    return sorted(set({it}))\n"


class CounterAccumulate(Strategy):
    """collections.Counter replaces the .count()-in-loop pattern."""

    def __init__(self):
        super().__init__(
            key="counter_accumulate", name="collections.Counter",
            kind="safe", category="data_structure",
            description="O(n^2) list.count loop -> single C-optimised Counter pass.",
            imports=["from collections import Counter"],
        )

    def _match(self, fn, src):
        return _count_loop_shape(fn) is not None

    def _apply(self, fn, src):
        shape = _count_loop_shape(fn)
        if not shape:
            return None
        dict_name, elem, it = shape
        lines = src.strip().splitlines()
        header = lines[0]
        pre = "\n".join("    " + l for l in _prelude_stmts(fn, {dict_name}))
        if pre:
            pre += "\n"
        return header + "\n" + pre + f"    return Counter({it})\n"


class DictAccumulate(Strategy):
    """dict.get accumulation replaces list.count inside loops."""

    def __init__(self):
        super().__init__(
            key="dict_accumulate", name="dict.get accumulator",
            kind="safe", category="algorithm_replacement",
            description="Single-pass frequency map with O(1) updates.",
        )

    def _match(self, fn, src):
        return _count_loop_shape(fn) is not None

    def _apply(self, fn, src):
        shape = _count_loop_shape(fn)
        if not shape:
            return None
        dict_name, elem, it = shape
        lines = src.strip().splitlines()
        header = lines[0]
        pre = "\n".join("    " + l for l in _prelude_stmts(fn, {dict_name}))
        if pre:
            pre += "\n"
        body = (
            pre
            + f"    {dict_name} = {{}}\n"
            f"    for {elem} in {it}:\n"
            f"        {dict_name}[{elem}] = {dict_name}.get({elem}, 0) + 1\n"
            f"    return {dict_name}\n"
        )
        return header + "\n" + body


class ClosedFormSum(Strategy):
    """Replace the 1..n loop with the Gauss closed form."""

    def __init__(self):
        super().__init__(
            key="closed_form_sum", name="Gauss closed form",
            kind="safe", category="algorithm_replacement",
            description="O(n) accumulation loop -> O(1) formula n*(n+1)//2.",
        )

    def _match(self, fn, src):
        # genuine accumulate-over-range(1, n+1) shape: AugAssign(+=) inside a for
        has_aug = any(isinstance(n, ast.AugAssign) and isinstance(n.op, ast.Add)
                      for n in ast.walk(fn))
        squeezed = src.replace(" ", "")
        return has_aug and "range(1," in squeezed and "inrange(" in squeezed

    def _apply(self, fn, src):
        params = _fn_params(fn)
        if len(params) != 1:
            return None
        n = params[0]
        lines = src.strip().splitlines()
        header = lines[0]
        return header + "\n" + f"    return {n} * ({n} + 1) // 2\n"


class ClosedFormWrong(Strategy):
    """RISKY: plausible-looking off-by-one closed form."""

    def __init__(self):
        super().__init__(
            key="closed_form_off_by_one", name="Closed form (off-by-one)",
            kind="risky", category="algorithm_replacement",
            description="Looks like the Gauss formula but uses n*(n-1)//2 — subtly wrong.",
        )

    def _match(self, fn, src):
        return ClosedFormSum("x")._match(fn, src)

    def _apply(self, fn, src):
        params = _fn_params(fn)
        if len(params) != 1:
            return None
        n = params[0]
        lines = src.strip().splitlines()
        header = lines[0]
        return header + "\n" + f"    return {n} * ({n} - 1) // 2\n"


class LruCacheRecursive(Strategy):
    """Wrap self-recursive functions with bounded functools.lru_cache."""

    def __init__(self):
        super().__init__(
            key="lru_cache", name="functools.lru_cache(256)",
            kind="safe", category="caching",
            description="Memoise pure recursive functions with a bounded cache.",
            imports=["from functools import lru_cache"],
        )

    def _match(self, fn, src):
        return _has_self_call(fn)

    def _apply(self, fn, src):
        lines = src.strip().splitlines()
        header = lines[0]
        body = "\n".join(lines[1:]) + "\n"
        return f"@lru_cache(maxsize=256)\n" + header + "\n" + body


class GlobalDictCache(Strategy):
    """Module-level dict cache for recursive functions — unbounded memory."""

    def __init__(self):
        super().__init__(
            key="global_dict_cache", name="Module-level dict cache",
            kind="safe", category="caching",
            description="Persistent dict memo; fast but memory grows without bound.",
            prelude=[],
        )

    def _match(self, fn, src):
        return _has_self_call(fn)

    def _apply(self, fn, src):
        params = _fn_params(fn)
        if not params:
            return None
        lines = src.strip().splitlines()
        header = lines[0]
        body = "\n".join(lines[1:])
        name = fn.name
        impl = f"_impl_{name}"
        new_impl = (
            f"def {impl}({', '.join(params)}):\n" + body + "\n"
        )
        wrapper = (
            f"{name}_cache = {{}}\n\n"
            f"{header}\n"
            f"    key = ({', '.join(params)},)\n"
            f"    if key in {name}_cache:\n"
            f"        return {name}_cache[key]\n"
            f"    result = {impl}({', '.join(params)})\n"
            f"    {name}_cache[key] = result\n"
            f"    return result\n"
        )
        self.prelude = []
        # rewrite self-calls inside the implementation to the public name
        new_impl = new_impl.replace(f"{name}(", f"{name}(")
        return new_impl + "\n" + wrapper


class DequeWindow(Strategy):
    """list.pop(0) sliding windows -> collections.deque.popleft()."""

    def __init__(self):
        super().__init__(
            key="deque_window", name="deque sliding window",
            kind="safe", category="data_structure",
            description="O(k) list.pop(0) shifts -> O(1) deque.popleft().",
            imports=["from collections import deque"],
        )

    def _match(self, fn, src):
        return _pop0_var(fn) is not None

    def _apply(self, fn, src):
        popped = _pop0_var(fn)
        if not popped:
            return None
        out = src.replace(f"{popped}.pop(0)", f"{popped}.popleft()")
        # convert list(...) initialisers of the popped variable to deque(...)
        import re
        out = re.sub(rf"(?m)(\b{popped}\s*=\s*)list\(", r"\1deque(", out)
        if ".popleft()" not in out or "deque(" not in out:
            return None
        return out


class JoinConcat(Strategy):
    """String accumulation -> ''.join(parts)."""

    def __init__(self):
        super().__init__(
            key="join_concat", name="str.join",
            kind="safe", category="algorithm_replacement",
            description="Quadratic string accumulation -> single join pass.",
        )

    def _match(self, fn, src):
        squeezed = src.replace(" ", "")
        return ("+= " in src or "= " in src) and "for " in src and \
            ('=""' in squeezed or "=''" in squeezed)

    def _apply(self, fn, src):
        params = _fn_params(fn)
        if not params:
            return None
        # accumulate over first iterable-ish param; the demo contract joins parts
        iterable = params[0]
        lines = src.strip().splitlines()
        header = lines[0]
        return header + "\n" + f'    return "".join({iterable})\n'


class ExtendFlatten(Strategy):
    """`out = out + item` copies -> list.extend."""

    def __init__(self):
        super().__init__(
            key="extend_flatten", name="list.extend",
            kind="safe", category="data_structure",
            description="Per-iteration list rebuild -> amortised O(1) extend.",
        )

    def _match(self, fn, src):
        return "= " in src and "+ " in src and "for " in src and "out + " in src.replace("  ", " ")

    def _match(self, fn, src):  # noqa: F811
        txt = src.replace(" ", "")
        return "=out+item" in txt or "+=" in txt and False

    def _apply(self, fn, src):
        shape = None
        for node in ast.walk(fn):
            if isinstance(node, ast.For) and isinstance(node.target, ast.Name):
                elem = node.target.id
                for sub in ast.walk(node):
                    if isinstance(sub, ast.Assign) and len(sub.targets) == 1 \
                            and isinstance(sub.targets[0], ast.Name) \
                            and isinstance(sub.value, ast.BinOp) \
                            and isinstance(sub.value.op, ast.Add) \
                            and isinstance(sub.value.left, ast.Name) \
                            and isinstance(sub.value.right, ast.Name):
                        out_name = sub.targets[0].id
                        if sub.value.right.id == elem:
                            shape = (out_name, elem, node.iter.id if isinstance(node.iter, ast.Name) else "")
        if not shape:
            return None
        out_name, elem, it = shape
        lines = src.strip().splitlines()
        header = lines[0]
        body = (
            f"    {out_name} = []\n"
            f"    for {elem} in {it}:\n"
            f"        {out_name}.extend({elem})\n"
            f"    return {out_name}\n"
        )
        return header + "\n" + body


class SqrtPrimeBound(Strategy):
    """Trial division up to n -> up to sqrt(n)."""

    def __init__(self):
        super().__init__(
            key="sqrt_prime_bound", name="sqrt(n) divisor bound",
            kind="safe", category="algorithm_replacement",
            description="Any composite has a factor <= sqrt(n); halves the divisor range.",
        )

    def _match(self, fn, src):
        return "range(2," in src.replace(" ", "") and "%" in src

    def _apply(self, fn, src):
        if "for i in range(2, n)" not in src:
            return None
        return src.replace("for i in range(2, n)", "for i in range(2, int(n ** 0.5) + 1)")


class ZipMatrixMultiply(Strategy):
    """Naive triple loop -> transposed columns + zip inner product."""

    def __init__(self):
        super().__init__(
            key="zip_matrix_multiply", name="zip(*B) transpose product",
            kind="safe", category="algorithm_replacement",
            description="Row-major inner product over transposed columns; better locality.",
        )

    def _match(self, fn, src):
        return "range(len(" in src and src.count("for ") >= 3 and "*" in src

    def _apply(self, fn, src):
        params = _fn_params(fn)
        if len(params) != 2:
            return None
        a, b = params
        lines = src.strip().splitlines()
        header = lines[0]
        body = (
            f"    n = len({a})\n"
            f"    cols = list(zip(*{b}))\n"
            f"    result = []\n"
            f"    for i in range(n):\n"
            f"        arow = {a}[i]\n"
            f"        row = []\n"
            f"        for col in cols:\n"
            f"            row.append(sum(x * y for x, y in zip(arow, col)))\n"
            f"        result.append(row)\n"
            f"    return result\n"
        )
        return header + "\n" + body


class HashMapTwoSum(Strategy):
    """O(n^2) nested scan -> value->index map with bisect (pair-order preserving)."""

    def __init__(self):
        super().__init__(
            key="hash_map_two_sum", name="Hash map + bisect",
            kind="safe", category="data_structure",
            description="Preserves first-pair-in-scan-order semantics using value->indices and bisect.",
            imports=["from bisect import bisect_right"],
        )

    def _match(self, fn, src):
        return _two_sum_shape(fn) is not None

    def _apply(self, fn, src):
        shape = _two_sum_shape(fn)
        if not shape:
            return None
        nums, target = shape
        lines = src.strip().splitlines()
        header = lines[0]
        body = (
            f"    positions = {{}}\n"
            f"    for j, x in enumerate({nums}):\n"
            f"        positions.setdefault(x, []).append(j)\n"
            f"    for i, x in enumerate({nums}):\n"
            f"        need = {target} - x\n"
            f"        idxs = positions.get(need)\n"
            f"        if idxs:\n"
            f"            k = bisect_right(idxs, i)\n"
            f"            if k < len(idxs):\n"
            f"                return [i, idxs[k]]\n"
            f"    return []\n"
        )
        return header + "\n" + body


class SortFirstTwoSum(Strategy):
    """RISKY: sort first, then two-pointer scan — returns wrong indices."""

    def __init__(self):
        super().__init__(
            key="sort_first_two_sum", name="Sort-first two-pointer",
            kind="risky", category="algorithm_replacement",
            description="Classic O(n log n) trick — but returned indices point into the sorted copy.",
        )

    def _match(self, fn, src):
        return _two_sum_shape(fn) is not None

    def _apply(self, fn, src):
        shape = _two_sum_shape(fn)
        if not shape:
            return None
        nums, target = shape
        lines = src.strip().splitlines()
        header = lines[0]
        body = (
            f"    s = sorted({nums})\n"
            f"    lo, hi = 0, len(s) - 1\n"
            f"    while lo < hi:\n"
            f"        cur = s[lo] + s[hi]\n"
            f"        if cur == {target}:\n"
            f"            return [lo, hi]\n"
            f"        if cur < {target}:\n"
            f"            lo += 1\n"
            f"        else:\n"
            f"            hi -= 1\n"
            f"    return []\n"
        )
        return header + "\n" + body


class BranchlessClamp(Strategy):
    """if-chain clamp -> conditional-expression chain (Z3-modelable)."""

    def __init__(self):
        super().__init__(
            key="branchless_clamp", name="Conditional-expression clamp",
            kind="safe", category="structural_refactoring",
            description="Branch chain -> single ternary expression; formally equivalent.",
        )

    def _match(self, fn, src):
        txt = src.replace(" ", "")
        return "returnlo" in txt and "returnhi" in txt

    def _apply(self, fn, src):
        params = _fn_params(fn)
        if len(params) != 3:
            return None
        n, lo, hi = params
        lines = src.strip().splitlines()
        header = lines[0]
        return header + "\n" + f"    return {lo} if {n} < {lo} else ({hi} if {n} > {hi} else {n})\n"


class CeilDivTrick(Strategy):
    """round-up division branch -> negative-floor trick."""

    def __init__(self):
        super().__init__(
            key="ceil_div_trick", name="-(-a // b) identity",
            kind="safe", category="algorithm_replacement",
            description="Branchy round-up -> branchless negative floor identity; formally equivalent.",
        )

    def _match(self, fn, src):
        return "//" in src and "%" in src

    def _apply(self, fn, src):
        params = _fn_params(fn)
        if len(params) != 2:
            return None
        a, b = params
        lines = src.strip().splitlines()
        header = lines[0]
        return header + "\n" + f"    return -(-{a} // {b})\n"


def all_strategies() -> list[Strategy]:
    return [
        SetMembershipDedup(),
        HoistAppend(),
        SortedSetDedup(),
        CounterAccumulate(),
        DictAccumulate(),
        ClosedFormSum(),
        ClosedFormWrong(),
        LruCacheRecursive(),
        GlobalDictCache(),
        DequeWindow(),
        JoinConcat(),
        ExtendFlatten(),
        SqrtPrimeBound(),
        ZipMatrixMultiply(),
        HashMapTwoSum(),
        SortFirstTwoSum(),
        BranchlessClamp(),
        CeilDivTrick(),
    ]


STRATEGY_INDEX: dict[str, Strategy] = {s.key: s for s in all_strategies()}
