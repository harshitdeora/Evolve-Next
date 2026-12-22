"""Behavioral contract for sequences: fib, two_sum, sum_to_n, is_prime."""
import pytest

from dataforge.sequences import fib, is_prime, sum_to_n, two_sum


class TestFib:
    def test_base_cases(self):
        assert fib(0) == 0
        assert fib(1) == 1

    def test_small_values(self):
        assert [fib(n) for n in range(2, 12)] == [1, 2, 3, 5, 8, 13, 21, 34, 55, 89]

    def test_moderate(self):
        assert fib(20) == 6765


class TestTwoSum:
    def test_first_pair_wins_scan_order(self):
        # (0,1) is the first pair in scan order; a candidate that searches
        # differently (e.g. hash map scanning forward) must still return [0,1].
        assert two_sum([10, 20, 10, 20], 30) == [0, 1]

    def test_basic(self):
        assert two_sum([2, 7, 11, 15], 9) == [0, 1]

    def test_late_pair(self):
        assert two_sum([1, 2, 3, 17, 25], 42) == [3, 4]

    def test_no_solution(self):
        assert two_sum([1, 2, 3], 100) == []

    def test_empty(self):
        assert two_sum([], 5) == []

    def test_single(self):
        assert two_sum([5], 5) == []

    def test_duplicates_same_value(self):
        assert two_sum([4, 4], 8) == [0, 1]

    def test_indices_are_original_order(self):
        # 9 + (-5) = 4; (-5) + 16 = 11 -> the pair is [1, 2]. If a candidate
        # sorts the list first, indices point into the sorted copy and this
        # fails — exactly the regression the Adversary hunts.
        nums = [9, -5, 16]
        assert two_sum(nums, 11) == [1, 2]
        assert nums == [9, -5, 16]  # input must not be mutated


class TestSumToN:
    def test_zero(self):
        assert sum_to_n(0) == 0

    def test_one(self):
        assert sum_to_n(1) == 1

    def test_known_values(self):
        assert sum_to_n(10) == 55
        assert sum_to_n(100) == 5050

    def test_negative(self):
        assert sum_to_n(-3) == 0


class TestIsPrime:
    def test_primes(self):
        assert all(is_prime(p) for p in [2, 3, 5, 7, 13, 7919])

    def test_non_primes(self):
        assert not any(is_prime(n) for n in [0, 1, 4, 9, 15, 100])

    def test_negative(self):
        assert is_prime(-7) is False
