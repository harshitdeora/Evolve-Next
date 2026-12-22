"""Nested-list utilities with copy-heavy accumulation."""


def flatten(nested):
    """Flatten one level of nesting. Contract: preserve element order."""
    out = []
    for item in nested:
        out = out + item  # O(n^2): builds a new list each iteration
    return out
