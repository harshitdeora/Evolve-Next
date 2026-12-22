"""Streaming-style helpers that fight the data structures they use."""


def moving_average(xs, k):
    """Sliding-window average using list.pop(0) — O(n*k) due to list shifts.

    Contract: returns list of averages of each contiguous window of size k,
    in order; shorter input yields [].
    """
    if k <= 0 or len(xs) < k:
        return []
    window = list(xs[:k])
    out = []
    for i in range(k, len(xs) + 1):
        out.append(sum(window) / k)
        if i < len(xs):
            window.append(xs[i])
            window.pop(0)
    return out


def string_concat(parts):
    """Concatenate string parts in order. Uses "".join((s, p)) per iteration,
    which copies the accumulated buffer on every step (quadratic copying) and
    defeats CPython's in-place += fast path. The RESULT is identical to
    ''.join(parts): parts joined left to right.
    """
    s = ""
    for p in parts:
        s = "".join((s, p))
    return s
