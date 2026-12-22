"""Mutator — turns strategy output into real candidate implementations.

Given a module file, a target function and a strategy, produce a full variant
module (imports/prelude spliced, function replaced) plus a unified diff
against the original module. The original baseline is never modified.
"""
from __future__ import annotations

import ast
import difflib
from pathlib import Path
from typing import Optional

from .strategies import Strategy, function_complexity


def find_fn_block(module_text: str, fn_name: str) -> Optional[tuple[int, int, str]]:
    """Return (start_line_0, end_line_0_exclusive, fn_text) for a top-level function."""
    try:
        tree = ast.parse(module_text)
    except SyntaxError:
        return None
    for node in tree.body:
        if isinstance(node, ast.FunctionDef) and node.name == fn_name:
            lines = module_text.splitlines(keepends=True)
            block = "".join(lines[node.lineno - 1: node.end_lineno])
            return (node.lineno - 1, node.end_lineno, block)
    return None


def _insertion_line(module_text: str) -> int:
    """Line index after the module docstring where imports can be prepended."""
    try:
        tree = ast.parse(module_text)
    except SyntaxError:
        return 0
    if tree.body and isinstance(tree.body[0], ast.Expr) and \
            isinstance(tree.body[0].value, ast.Constant) and \
            isinstance(tree.body[0].value.value, str):
        return tree.body[0].end_lineno
    return 0


def splice_variant(module_text: str, fn_name: str, strategy: Strategy,
                   new_fn_text: str) -> Optional[str]:
    """Build the full variant module text."""
    block = find_fn_block(module_text, fn_name)
    if block is None:
        return None
    start, end, _old = block
    lines = module_text.splitlines(keepends=True)
    out = []
    # module prelude (e.g. cache dicts) and imports go after the docstring
    ins = _insertion_line(module_text)
    prelude = list(strategy.prelude or [])
    imports = list(strategy.imports or [])
    prelude_block = ""
    if prelude:
        prelude_block = "\n".join(prelude) + "\n\n"
    import_block = ("\n".join(imports) + "\n\n") if imports else ""
    for i, line in enumerate(lines):
        if i == ins and (imports or prelude):
            out.append(import_block)
            if prelude:
                out.append(prelude_block)
        if i == start:
            if not new_fn_text.endswith("\n"):
                new_fn_text += "\n"
            out.append(new_fn_text)
        elif start < i < end or i == start:
            continue  # replaced block (end is exclusive; start handled above)
        else:
            out.append(line)
    # ensure the replaced block didn't leave stray blank handling
    return "".join(out)


def unified_diff(original_text: str, variant_text: str,
                 from_file: str, to_file: str) -> str:
    diff = difflib.unified_diff(
        original_text.splitlines(), variant_text.splitlines(),
        fromfile=from_file, tofile=to_file, lineterm="", n=3,
    )
    return "\n".join(diff)


def mutate(module_path: Path, fn_name: str, strategy: Strategy) -> Optional[dict]:
    """Produce a candidate implementation. Returns None when not applicable."""
    original_text = module_path.read_text(encoding="utf-8")
    block = find_fn_block(original_text, fn_name)
    if block is None:
        return None
    _s, _e, fn_text = block
    if not strategy.match(fn_text):
        return None
    new_fn = strategy.apply(fn_text)
    if new_fn is None:
        return None
    variant_text = splice_variant(original_text, fn_name, strategy, new_fn)
    if variant_text is None:
        return None
    try:
        compile(variant_text, str(module_path.name), "exec")
    except SyntaxError:
        return None
    diff = unified_diff(original_text, variant_text,
                        f"a/{module_path.name}", f"b/{module_path.name}")
    complexity = function_complexity(new_fn)
    return {
        "module_path": str(module_path),
        "variant_text": variant_text,
        "diff": diff,
        "complexity": complexity,
        "fn_complexity_before": function_complexity(fn_text),
    }


def crossover(parent_a_text: str, parent_b_text: str, fn_name: str,
              strategy_b: Strategy) -> Optional[dict]:
    """Combine two parents: apply parent B's strategy on top of parent A's source.

    A genuine crossover inherits parent A's diff and extends it with parent B's
    transformation. If B's pattern no longer matches A's output, the parents are
    incompatible and None is returned (conflict detection).
    """
    block = find_fn_block(parent_a_text, fn_name)
    if block is None:
        return None
    _s, _e, fn_text = block
    if not strategy_b.match(fn_text):
        return None
    new_fn = strategy_b.apply(fn_text)
    if new_fn is None:
        return None
    # merge B's imports/prelude into A's variant if missing
    merged = parent_a_text
    prelude = list(strategy_b.prelude or [])
    imports = [i for i in (strategy_b.imports or []) if i not in parent_a_text]
    if imports:
        ins = _insertion_line(merged)
        lines = merged.splitlines(keepends=True)
        lines.insert(ins, "\n".join(imports) + "\n\n")
        merged = "".join(lines)
    if prelude:
        ins = _insertion_line(merged)
        lines = merged.splitlines(keepends=True)
        lines.insert(ins, "\n".join(prelude) + "\n\n")
        merged = "".join(lines)
    variant_text = splice_variant(merged, fn_name, strategy_b, new_fn)
    if variant_text is None:
        return None
    try:
        compile(variant_text, "<offspring>", "exec")
    except SyntaxError:
        return None
    return {"variant_text": variant_text}
