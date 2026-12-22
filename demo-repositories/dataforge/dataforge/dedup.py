"""Order-preserving duplicate removal.

Contract: return the unique elements of `items` in their original order of
first appearance. See tests/test_dedup.py — order preservation is REQUIRED.
"""


def dedup_preserve_order(items):
    """Remove duplicates while preserving first-appearance order. O(n^2)."""
    result = []
    for item in items:
        if item not in result:
            result.append(item)
    return result
