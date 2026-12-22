"""Representative workload definitions for dataforge.

EVOLVE uses WORKLOADS for baseline profiling and benchmarking: each entry maps
a function name to a zero-argument callable returning (args, kwargs) with a
representative, deterministic input of realistic size.
"""
import random

from dataforge.analytics import unique_words, word_frequency
from dataforge.dedup import dedup_preserve_order
from dataforge.lists import flatten
from dataforge.matrix import matrix_multiply
from dataforge.math_utils import clamp, div_round_up
from dataforge.sequences import fib, is_prime, sum_to_n, two_sum
from dataforge.streams import moving_average, string_concat

_rng = random.Random(42)


def _dedup_args():
    return ([_rng.randrange(0, 400) for _ in range(1200)],), {}


def _fib_args():
    return (18,), {}


def _two_sum_args():
    nums = [_rng.randrange(0, 5000) for _ in range(700)]
    nums[300] = 17
    nums[611] = 25  # guarantees a late pair (17+25) — exercises the slow path
    return (nums, 42), {}


def _sum_to_n_args():
    return (20000,), {}


def _is_prime_args():
    return (7919,), {}


def _word_freq_args():
    vocab = ["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta"]
    words = [_rng.choice(vocab) for _ in range(600)]
    return (" ".join(words),), {}


def _unique_words_args():
    vocab = ["w%d" % i for i in range(150)]
    words = [_rng.choice(vocab) for _ in range(800)]
    return (" ".join(words),), {}


def _moving_avg_args():
    return ([_rng.random() for _ in range(4000)], 32), {}


def _string_concat_args():
    return (["segment-%d-padding" % i for i in range(2500)],), {}


def _matrix_args():
    n = 40
    a = [[_rng.randrange(0, 9) for _ in range(n)] for _ in range(n)]
    b = [[_rng.randrange(0, 9) for _ in range(n)] for _ in range(n)]
    return (a, b), {}


def _flatten_args():
    return ([[_rng.randrange(0, 9) for _ in range(12)] for _ in range(600)],), {}


def _clamp_args():
    return (137, 0, 100), {}


def _div_round_up_args():
    return (1000007, 13), {}


WORKLOADS = {
    "dedup_preserve_order": _dedup_args,
    "fib": _fib_args,
    "two_sum": _two_sum_args,
    "sum_to_n": _sum_to_n_args,
    "is_prime": _is_prime_args,
    "word_frequency": _word_freq_args,
    "unique_words": _unique_words_args,
    "moving_average": _moving_avg_args,
    "string_concat": _string_concat_args,
    "matrix_multiply": _matrix_args,
    "flatten": _flatten_args,
    "clamp": _clamp_args,
    "div_round_up": _div_round_up_args,
}


def run_profile_workload():
    """Entry point EVOLVE profiles with cProfile to discover hot functions."""
    for name, maker in WORKLOADS.items():
        args, kwargs = maker()
        module_fn = {
            "dedup_preserve_order": dedup_preserve_order,
            "fib": fib,
            "two_sum": two_sum,
            "sum_to_n": sum_to_n,
            "is_prime": is_prime,
            "word_frequency": word_frequency,
            "unique_words": unique_words,
            "moving_average": moving_average,
            "string_concat": string_concat,
            "matrix_multiply": matrix_multiply,
            "flatten": flatten,
            "clamp": clamp,
            "div_round_up": div_round_up,
        }[name]
        module_fn(*args, **kwargs)
