"""Numeric sequence helpers with classic inefficiencies."""

from functools import lru_cache  # noqa: F401  (available to library users)


def fib(n):
    """Return the n-th Fibonacci number (naive exponential recursion)."""
    if n <= 1:
        return n
    return fib(n - 1) + fib(n - 2)


def two_sum(nums, target):
    """Return indices [i, j] (i < j) of the two entries summing to target,
    using the FIRST such pair in scan order. O(n^2) nested loops.

    Contract note: indices refer to the ORIGINAL list order. See
    tests/test_sequences.py — sorting before search breaks this contract.
    """
    for i in range(len(nums)):
        for j in range(i + 1, len(nums)):
            if nums[i] + nums[j] == target:
                return [i, j]
    return []


def sum_to_n(n):
    """Sum integers 1..n using a loop. O(n)."""
    total = 0
    for i in range(1, n + 1):
        total += i
    return total


def is_prime(n):
    """Trial division against every number below n. O(n) per check."""
    if n < 2:
        return False
    for i in range(2, n):
        if n % i == 0:
            return False
    return True
