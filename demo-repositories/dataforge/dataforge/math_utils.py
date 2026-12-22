"""Tiny math utilities — the formal-verification playground.

These are pure int->int functions, a subset EVOLVE can model with Z3.
"""


def clamp(n, lo, hi):
    """Clamp n into the inclusive range [lo, hi]."""
    if n < lo:
        return lo
    if n > hi:
        return hi
    return n


def div_round_up(a, b):
    """Integer division of a by b, rounding up (b > 0)."""
    q = a // b
    if a % b != 0:
        q += 1
    return q
